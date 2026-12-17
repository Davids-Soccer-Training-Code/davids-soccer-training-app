import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { isUuid, parseFilmResponse } from "@/lib/program/validate";
import { sql } from "@/db";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; filmId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, filmId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(filmId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const parsed = parseFilmResponse(await req.json().catch(() => null), crmPlayerId);
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const { kind, url, notes } = parsed.value;

  const rows = (await sql`
    UPDATE player_film_submissions
    SET response_kind = ${kind}, response_url = ${url}, response_notes = ${notes},
        status = 'reviewed', reviewed_at = COALESCE(reviewed_at, now()), updated_at = now()
    WHERE id = ${filmId} AND crm_player_id = ${crmPlayerId}
    RETURNING id
  `) as unknown as unknown[];
  if (!rows.length) return new Response("Not found", { status: 404 });
  return Response.json({ ok: true });
}
