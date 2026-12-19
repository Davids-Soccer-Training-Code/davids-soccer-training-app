import "server-only";

import { sql } from "@/db";
import { loadPlayer } from "@/lib/playerIdentity";
import { loadProgramFor } from "@/lib/program/data";
import { buildReportContext, buildScoreContext, buildTestContext, type ScoreTestInfo } from "./context";
import type { AiTarget } from "./schemas";

function arizonaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export type Loaded = { ok: true; context: string; attempts?: number } | { ok: false; reply: string };

export async function loadAssistContext(
  crmPlayerId: number,
  target: AiTarget,
  testId: string | null,
  reportId: string | null = null,
): Promise<Loaded> {
  if (target.form === "test") return { ok: true, context: buildTestContext() };

  if (target.form === "score") {
    const rows = (await sql`
      SELECT title, measure, unit, attempts, scoring, direction, target::float8 AS target, description
      FROM player_custom_tests
      WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
    `) as unknown as ScoreTestInfo[];
    const test = rows[0];
    if (!test) return { ok: false, reply: "That test isn't available any more." };
    return { ok: true, context: buildScoreContext(test, arizonaToday()), attempts: Number(test.attempts) };
  }

  const player = await loadPlayer(crmPlayerId);
  if (!player) return { ok: false, reply: "I couldn't find this player." };
  const snap = await loadProgramFor({ id: player.id, parentId: player.parentId });
  return {
    ok: true,
    context: buildReportContext(
      { name: player.name, age: player.age, position: player.position, secondaryPosition: player.secondaryPosition, dominantFoot: player.dominantFoot, team: player.team },
      // When editing, the report itself isn't an "earlier report".
      reportId ? { ...snap, reports: snap.reports.filter((r) => r.id !== reportId) } : snap,
      target.reportType,
    ),
  };
}
