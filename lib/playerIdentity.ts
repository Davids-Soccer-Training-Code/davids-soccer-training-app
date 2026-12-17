import "server-only";

import { sql } from "@/db";
import { calculateAgeFromBirthdate } from "@/lib/playerAge";
import { effectiveBirthdate } from "@/lib/playerIdentityRules";

export type PlayerIdentity = {
  id: number;
  parentId: number;
  name: string;
  birthdate: string | null;
  crmBirthday: string | null; // raw CRM value; settings lock the field when set
  age: number | null;
  team: string | null;
  gender: string | null;
  position: string | null;
  secondaryPosition: string | null;
  dominantFoot: string | null;
  photoUrl: string | null;
  strengths: string | null;
  focusAreas: string | null;
  notes: string | null;
  shirtSize: string | null;
  location: string | null;
  inPrivates: boolean;
  parent: {
    id: number;
    name: string;
    secondaryName: string | null;
    email: string | null;
    phone: string | null;
    appEnabled: boolean;
  };
};

type Row = {
  id: number; parent_id: number; name: string;
  crm_birthday: string | null; details_birthdate: string | null; crm_age: number | null;
  team: string | null; gender: string | null;
  position: string | null; secondary_position: string | null; dominant_foot: string | null;
  photo_url: string | null; strengths: string | null; focus_areas: string | null; notes: string | null;
  shirt_size: string | null; location: string | null; in_privates: boolean;
  parent_name: string; secondary_parent_name: string | null;
  parent_email: string | null; parent_phone: string | null; app_enabled: boolean;
};

function toIdentity(r: Row): PlayerIdentity {
  const birthdate = effectiveBirthdate(r.crm_birthday, r.details_birthdate);
  return {
    id: Number(r.id),
    parentId: Number(r.parent_id),
    name: r.name,
    birthdate,
    crmBirthday: r.crm_birthday,
    age: calculateAgeFromBirthdate(birthdate) ?? r.crm_age ?? null,
    team: r.team,
    gender: r.gender,
    position: r.position,
    secondaryPosition: r.secondary_position,
    dominantFoot: r.dominant_foot,
    photoUrl: r.photo_url,
    strengths: r.strengths,
    focusAreas: r.focus_areas,
    notes: r.notes,
    shirtSize: r.shirt_size,
    location: r.location,
    inPrivates: r.in_privates === true,
    parent: {
      id: Number(r.parent_id),
      name: r.parent_name,
      secondaryName: r.secondary_parent_name,
      email: r.parent_email,
      phone: r.parent_phone,
      appEnabled: r.app_enabled === true,
    },
  };
}

// The neon tagged template can't nest a sql fragment as a WHERE clause, so each
// loader carries the full SELECT. Keep the three copies identical.

export async function loadPlayer(crmPlayerId: number): Promise<PlayerIdentity | null> {
  const rows = (await sql`
    SELECT
      pl.id, pl.parent_id, btrim(pl.name) AS name,
      pl.birthday::text AS crm_birthday, d.birthdate::text AS details_birthdate,
      pl.age AS crm_age, nullif(btrim(pl.team), '') AS team, nullif(btrim(pl.gender), '') AS gender,
      d.position, d.secondary_position, d.dominant_foot, d.photo_url,
      d.strengths, d.focus_areas, d.notes, d.shirt_size, d.location,
      coalesce(d.in_privates, false) AS in_privates,
      btrim(pa.name) AS parent_name, pa.secondary_parent_name,
      nullif(btrim(pa.email), '') AS parent_email, nullif(btrim(pa.phone), '') AS parent_phone,
      pa.app_enabled
    FROM crm_players pl
    JOIN crm_parents pa ON pa.id = pl.parent_id
    LEFT JOIN player_details d ON d.crm_player_id = pl.id
    WHERE pl.id = ${crmPlayerId}
    LIMIT 1
  `) as unknown as Row[];
  return rows[0] ? toIdentity(rows[0]) : null;
}

export async function listPlayersForParent(crmParentId: number): Promise<PlayerIdentity[]> {
  const rows = (await sql`
    SELECT
      pl.id, pl.parent_id, btrim(pl.name) AS name,
      pl.birthday::text AS crm_birthday, d.birthdate::text AS details_birthdate,
      pl.age AS crm_age, nullif(btrim(pl.team), '') AS team, nullif(btrim(pl.gender), '') AS gender,
      d.position, d.secondary_position, d.dominant_foot, d.photo_url,
      d.strengths, d.focus_areas, d.notes, d.shirt_size, d.location,
      coalesce(d.in_privates, false) AS in_privates,
      btrim(pa.name) AS parent_name, pa.secondary_parent_name,
      nullif(btrim(pa.email), '') AS parent_email, nullif(btrim(pa.phone), '') AS parent_phone,
      pa.app_enabled
    FROM crm_players pl
    JOIN crm_parents pa ON pa.id = pl.parent_id
    LEFT JOIN player_details d ON d.crm_player_id = pl.id
    WHERE pl.parent_id = ${crmParentId}
    ORDER BY btrim(pl.name), pl.id
  `) as unknown as Row[];
  return rows.map(toIdentity);
}

// Staff list: kids whose parent has app access, or every CRM kid matching a
// name search (at least 2 characters), capped at 200.
export async function listAppPlayers(search?: string | null): Promise<PlayerIdentity[]> {
  const q = search?.trim() ?? "";
  const rows = (await sql`
    SELECT
      pl.id, pl.parent_id, btrim(pl.name) AS name,
      pl.birthday::text AS crm_birthday, d.birthdate::text AS details_birthdate,
      pl.age AS crm_age, nullif(btrim(pl.team), '') AS team, nullif(btrim(pl.gender), '') AS gender,
      d.position, d.secondary_position, d.dominant_foot, d.photo_url,
      d.strengths, d.focus_areas, d.notes, d.shirt_size, d.location,
      coalesce(d.in_privates, false) AS in_privates,
      btrim(pa.name) AS parent_name, pa.secondary_parent_name,
      nullif(btrim(pa.email), '') AS parent_email, nullif(btrim(pa.phone), '') AS parent_phone,
      pa.app_enabled
    FROM crm_players pl
    JOIN crm_parents pa ON pa.id = pl.parent_id
    LEFT JOIN player_details d ON d.crm_player_id = pl.id
    WHERE (${q.length >= 2} AND pl.name ILIKE ${"%" + q + "%"})
       OR (${q.length < 2} AND pa.app_enabled = true)
    ORDER BY btrim(pl.name), pl.id
    LIMIT 200
  `) as unknown as Row[];
  return rows.map(toIdentity);
}

export type PlayerSessionStats = { count: number; lastSessionDate: string | null };

export async function getPlayerSessionStats(crmPlayerId: number): Promise<PlayerSessionStats> {
  const rows = (await sql`
    WITH s AS (
      SELECT cs.session_date
      FROM crm_session_attendees a
      JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND cs.cancelled = false AND cs.session_date <= now()
      UNION ALL
      SELECT fs.session_date
      FROM crm_session_attendees a
      JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND fs.cancelled = false AND fs.session_date <= now()
    )
    SELECT count(*)::int AS count, max(session_date)::date::text AS last_session_date FROM s
  `) as unknown as Array<{ count: number; last_session_date: string | null }>;
  return { count: rows[0]?.count ?? 0, lastSessionDate: rows[0]?.last_session_date ?? null };
}

export type PlayerSessionRow = {
  source: "regular" | "first";
  sessionId: number;
  date: string;
  title: string | null;
  location: string | null;
};

export async function listPlayerSessions(crmPlayerId: number, limit = 100): Promise<PlayerSessionRow[]> {
  const rows = (await sql`
    SELECT * FROM (
      SELECT 'regular'::text AS source, cs.id AS session_id, cs.session_date, cs.title, cs.location
      FROM crm_session_attendees a
      JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND cs.cancelled = false
      UNION ALL
      SELECT 'first'::text, fs.id, fs.session_date, fs.title, fs.location
      FROM crm_session_attendees a
      JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND fs.cancelled = false
    ) s
    ORDER BY session_date DESC
    LIMIT ${limit}
  `) as unknown as Array<{ source: "regular" | "first"; session_id: number; session_date: string; title: string | null; location: string | null }>;
  return rows.map((r) => ({
    source: r.source,
    sessionId: Number(r.session_id),
    date: new Date(r.session_date).toISOString(),
    title: r.title,
    location: r.location,
  }));
}
