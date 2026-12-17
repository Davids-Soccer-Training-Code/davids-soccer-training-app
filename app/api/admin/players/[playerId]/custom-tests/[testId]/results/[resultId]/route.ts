import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { scoreAttempts, type Direction, type Scoring } from "@/lib/program/rules";
import { isUuid, parseResultInput } from "@/lib/program/validate";
import { sql } from "@/db";

type Ctx = { params: Promise<{ playerId: string; testId: string; resultId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, testId, resultId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(testId) || !isUuid(resultId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const tests = (await sql`
    SELECT attempts, scoring, direction FROM player_custom_tests
    WHERE id = ${testId} AND crm_player_id = ${crmPlayerId}
  `) as unknown as Array<{ attempts: number; scoring: Scoring; direction: Direction }>;
  const test = tests[0];
  if (!test) return new Response("Not found", { status: 404 });

  const parsed = parseResultInput(await req.json().catch(() => null), test.attempts);
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const { date, values, notes } = parsed.value;
  const score = scoreAttempts(values, test.scoring, test.direction);

  const rows = (await sql`
    UPDATE player_custom_test_results r
    SET result_date = ${date}::date, attempt_values = ${values}::numeric[], score = ${score}::numeric,
        notes = ${notes}, updated_at = now()
    FROM player_custom_tests t
    WHERE r.id = ${resultId} AND r.test_id = ${testId}
      AND t.id = r.test_id AND t.crm_player_id = ${crmPlayerId}
    RETURNING r.id
  `) as unknown as unknown[];
  if (!rows.length) return new Response("Not found", { status: 404 });
  return Response.json({ ok: true, score });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, testId, resultId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(testId) || !isUuid(resultId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const rows = (await sql`
    DELETE FROM player_custom_test_results r
    USING player_custom_tests t
    WHERE r.id = ${resultId} AND r.test_id = ${testId}
      AND t.id = r.test_id AND t.crm_player_id = ${crmPlayerId}
    RETURNING r.id
  `) as unknown as unknown[];
  if (!rows.length) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 204 });
}
