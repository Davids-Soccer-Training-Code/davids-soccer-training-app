import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { isUuid, parseTestInput } from "@/lib/program/validate";
import { sql } from "@/db";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; testId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, testId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(testId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const parsed = parseTestInput(await req.json().catch(() => null));
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const t = parsed.value;

  const existing = (await sql`
    SELECT attempts, EXISTS (SELECT 1 FROM player_custom_test_results r WHERE r.test_id = player_custom_tests.id) AS has_results
    FROM player_custom_tests
    WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
  `) as unknown as Array<{ attempts: number; has_results: boolean }>;
  if (!existing.length) return new Response("Not found", { status: 404 });
  if (existing[0].has_results && existing[0].attempts !== t.attempts)
    return new Response("Attempts can't change once results are recorded", { status: 409 });

  const rows = (await sql`
    UPDATE player_custom_tests
    SET title = ${t.title}, description = ${t.description}, measure = ${t.measure}, unit = ${t.unit},
        attempts = ${t.attempts}, scoring = ${t.scoring}, direction = ${t.direction},
        target = ${t.target}::numeric, updated_at = now()
    WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
    RETURNING id
  `) as unknown as unknown[];
  if (!rows.length) return new Response("Not found", { status: 404 });
  return Response.json({ ok: true });
}

// Retire rather than delete: recorded results stay as history.
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; testId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, testId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(testId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const rows = (await sql`
    UPDATE player_custom_tests SET archived_at = now(), updated_at = now()
    WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
    RETURNING id
  `) as unknown as unknown[];
  if (!rows.length) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 204 });
}
