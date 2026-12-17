import { NextRequest } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";
import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";

// The kid as the client has always seen it. Name, birthday, age and team are
// read-only here: the CRM owns them.
function toResponse(p: PlayerIdentity) {
  return {
    id: String(p.id),
    parent_id: String(p.parentId),
    name: p.name,
    age: p.age,
    birthdate: p.birthdate,
    birth_year: p.birthdate ? Number(p.birthdate.slice(0, 4)) : null,
    team_level: p.team,
    primary_position: p.position,
    secondary_position: p.secondaryPosition,
    dominant_foot: p.dominantFoot,
    shirt_size: p.shirtSize,
    location: p.location,
    profile_photo_url: p.photoUrl,
    strengths: p.strengths,
    focus_areas: p.focusAreas,
    long_term_development_notes: p.notes,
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
  ctx: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;

  return Response.json({ player: toResponse(auth.player) });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId, player } = auth;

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

  // A field that is absent keeps its stored value; null or "" clears it.
  await sql`
    INSERT INTO player_details (
      crm_player_id, birthdate, position, secondary_position, dominant_foot,
      photo_url, strengths, focus_areas, shirt_size, location, updated_at
    )
    VALUES (
      ${crmPlayerId}, ${birthdate}::date, ${position ?? null}, ${secondaryPosition ?? null},
      ${dominantFoot ?? null}, ${photoUrl ?? null}, ${strengths ?? null},
      ${focusAreas ?? null}, ${shirtSize ?? null}, ${location ?? null}, now()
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
      updated_at = now()
  `;

  const fresh = await loadPlayer(crmPlayerId);
  if (!fresh) return new Response("Not found", { status: 404 });
  return Response.json({ player: toResponse(fresh) });
}
