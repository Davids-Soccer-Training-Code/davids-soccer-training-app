import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReportContext, buildScoreContext, buildTestContext, type ReportHistory, type ReportPlayer } from "./context";

const player: ReportPlayer = { name: "Leo Martinez", age: 11, position: "Winger", secondaryPosition: null, dominantFoot: "Right", team: "U12 Premier" };

const history: ReportHistory = {
  pkg: null,
  sessions: [
    { sessionId: 1, source: "first", packageId: null, localDate: "2026-10-01", localTime: "4:30 PM", isPast: true, title: null, location: null, label: "First session", status: "Completed" },
    { sessionId: 2, source: "regular", packageId: null, localDate: "2026-10-08", localTime: "4:30 PM", isPast: true, title: null, location: null, label: "Private session", status: "Completed" },
  ],
  tests: [
    { id: "t1", title: "Weak-foot passing", description: null, measure: "Gate passes out of 10", unit: "reps", attempts: 3, scoring: "best", direction: "higher", target: 8, sortOrder: 0,
      results: [{ id: "r1", date: "2026-10-01", values: [4, 5, 6], score: 6, notes: "tired" }] },
  ],
  reports: [
    { id: "a", type: "blurb", title: "Session 1", date: "2026-10-01", content: { text: "Worked on first touch." } },
    { id: "b", type: "baseline", title: "Initial Review", date: "2026-10-08", content: { early_coaching_read: "Quick learner", early_strengths: ["Pace"], early_focus_areas: ["Weak foot"], learning_notes: "", starting_direction: ["Touch"] } },
  ],
  film: [],
  focus: { text: "Scanning before receiving", updatedDate: "2026-10-08" },
  todayLocal: "2026-12-17",
};

test("buildTestContext says only the coach's words are used", () => {
  assert.match(buildTestContext(), /new custom test/i);
});

test("buildScoreContext includes the test setup and today", () => {
  const text = buildScoreContext({ title: "Sprint", measure: "10-yard sprint", unit: "s", attempts: 3, scoring: "best", direction: "lower", target: 1.9, description: null }, "2026-12-17");
  assert.match(text, /Sprint/);
  assert.match(text, /Attempts: 3/);
  assert.match(text, /lower is better/);
  assert.match(text, /Today: 2026-12-17/);
});

test("buildReportContext includes player, sessions, tests, focus and earlier reports", () => {
  const text = buildReportContext(player, history, "progress");
  for (const piece of ["Leo Martinez", "Winger", "U12 Premier", "Sessions: 2", "Weak-foot passing", "2026-10-01: 4, 5, 6", "Scanning before receiving", "Worked on first touch.", "Quick learner", "Pace", "Midterm Review"]) {
    assert.ok(text.includes(piece), piece);
  }
  assert.ok(text.indexOf("Session 1") < text.indexOf("Initial Review"), "oldest first");
});

test("buildReportContext drops the oldest session notes first when too long", () => {
  const notes = Array.from({ length: 30 }, (_, i) => ({
    id: `n${i}`, type: "blurb" as const, title: `Note ${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`, content: { text: "x".repeat(500) },
  }));
  const big = { ...history, reports: [...notes, history.reports[1]] };
  const text = buildReportContext(player, big, "final", 6000);
  assert.ok(text.length <= 6000 + 200, `length ${text.length}`);
  assert.ok(!text.includes("Note 0\n"), "oldest note dropped");
  assert.ok(text.includes("Note 29"), "newest note kept");
  assert.ok(text.includes("Quick learner"), "reviews kept");
  assert.match(text, /older session notes left out/);
});
