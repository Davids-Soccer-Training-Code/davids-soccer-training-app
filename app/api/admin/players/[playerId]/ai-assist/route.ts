import { NextRequest } from "next/server";

import { assertAdmin, getAdminStaffId } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseAssistRequest } from "@/lib/aiAssist/validate";
import { loadAssistContext } from "@/lib/aiAssist/load";
import { AssistAborted, AssistTimeout, runAssist } from "@/lib/aiAssist/run";
import { logAssist } from "@/lib/aiAssist/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// High reasoning can take a minute or two; one retry may follow.
export const maxDuration = 300;

const NO_USAGE = { input: 0, output: 0, reasoning: 0 };
// Counted from request arrival: under the client's 270 s timeout and Vercel's 300 s.
const DEADLINE_MS = 255_000;

export async function POST(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const started = Date.now();
  const deadline = started + DEADLINE_MS;

  const err = await assertAdmin(req);
  if (err) return err;

  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const parsed = parseAssistRequest(await req.json().catch(() => null));
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const { target, testId, reportId, messages, current } = parsed.value;

  const staffId = await getAdminStaffId(req);
  const log = (outcome: Parameters<typeof logAssist>[0]["outcome"], usage = NO_USAGE, error: string | null = null) =>
    logAssist({ staffId, crmPlayerId, target, durationMs: Date.now() - started, usage, outcome, error });

  try {
    const loaded = await loadAssistContext(crmPlayerId, target, testId, reportId);
    if (!loaded.ok) return Response.json({ ok: false, reply: loaded.reply });

    const result = await runAssist({
      target, context: loaded.context, messages, current, attempts: loaded.attempts, deadline, signal: req.signal,
    });
    await log(result.outcome, result.usage, result.error);
    if (!result.answer) {
      return Response.json({
        ok: false,
        reply: result.outcome === "timeout" ? "That took too long, try again."
          : result.outcome === "error" ? "Something went wrong on my end. Try again."
          : "I couldn't fill that in, try rephrasing.",
      });
    }
    return Response.json({ ok: true, reply: result.answer.reply, fields: result.answer.fields });
  } catch (e) {
    const timedOut = e instanceof AssistTimeout;
    const aborted = e instanceof AssistAborted || req.signal.aborted;
    if (!aborted) console.error("[aiAssist] failed", e);
    await log(timedOut ? "timeout" : "error", NO_USAGE, aborted ? "client aborted" : e instanceof Error ? e.message : String(e));
    return Response.json({
      ok: false,
      reply: timedOut ? "That took too long, try again." : "Something went wrong on my end. Try again.",
    });
  }
}
