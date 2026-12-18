import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { isUuid, parseFilmResponse } from "@/lib/program/validate";
import { sql } from "@/db";
import { textParentNewContent } from "@/lib/parentContentSms";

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

  // `prev` reads the row as it was before this update, so first_review is true
  // only the first time a coach responds — editing the analysis doesn't re-text.
  const rows = (await sql`
    WITH prev AS (
      SELECT reviewed_at FROM player_film_submissions
      WHERE id = ${filmId} AND crm_player_id = ${crmPlayerId}
    )
    UPDATE player_film_submissions
    SET response_kind = ${kind}, response_url = ${url}, response_notes = ${notes},
        status = 'reviewed', reviewed_at = COALESCE(reviewed_at, now()), updated_at = now()
    WHERE id = ${filmId} AND crm_player_id = ${crmPlayerId}
    RETURNING id, (SELECT reviewed_at FROM prev) IS NULL AS first_review
  `) as unknown as Array<{ id: string; first_review: boolean }>;
  if (!rows.length) return new Response("Not found", { status: 404 });
  if (rows[0].first_review) await textParentNewContent(crmPlayerId, { kind: "film" });
  return Response.json({ ok: true });
}
