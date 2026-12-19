import "server-only";

import { sql } from "@/db";
import type { AiTarget } from "./schemas";
import type { Usage } from "./request";

export type LogOutcome = "ok" | "retried_ok" | "invalid" | "error" | "timeout";

// Best-effort: a logging failure must never fail the coach's request.
export async function logAssist(row: {
  staffId: number | null;
  crmPlayerId: number;
  target: AiTarget;
  durationMs: number;
  usage: Usage;
  outcome: LogOutcome;
  error: string | null;
}): Promise<void> {
  try {
    await sql`
      INSERT INTO ai_assist_log (crm_staff_id, crm_player_id, form, report_type, duration_ms,
        input_tokens, output_tokens, reasoning_tokens, outcome, error)
      VALUES (${row.staffId}, ${row.crmPlayerId}, ${row.target.form},
        ${row.target.form === "report" ? row.target.reportType : null}, ${Math.round(row.durationMs)},
        ${row.usage.input}, ${row.usage.output}, ${row.usage.reasoning}, ${row.outcome},
        ${row.error ? row.error.slice(0, 500) : null})
    `;
  } catch (e) {
    console.error("[aiAssist] log failed", e);
  }
}
