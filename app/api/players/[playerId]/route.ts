import { NextRequest } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";
import { calculateAgeFromBirthdate } from "@/lib/playerAge";
import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";

// The kid as the client has always seen it. Name, team, birthday, age and
// notes live only in crm_players; the rest lives in player_details.
function toResponse(p: PlayerIdentity) {
  return {
    id: String(p.id),
    parent_id: String(p.parentId),
    name: p.name,
    age: p.age,
    birthdate: p.birthdate,
    birth_year: p.birthdate ? Number(p.birthdate.slice(0, 4)) : null,
    team_level: p.team,
    gender: p.gender,
    primary_position: p.position,
    secondary_position: p.secondaryPosition,
    dominant_foot: p.dominantFoot,
    shirt_size: p.shirtSize,
    location: p.location,
    profile_photo_url: p.photoUrl,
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
  const { crmPlayerId } = auth;

  const body = (await req.json().catch(() => null)) as Partial<{
    name: string;
    team_level: string | null;
    gender: string | null;
    birthdate: string | null;
    position: string | null;
    secondary_position: string | null;
    dominant_foot: string | null;
    photo_url: string | null;
    shirt_size: string | null;
    location: string | null;
  }> | null;
  if (!body) return new Response("Invalid JSON", { status: 400 });

  // Name, team and birthday live in crm_players.
  let name: string | undefined;
  if (body.name !== undefined) {
    name = String(body.name ?? "").trim();
    if (!name) return new Response("Name is required.", { status: 400 });
    if (name.length > 100) return new Response("Name can be up to 100 characters.", { status: 400 });
  }
  const team = parseOptionalText(body.team_level);
  if (team && team.length > 100) {
    return new Response("Team can be up to 100 characters.", { status: 400 });
  }

  const hasBirthdate = body.birthdate !== undefined;
  let birthdate: string | null = null;
  if (hasBirthdate) {
    const raw = body.birthdate === null ? "" : String(body.birthdate).trim();
    if (raw) {
      const d = new Date(`${raw}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(raw) ||
        Number.isNaN(d.getTime()) ||
        d.toISOString().slice(0, 10) !== raw
      ) {
        return new Response("birthdate must be YYYY-MM-DD", { status: 400 });
      }
    }
    birthdate = raw || null;
  }
  const age = calculateAgeFromBirthdate(birthdate);

  const position = parseOptionalText(body.position);
  const secondaryPosition = parseOptionalText(body.secondary_position);
  const dominantFoot = parseOptionalText(body.dominant_foot);
  const photoUrl = parseOptionalText(body.photo_url);
  const shirtSize = parseOptionalText(body.shirt_size);
  const location = parseOptionalText(body.location);
  const gender = parseOptionalText(body.gender);
  if (gender && gender !== "male" && gender !== "female") {
    return new Response("gender must be male or female", { status: 400 });
  }

  // A field that is absent keeps its stored value; null or "" clears it.
  if (name !== undefined || team !== undefined || gender !== undefined || hasBirthdate) {
    await sql`
      UPDATE crm_players SET
        name = CASE WHEN ${name !== undefined} THEN ${name ?? ""} ELSE name END,
        team = CASE WHEN ${team !== undefined} THEN ${team ?? null} ELSE team END,
        gender = CASE WHEN ${gender !== undefined} THEN ${gender ?? null} ELSE gender END,
        birthday = CASE WHEN ${hasBirthdate} THEN ${birthdate}::date ELSE birthday END,
        age = CASE WHEN ${hasBirthdate && age !== null} THEN ${age}::int ELSE age END,
        updated_at = now()
      WHERE id = ${crmPlayerId}
    `;
  }

  await sql`
    INSERT INTO player_details (
      crm_player_id, position, secondary_position, dominant_foot,
      photo_url, shirt_size, location, updated_at
    )
    VALUES (
      ${crmPlayerId}, ${position ?? null}, ${secondaryPosition ?? null},
      ${dominantFoot ?? null}, ${photoUrl ?? null}, ${shirtSize ?? null}, ${location ?? null}, now()
    )
    ON CONFLICT (crm_player_id) DO UPDATE SET
      position = CASE WHEN ${position !== undefined} THEN EXCLUDED.position ELSE player_details.position END,
      secondary_position = CASE WHEN ${secondaryPosition !== undefined} THEN EXCLUDED.secondary_position ELSE player_details.secondary_position END,
      dominant_foot = CASE WHEN ${dominantFoot !== undefined} THEN EXCLUDED.dominant_foot ELSE player_details.dominant_foot END,
      photo_url = CASE WHEN ${photoUrl !== undefined} THEN EXCLUDED.photo_url ELSE player_details.photo_url END,
      shirt_size = CASE WHEN ${shirtSize !== undefined} THEN EXCLUDED.shirt_size ELSE player_details.shirt_size END,
      location = CASE WHEN ${location !== undefined} THEN EXCLUDED.location ELSE player_details.location END,
      updated_at = now()
  `;

  const fresh = await loadPlayer(crmPlayerId);
  if (!fresh) return new Response("Not found", { status: 404 });
  return Response.json({ player: toResponse(fresh) });
}
