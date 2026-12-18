import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { scoreAttempts, type Direction, type Scoring } from "@/lib/program/rules";
import { isUuid, parseResultInput } from "@/lib/program/validate";
import { closeDataReminders } from "@/lib/coachReminders";
import { CONTENT_SMS_WINDOW, textParentNewContent } from "@/lib/parentContentSms";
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
    RETURNING id, created_at
  `) as unknown as Array<{ id: string; created_at: string }>;

  try {
    await closeDataReminders(crmPlayerId);
  } catch (e) {
    // The result is already committed; a reminder hiccup must not fail the save.
    console.error("closeDataReminders failed", e);
  }
  // Results go in one test at a time, so a testing day is several saves. Only
  // the first result for this player within the window texts the parent.
  const earlier = (await sql`
    SELECT 1 FROM player_custom_test_results r
    JOIN player_custom_tests t ON t.id = r.test_id
    WHERE t.crm_player_id = ${crmPlayerId}
      AND r.id <> ${rows[0].id}
      AND r.created_at < ${rows[0].created_at}::timestamptz
      AND r.created_at >= ${rows[0].created_at}::timestamptz - (${CONTENT_SMS_WINDOW})::interval
    LIMIT 1
  `) as unknown as unknown[];
  if (earlier.length === 0) await textParentNewContent(crmPlayerId, { kind: "tests" });

  return Response.json({ id: rows[0].id, score }, { status: 201 });
}
