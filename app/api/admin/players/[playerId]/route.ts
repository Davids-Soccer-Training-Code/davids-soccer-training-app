import { NextRequest } from "next/server";

import { assertAdmin } from "@/lib/adminAuth";
import { sql } from "@/db";
import { getPlayerContact, fireAdminSms } from "@/lib/adminSms";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";

// The kid as the admin client has always seen it. Name, birthday, age, team and
// gender are read-only here: the CRM owns them.
function toResponse(p: PlayerIdentity) {
  return {
    id: String(p.id),
    parent_id: String(p.parentId),
    crm_player_id: p.id,
    name: p.name,
    age: p.age,
    birthdate: p.birthdate,
    birthdate_locked: p.crmBirthday !== null,
    birth_year: p.birthdate ? Number(p.birthdate.slice(0, 4)) : null,
    team_level: p.team,
    gender: p.gender,
    primary_position: p.position,
    secondary_position: p.secondaryPosition,
    dominant_foot: p.dominantFoot,
    shirt_size: p.shirtSize,
    location: p.location,
    profile_photo_url: p.photoUrl,
    strengths: p.strengths,
    focus_areas: p.focusAreas,
    long_term_development_notes: p.notes,
    in_privates: p.inPrivates,
  };
}

function parseOptionalText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const err = await assertAdmin(req);
  if (err) return err;

  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  const player = await loadPlayer(crmPlayerId);
  if (!player) return new Response("Not found", { status: 404 });

  return Response.json({ player: toResponse(player) });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const err = await assertAdmin(req);
  if (err) return err;

  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  const player = await loadPlayer(crmPlayerId);
  if (!player) return new Response("Not found", { status: 404 });

  const body = (await req.json().catch(() => null)) as Partial<{
    birthdate: string | null;
    position: string | null;
    secondary_position: string | null;
    dominant_foot: string | null;
    photo_url: string | null;
    strengths: string | null;
    focus_areas: string | null;
    shirt_size: string | null;
    location: string | null;
    notes: string | null;
    in_privates: boolean | null;
  }> | null;
  if (!body) return new Response("Invalid JSON", { status: 400 });

  // Birthday: only while the CRM has none.
  const hasBirthdate = body.birthdate !== undefined;
  let birthdate: string | null = null;
  if (hasBirthdate) {
    if (player.crmBirthday) {
      return new Response("Birthday is set in the CRM.", { status: 400 });
    }
    const raw = body.birthdate === null ? "" : String(body.birthdate).trim();
    if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return new Response("birthdate must be YYYY-MM-DD", { status: 400 });
    }
    birthdate = raw || null;
  }

  const position = parseOptionalText(body.position);
  const secondaryPosition = parseOptionalText(body.secondary_position);
  const dominantFoot = parseOptionalText(body.dominant_foot);
  const photoUrl = parseOptionalText(body.photo_url);
  const strengths = parseOptionalText(body.strengths);
  const focusAreas = parseOptionalText(body.focus_areas);
  const shirtSize = parseOptionalText(body.shirt_size);
  const location = parseOptionalText(body.location);
  const notes = parseOptionalText(body.notes);
  const hasInPrivates = typeof body.in_privates === "boolean";
  const inPrivates = body.in_privates === true;

  // A field that is absent keeps its stored value; null or "" clears it.
  await sql`
    INSERT INTO player_details (
      crm_player_id, birthdate, position, secondary_position, dominant_foot,
      photo_url, strengths, focus_areas, shirt_size, location, notes, in_privates, updated_at
    )
    VALUES (
      ${crmPlayerId}, ${birthdate}::date, ${position ?? null}, ${secondaryPosition ?? null},
      ${dominantFoot ?? null}, ${photoUrl ?? null}, ${strengths ?? null},
      ${focusAreas ?? null}, ${shirtSize ?? null}, ${location ?? null}, ${notes ?? null},
      ${hasInPrivates ? inPrivates : null}::boolean, now()
    )
    ON CONFLICT (crm_player_id) DO UPDATE SET
      birthdate = CASE WHEN ${hasBirthdate} THEN EXCLUDED.birthdate ELSE player_details.birthdate END,
      position = CASE WHEN ${position !== undefined} THEN EXCLUDED.position ELSE player_details.position END,
      secondary_position = CASE WHEN ${secondaryPosition !== undefined} THEN EXCLUDED.secondary_position ELSE player_details.secondary_position END,
      dominant_foot = CASE WHEN ${dominantFoot !== undefined} THEN EXCLUDED.dominant_foot ELSE player_details.dominant_foot END,
      photo_url = CASE WHEN ${photoUrl !== undefined} THEN EXCLUDED.photo_url ELSE player_details.photo_url END,
      strengths = CASE WHEN ${strengths !== undefined} THEN EXCLUDED.strengths ELSE player_details.strengths END,
      focus_areas = CASE WHEN ${focusAreas !== undefined} THEN EXCLUDED.focus_areas ELSE player_details.focus_areas END,
      shirt_size = CASE WHEN ${shirtSize !== undefined} THEN EXCLUDED.shirt_size ELSE player_details.shirt_size END,
      location = CASE WHEN ${location !== undefined} THEN EXCLUDED.location ELSE player_details.location END,
      notes = CASE WHEN ${notes !== undefined} THEN EXCLUDED.notes ELSE player_details.notes END,
      in_privates = CASE WHEN ${hasInPrivates} THEN EXCLUDED.in_privates ELSE player_details.in_privates END,
      updated_at = now()
  `;

  const fresh = await loadPlayer(crmPlayerId);
  if (!fresh) return new Response("Not found", { status: 404 });

  const contact = await getPlayerContact(crmPlayerId);
  if (contact?.phone) {
    const appUrl = process.env.NEXTAUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
    fireAdminSms(
      contact.phone,
      `Hi! Coach David just updated ${contact.player_name}'s profile. View it here: ${appUrl}/player/${playerId}`
    );
  }

  return Response.json({ player: toResponse(fresh) });
}
