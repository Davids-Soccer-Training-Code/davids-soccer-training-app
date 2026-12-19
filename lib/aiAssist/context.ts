// Plain-text context for the model, built from rows already loaded. Pure, so
// it's unit tested without a database.
import type { CustomTest, ProgramSnapshot, ReportRow } from "@/lib/program/data";
import {
  BASELINE_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  REPORT_LABEL,
  toStringList,
  type ReportType,
} from "@/lib/coachingReports";
import { formatScore } from "@/lib/program/rules";

export type ScoreTestInfo = Pick<CustomTest, "title" | "measure" | "unit" | "attempts" | "scoring" | "direction" | "target" | "description">;
export type ReportPlayer = { name: string; age: number | null; position: string | null; secondaryPosition: string | null; dominantFoot: string | null; team: string | null };
export type ReportHistory = Pick<ProgramSnapshot, "pkg" | "sessions" | "tests" | "reports" | "film" | "focus" | "todayLocal">;

const orDash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

export function buildTestContext(): string {
  return "TASK: Fill in a new custom test for this player, using only what the coach says.";
}

function testSetup(t: ScoreTestInfo): string {
  return [
    `Title: ${t.title}`,
    `What's measured: ${t.measure}`,
    `Unit: ${t.unit}`,
    `Attempts: ${t.attempts}`,
    `Scoring: ${t.scoring} (${t.scoring === "best" ? "the single best attempt" : t.scoring === "average" ? "the mean of all attempts" : "all attempts added together"})`,
    `Direction: ${t.direction} is better`,
    `Target: ${orDash(t.target)}`,
    `How to run it: ${orDash(t.description)}`,
  ].join("\n");
}

export function buildScoreContext(test: ScoreTestInfo, todayLocal: string): string {
  return ["TASK: Fill in one test result for this test.", "", "TEST", testSetup(test), "", `Today: ${todayLocal}`].join("\n");
}

function renderReport(r: Pick<ReportRow, "type" | "title" | "date" | "content">): string {
  const head = `### ${REPORT_LABEL[r.type as ReportType] ?? r.type} — ${r.date} — ${r.title}`;
  const c = r.content ?? {};
  if (r.type === "blurb") return `${head}\n${String(c.text ?? "").trim()}`;
  if (r.type === "baseline") {
    return [head, ...BASELINE_FIELDS.map((f) => `${f.label.replace(/ \(one per line\)/, "")}: ${f.list ? toStringList(c[f.key]).join("; ") : orDash(c[f.key])}`)].join("\n");
  }
  const skills = PROGRESS_SKILLS.map((s) => {
    const a = (c[s.key] ?? {}) as Record<string, unknown>;
    return `${s.label}: ${a.rating ? `${a.rating}/5` : "not rated"}. ${orDash(a.notes)}`;
  });
  return [head, ...skills, ...PROGRESS_SUMMARY_FIELDS.map((f) => `${f.label}: ${orDash(c[f.key])}`)].join("\n");
}

function assemble(player: ReportPlayer, h: ReportHistory, reportType: ReportType, reports: ReportRow[], leftOut: number): string {
  const parts: string[] = [];
  parts.push(`TASK: Write a ${REPORT_LABEL[reportType]} for this player. Today: ${h.todayLocal}`);
  parts.push(
    ["PLAYER", `Name: ${player.name}`, `Age: ${orDash(player.age)}`, `Position: ${orDash(player.position)}`,
      `Secondary position: ${orDash(player.secondaryPosition)}`, `Dominant foot: ${orDash(player.dominantFoot)}`, `Team: ${orDash(player.team)}`].join("\n"),
  );
  if (h.pkg) {
    parts.push(["PROGRAM", `${h.pkg.config?.name ?? "Package"} with ${h.pkg.coach}`,
      `Completed ${h.pkg.usage.completed} of ${h.pkg.usage.total} sessions, ${h.pkg.usage.scheduled} scheduled`].join("\n"));
  }
  parts.push([`SESSIONS`, `Sessions: ${h.sessions.length}`, ...h.sessions.map((s) => `- ${s.localDate} ${s.label} (${s.status})`)].join("\n"));
  if (h.focus) parts.push(`CURRENT FOCUS (set ${h.focus.updatedDate})\n${h.focus.text}`);
  if (h.tests.length) {
    parts.push(["TESTS", ...h.tests.map((t) =>
      [`- ${t.title}: ${t.measure} (${t.attempts} attempts, ${t.scoring} score, ${t.direction} is better${t.target != null ? `, target ${formatScore(t.target, t.unit)}` : ""})`,
        ...t.results.map((r) => `  - ${r.date}: ${r.values.join(", ")} → ${formatScore(r.score, t.unit)}${r.notes ? `. ${r.notes}` : ""}`)].join("\n"))].join("\n"));
  } else parts.push("TESTS\nNone yet.");
  const reportBlock = ["EARLIER REPORTS (oldest first)"];
  if (leftOut > 0) reportBlock.push(`(${leftOut} older session notes left out)`);
  reportBlock.push(...(reports.length ? reports.map(renderReport) : ["None yet."]));
  parts.push(reportBlock.join("\n\n"));
  const reviewed = h.film.filter((f) => f.responseNotes);
  if (reviewed.length) parts.push(["FILM ANALYSES", ...reviewed.map((f) => `- ${f.reviewedDate ?? f.submittedDate} ${f.title}: ${f.responseNotes}`)].join("\n"));
  return parts.join("\n\n");
}

export function buildReportContext(player: ReportPlayer, history: ReportHistory, reportType: ReportType, maxChars = 60000): string {
  const reports = [...history.reports].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  let kept = reports;
  let leftOut = 0;
  let text = assemble(player, history, reportType, kept, leftOut);
  while (text.length > maxChars) {
    const oldestNote = kept.findIndex((r) => r.type === "blurb");
    if (oldestNote === -1) break;
    kept = kept.filter((_, i) => i !== oldestNote);
    leftOut += 1;
    text = assemble(player, history, reportType, kept, leftOut);
  }
  return text;
}
