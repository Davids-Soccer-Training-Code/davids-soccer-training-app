import { NextRequest } from "next/server";

import { sql } from "@/db";
import { calculateAgeFromBirthdate } from "@/lib/playerAge";
import { loadLiveLogin, markSetupFinished } from "@/lib/loginStore";
import { welcomeStep } from "@/lib/loginRules";
import { getViewerFromRequest } from "@/lib/viewer";
import { cleanWelcomePlayer, type WelcomePlayerInput } from "@/lib/welcomeRules";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Please sign in again." }, 401);
  if (viewer.kind !== "parent") {
    return json({ error: "Only parents add player details." }, 403);
  }

  // Only the "players" step may write: a parent still on the temp password
  // must not skip the password change, and a finished parent must not
  // overwrite their details here.
  const live = await loadLiveLogin(viewer.loginId);
  if (!live) return json({ error: "Please sign in again." }, 401);
  const step = welcomeStep(live);
  if (step === "done") return json({ error: "Your account is already set up." }, 409);
  if (step !== "players") return json({ error: "Set your password first." }, 409);

  const body = (await req.json().catch(() => null)) as { players?: unknown } | null;
  if (!body || !Array.isArray(body.players)) {
    return json({ error: "Invalid request." }, 400);
  }

  const today = new Date().toISOString().slice(0, 10);
  const cleaned: WelcomePlayerInput[] = [];
  for (const raw of body.players) {
    const r = cleanWelcomePlayer(raw, today);
    if (!r.ok) return json({ error: r.error }, 400);
    cleaned.push(r.value);
  }

  // The list must be exactly this parent's CRM players: no strangers, no
  // repeats, none missing.
  const owned = (await sql`
    SELECT id FROM crm_players WHERE parent_id = ${viewer.crmParentId}
  `) as unknown as Array<{ id: number }>;
  const ownedIds = new Set(owned.map((r) => Number(r.id)));
  const sentIds = new Set(cleaned.map((p) => p.crmPlayerId));
  const matches =
    sentIds.size === cleaned.length &&
    sentIds.size === ownedIds.size &&
    cleaned.every((p) => ownedIds.has(p.crmPlayerId));
  if (!matches) {
    return json({ error: "Your player list changed. Reload the page." }, 409);
  }

  for (const p of cleaned) {
    // Team and gender: a blank leaves the CRM value alone.
    await sql`
      UPDATE crm_players
      SET team = COALESCE(${p.team}, team),
          gender = COALESCE(${p.gender}, gender),
          updated_at = now()
      WHERE id = ${p.crmPlayerId}
    `;
    // A blank birthday leaves the CRM value alone.
    if (p.birthdate) {
      const age = calculateAgeFromBirthdate(p.birthdate);
      await sql`
        UPDATE crm_players
        SET birthday = ${p.birthdate}::date,
            age = COALESCE(${age}::int, age),
            updated_at = now()
        WHERE id = ${p.crmPlayerId}
      `;
    }
    await sql`
      INSERT INTO player_details (
        crm_player_id, position, secondary_position, dominant_foot,
        shirt_size, location, photo_url, updated_at
      )
      VALUES (
        ${p.crmPlayerId}, ${p.position}, ${p.secondaryPosition},
        ${p.dominantFoot}, ${p.shirtSize}, ${p.location}, ${p.photoUrl}, now()
      )
      ON CONFLICT (crm_player_id) DO UPDATE SET
        position           = EXCLUDED.position,
        secondary_position = EXCLUDED.secondary_position,
        dominant_foot      = EXCLUDED.dominant_foot,
        shirt_size         = EXCLUDED.shirt_size,
        location           = EXCLUDED.location,
        photo_url          = COALESCE(EXCLUDED.photo_url, player_details.photo_url),
        updated_at         = now()
    `;
  }

  await markSetupFinished(viewer.loginId);
  return json({ ok: true });
}
