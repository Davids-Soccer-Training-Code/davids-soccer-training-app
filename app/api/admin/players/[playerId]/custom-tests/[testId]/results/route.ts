import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { scoreAttempts, type Direction, type Scoring } from "@/lib/program/rules";
import { isUuid, parseResultInput } from "@/lib/program/validate";
import { closeDataReminders } from "@/lib/coachReminders";
import { sql } from "@/db";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; testId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId, testId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !isUuid(testId)) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const tests = (await sql`
    SELECT attempts, scoring, direction FROM player_custom_tests
    WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
  `) as unknown as Array<{ attempts: number; scoring: Scoring; direction: Direction }>;
  const test = tests[0];
  if (!test) return new Response("Not found", { status: 404 });

  const parsed = parseResultInput(await req.json().catch(() => null), test.attempts);
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const { date, values, notes } = parsed.value;
  const score = scoreAttempts(values, test.scoring, test.direction);

  const rows = (await sql`
    INSERT INTO player_custom_test_results (test_id, result_date, attempt_values, score, notes)
    VALUES (${testId}, ${date}::date, ${values}::numeric[], ${score}::numeric, ${notes})
    RETURNING id
  `) as unknown as Array<{ id: string }>;

  try {
    await closeDataReminders(crmPlayerId);
  } catch (e) {
    // The result is already committed; a reminder hiccup must not fail the save.
    console.error("closeDataReminders failed", e);
  }
  return Response.json({ id: rows[0].id, score }, { status: 201 });
}
