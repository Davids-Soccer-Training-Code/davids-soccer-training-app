# Player Program Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the CRM-driven player program (dashboard, calendar, training, custom tests, development reviews, film review) and rebuild the admin player page to manage it.

**Architecture:** Pure program rules live in `lib/program/rules.ts`, which has no DB access and is fully unit tested. A server-only loader, `lib/program/data.ts`, reads the CRM and app tables and returns one `ProgramSnapshot`. Player tabs are server pages that render from the snapshot. A few client components handle the calendar, dialogs and uploads. Admin mutations go through `assertAdmin` routes. The admin page is a server page that loads the snapshot and renders client tab components, which call `router.refresh()` after saving.

**Tech Stack:** Next.js 16 app router, React, TypeScript, Neon serverless SQL (`sql` from `@/db`), `@vercel/blob` + `@vercel/blob/client` (multipart client upload), lucide-react icons, `tsx --test` with `node:test`.

Spec: `docs/superpowers/specs/2026-12-16-player-program-dashboard-design.md`.

## Global Constraints

- **Dates:** Arizona calendar dates come from SQL: `to_char((x::timestamptz) AT TIME ZONE 'America/Phoenix', 'YYYY-MM-DD')`. A session's "past" test is `(session_date::timestamptz) <= now()` in SQL.
- **Sessions:** cancelled sessions (`cancelled = true`) are never shown or counted.
- **Package usage counts every non-cancelled session on the package**, whichever sibling attended it.
- **Film allowance:** `6_week_*` gets 0, `12_week_*` gets 1, `complete_player_program` gets 2. Any other package or none gets 0.
- **Tests:** at most 3 non-archived custom tests per player. Attempts are 1–20. Scoring is `best | average | total`. Direction is `higher | lower`.
- **Coach film responses:** an upload (a blob URL on `*.public.blob.vercel-storage.com`) or a YouTube URL only.
- **Player film uploads:** `video/*`, at most 20 GB.
- **Shared prod DB:** never run the migration or any write against `.env` `DATABASE_URL` without David's explicit yes in chat. Snapshot rows before any test write.
- **Styling:** use the prototype's tokens, scoped under `.dst`, plus `html.dark .dst` overrides for the app's dark mode.
- **Every commit message ends with:** `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- **Before each commit:** run `npx tsc --noEmit`, `npm test` and `npm run build` (build at least at the end of each UI task).

## File Map

| File | Responsibility |
|---|---|
| `lib/program/rules.ts` | Pure: program config, package pick, usage, session numbering, scoring, change wording, YouTube parse, calendar assembly |
| `lib/program/rules.test.ts` | Unit tests for rules |
| `lib/program/data.ts` | server-only SQL loaders → `ProgramSnapshot` |
| `migrations/0062_player_program.sql` | New tables + `final` report type |
| `app/ui/program/program.css` | Scoped design tokens/components (`.dst`) |
| `app/ui/program/Icon.tsx`, `Calendar.tsx`, `EventDialog.tsx`, `TestChart.tsx`, `bits.tsx` | Shared UI pieces |
| `app/player/[playerId]/{page,calendar,training,progress,reviews,film,settings}` | Player tabs |
| `app/player/[playerId]/ui/PlayerSidebar.tsx` | New nav |
| `app/player/[playerId]/film/ui/FilmUploader.tsx` | Client upload + link form |
| `app/api/players/[playerId]/film/route.ts`, `film/upload/route.ts` | Player film API |
| `app/api/admin/players/[playerId]/custom-tests/**`, `focus`, `film/**` | Admin APIs |
| `app/admin/player/[playerId]/ui/*Tab.tsx`, `AdminPlayerShell.tsx` | Admin rebuild |
| `lib/coachingReports.ts`, `app/admin/coach/add-report/ui/AddReportForm.tsx` | Add `final` type, edit mode |
| CRM repo `app/api/package-types/route.ts` | New built-in package type |

---

### Task 1: CRM package type

**Files:**
- Modify: `/Users/davidfales/davids-soccer-training-crm/app/api/package-types/route.ts` (`BUILTIN_PACKAGE_TYPES`)
- Modify: `/Users/davidfales/davids-soccer-training-crm/lib/types.ts` (`BuiltinPackageType`)
- Modify: label maps in `app/packages/[id]/page.tsx` and `components/customers/CustomerList.tsx`

- [ ] **Step 1:** Add to `BUILTIN_PACKAGE_TYPES`:
```ts
  { key: 'complete_player_program', label: 'The Complete Player Program (12 sessions)', total_sessions: 12, sessions_per_week: 1 },
```
- [ ] **Step 2:** Add `| 'complete_player_program'` to `BuiltinPackageType`. Add `'complete_player_program': 'Complete Player Program'` to both label maps.
- [ ] **Step 3:** Run `npx tsc --noEmit` in the CRM repo. Expected: no errors.
- [ ] **Step 4:** Commit in the CRM repo: `Add The Complete Player Program package type`.

Seeding happens through `ensurePackageTypeTables` (`ON CONFLICT DO NOTHING`) the next time the CRM package-types API runs. That is an insert into `crm_package_types` in prod, which happens on CRM deploy and is covered by the push decision.

---

### Task 2: Program rules (pure) + tests

**Files:**
- Create: `lib/program/rules.ts`, `lib/program/rules.test.ts`
- Modify: `package.json` test script → `"test": "tsx --test 'lib/**/*.test.ts'"`

**Interfaces (Produces):**
```ts
export type ProgramConfig = { name: string; filmReviews: number };
export function programFor(packageType: string | null): ProgramConfig | null;
export type PackageRow = { id: number; packageType: string; totalSessions: number; coachName: string | null };
export type PlayerSessionRow = { sessionId: number; source: "regular" | "first"; packageId: number | null; localDate: string; localTime: string; isPast: boolean; title: string | null; location: string | null };
export function pickPackage(active: PackageRow[], playerSessions: PlayerSessionRow[]): PackageRow | null;
export type Usage = { total: number; completed: number; scheduled: number; remaining: number };
export function packageUsage(total: number, packageSessionsPast: boolean[]): Usage;
export type NumberedSession = PlayerSessionRow & { label: string; status: "Completed" | "Scheduled" };
export function numberSessions(pkgId: number | null, sessions: PlayerSessionRow[]): NumberedSession[];
export type Scoring = "best" | "average" | "total"; export type Direction = "higher" | "lower";
export function scoreAttempts(values: number[], scoring: Scoring, direction: Direction): number;
export type Change = { pct: number | null; improved: boolean | null; label: string };
export function changeFromBaseline(baseline: number, latest: number, direction: Direction, unit: string): Change;
export function formatScore(n: number, unit: string): string;
export function parseYouTubeId(url: string): string | null;
export function coachDisplayName(name: string | null): string;
export type EventKind = "session" | "test" | "report" | "film";
export type CalendarEvent = { id: string; date: string; time: string | null; kind: EventKind; title: string; fullTitle: string; status: string; detail: string };
export function buildCalendar(input: CalendarInput): CalendarEvent[];
export type CalendarInput = {
  sessions: NumberedSession[];
  testDays: { date: string; tests: number }[];
  reports: { id: string; type: ReportKind; title: string; date: string }[];
  film: { id: string; title: string; submittedDate: string; reviewedDate: string | null; number: number }[];
};
export type ReportKind = "baseline" | "progress" | "final" | "blurb";
export const REPORT_NAME: Record<ReportKind, string>; // Initial Review, Midterm Review, Final Review, Session Note
```

- [ ] **Step 1: Write the failing tests** in `lib/program/rules.test.ts`:
```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  programFor, pickPackage, packageUsage, numberSessions, scoreAttempts,
  changeFromBaseline, formatScore, parseYouTubeId, coachDisplayName, buildCalendar,
  type PlayerSessionRow,
} from "./rules";

const s = (o: Partial<PlayerSessionRow>): PlayerSessionRow => ({
  sessionId: 1, source: "regular", packageId: 10, localDate: "2026-12-01",
  localTime: "4:00 PM", isPast: true, title: null, location: null, ...o,
});

test("programFor maps package types to film allowance", () => {
  assert.deepEqual(programFor("6_week_1x"), { name: "6-Week Program", filmReviews: 0 });
  assert.deepEqual(programFor("6_week_2x"), { name: "6-Week Program", filmReviews: 0 });
  assert.deepEqual(programFor("12_week_2x"), { name: "12-Week Program", filmReviews: 1 });
  assert.deepEqual(programFor("complete_player_program"), { name: "The Complete Player Program", filmReviews: 2 });
  assert.equal(programFor("4_sessions"), null);
  assert.equal(programFor(null), null);
});

test("pickPackage uses the active package on the latest regular session", () => {
  const a = { id: 10, packageType: "6_week_1x", totalSessions: 6, coachName: null };
  const b = { id: 11, packageType: "12_week_1x", totalSessions: 12, coachName: null };
  const sessions = [
    s({ sessionId: 1, packageId: 10, localDate: "2026-10-01" }),
    s({ sessionId: 2, packageId: 11, localDate: "2026-12-01" }),
    s({ sessionId: 3, packageId: null, source: "first", localDate: "2026-12-20" }),
  ];
  assert.equal(pickPackage([a, b], sessions)?.id, 11);
});

test("pickPackage falls back to the only active package, else null", () => {
  const a = { id: 10, packageType: "6_week_1x", totalSessions: 6, coachName: null };
  const b = { id: 11, packageType: "12_week_1x", totalSessions: 12, coachName: null };
  assert.equal(pickPackage([a], [])?.id, 10);
  assert.equal(pickPackage([a, b], []), null);
  assert.equal(pickPackage([], [s({})]), null);
  // Sessions only on an inactive package: fall back to the single active one.
  assert.equal(pickPackage([a], [s({ packageId: 99 })])?.id, 10);
});

test("packageUsage counts past and future, clamps remaining at 0", () => {
  assert.deepEqual(packageUsage(12, [true, true, false]), { total: 12, completed: 2, scheduled: 1, remaining: 9 });
  assert.deepEqual(packageUsage(2, [true, true, true]), { total: 2, completed: 3, scheduled: 0, remaining: 0 });
});

test("numberSessions numbers package sessions in date order and labels first sessions", () => {
  const out = numberSessions(10, [
    s({ sessionId: 3, localDate: "2026-12-10", isPast: false }),
    s({ sessionId: 1, localDate: "2026-11-01" }),
    s({ sessionId: 9, source: "first", packageId: null, localDate: "2026-10-01" }),
    s({ sessionId: 2, packageId: 77, localDate: "2026-11-15" }),
  ]);
  assert.deepEqual(out.map((x) => [x.sessionId, x.label, x.status]), [
    [9, "First session", "Completed"],
    [1, "Session 1", "Completed"],
    [2, "Private session", "Completed"],
    [3, "Session 2", "Scheduled"],
  ]);
});

test("scoreAttempts", () => {
  assert.equal(scoreAttempts([4, 7, 5], "best", "higher"), 7);
  assert.equal(scoreAttempts([18.6, 17.2, 19], "best", "lower"), 17.2);
  assert.equal(scoreAttempts([4, 6], "average", "higher"), 5);
  assert.equal(scoreAttempts([4, 6], "total", "lower"), 10);
  assert.throws(() => scoreAttempts([], "best", "higher"));
});

test("changeFromBaseline wording follows direction and unit", () => {
  assert.deepEqual(changeFromBaseline(40, 65, "higher", "%"), { pct: 62.5, improved: true, label: "+62.5%" });
  assert.deepEqual(changeFromBaseline(18.6, 15.2, "lower", "s"), { pct: 18.3, improved: true, label: "18.3% faster" });
  assert.deepEqual(changeFromBaseline(10, 12, "lower", "reps"), { pct: -20, improved: false, label: "20.0% higher" });
  assert.deepEqual(changeFromBaseline(50, 45, "higher", "%"), { pct: -10, improved: false, label: "-10.0%" });
  assert.deepEqual(changeFromBaseline(0, 5, "higher", "reps"), { pct: null, improved: true, label: "+5 reps" });
  assert.deepEqual(changeFromBaseline(5, 5, "higher", "reps"), { pct: 0, improved: null, label: "No change" });
});

test("formatScore", () => {
  assert.equal(formatScore(65, "%"), "65%");
  assert.equal(formatScore(15.234, "s"), "15.23s");
  assert.equal(formatScore(12, "reps"), "12 reps");
});

test("parseYouTubeId accepts youtube URLs only", () => {
  assert.equal(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ?t=3"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://vimeo.com/123"), null);
  assert.equal(parseYouTubeId("not a url"), null);
});

test("coachDisplayName", () => {
  assert.equal(coachDisplayName("David Fales"), "Coach David");
  assert.equal(coachDisplayName(null), "Coach David");
});

test("buildCalendar merges sources sorted by date", () => {
  const sessions = numberSessions(10, [s({ sessionId: 1, localDate: "2026-12-01" })]);
  const ev = buildCalendar({
    sessions,
    testDays: [{ date: "2026-12-01", tests: 3 }],
    reports: [{ id: "r1", type: "baseline", title: "Start", date: "2026-11-30" }],
    film: [{ id: "f1", title: "Game", submittedDate: "2026-12-02", reviewedDate: "2026-12-04", number: 1 }],
  });
  assert.deepEqual(ev.map((e) => [e.date, e.kind, e.title, e.status]), [
    ["2026-11-30", "report", "Initial review", "Published"],
    ["2026-12-01", "session", "Session 1", "Completed"],
    ["2026-12-01", "test", "Test results", "Completed"],
    ["2026-12-02", "film", "Film submitted", "Submitted"],
    ["2026-12-04", "film", "Film review 1", "Reviewed"],
  ]);
});
```
- [ ] **Step 2:** Run `npm test`. Expected: FAIL (`Cannot find module './rules'`).
- [ ] **Step 3: Implement** `lib/program/rules.ts`:
```ts
// Pure program rules. No DB access, so everything here is unit tested.

export type ProgramConfig = { name: string; filmReviews: number };

export function programFor(packageType: string | null): ProgramConfig | null {
  if (!packageType) return null;
  if (packageType === "complete_player_program") return { name: "The Complete Player Program", filmReviews: 2 };
  if (packageType.startsWith("12_week_")) return { name: "12-Week Program", filmReviews: 1 };
  if (packageType.startsWith("6_week_")) return { name: "6-Week Program", filmReviews: 0 };
  return null;
}

export type PackageRow = { id: number; packageType: string; totalSessions: number; coachName: string | null };

export type PlayerSessionRow = {
  sessionId: number;
  source: "regular" | "first";
  packageId: number | null;
  localDate: string;
  localTime: string;
  isPast: boolean;
  title: string | null;
  location: string | null;
};

const byDate = (a: { localDate: string; localTime: string }, b: { localDate: string; localTime: string }) =>
  a.localDate === b.localDate ? toMinutes(a.localTime) - toMinutes(b.localTime) : a.localDate < b.localDate ? -1 : 1;

function toMinutes(t: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t.trim());
  if (!m) return 0;
  const h = (Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0);
  return h * 60 + Number(m[2]);
}

export function pickPackage(active: PackageRow[], playerSessions: PlayerSessionRow[]): PackageRow | null {
  const activeIds = new Map(active.map((p) => [p.id, p]));
  const onActive = playerSessions
    .filter((x) => x.source === "regular" && x.packageId !== null && activeIds.has(x.packageId))
    .sort(byDate);
  const latest = onActive[onActive.length - 1];
  if (latest) return activeIds.get(latest.packageId!)!;
  return active.length === 1 ? active[0] : null;
}

export type Usage = { total: number; completed: number; scheduled: number; remaining: number };

export function packageUsage(total: number, packageSessionsPast: boolean[]): Usage {
  const completed = packageSessionsPast.filter(Boolean).length;
  const scheduled = packageSessionsPast.length - completed;
  return { total, completed, scheduled, remaining: Math.max(0, total - completed - scheduled) };
}

export type NumberedSession = PlayerSessionRow & { label: string; status: "Completed" | "Scheduled" };

export function numberSessions(pkgId: number | null, sessions: PlayerSessionRow[]): NumberedSession[] {
  let n = 0;
  return sessions
    .slice()
    .sort(byDate)
    .map((x) => {
      const label =
        x.source === "first" ? "First session"
        : pkgId !== null && x.packageId === pkgId ? `Session ${++n}`
        : "Private session";
      return { ...x, label, status: x.isPast ? "Completed" : "Scheduled" };
    });
}

export type Scoring = "best" | "average" | "total";
export type Direction = "higher" | "lower";

export function scoreAttempts(values: number[], scoring: Scoring, direction: Direction): number {
  if (values.length === 0 || values.some((v) => !Number.isFinite(v))) throw new Error("Need at least one number");
  if (scoring === "total") return round(values.reduce((a, b) => a + b, 0));
  if (scoring === "average") return round(values.reduce((a, b) => a + b, 0) / values.length);
  return direction === "lower" ? Math.min(...values) : Math.max(...values);
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

const TIME_UNITS = new Set(["s", "sec", "secs", "second", "seconds", "min", "mins", "minutes"]);

export type Change = { pct: number | null; improved: boolean | null; label: string };

export function changeFromBaseline(baseline: number, latest: number, direction: Direction, unit: string): Change {
  if (latest === baseline) return { pct: 0, improved: null, label: "No change" };
  const improved = direction === "higher" ? latest > baseline : latest < baseline;
  if (baseline === 0) {
    const d = round(latest - baseline);
    return { pct: null, improved, label: `${d > 0 ? "+" : ""}${formatScore(d, unit)}` };
  }
  if (direction === "higher") {
    const pct = round(((latest - baseline) / Math.abs(baseline)) * 100, 1);
    return { pct, improved, label: `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%` };
  }
  const pct = round(((baseline - latest) / Math.abs(baseline)) * 100, 1);
  const word = TIME_UNITS.has(unit.trim().toLowerCase()) ? (pct > 0 ? "faster" : "slower") : pct > 0 ? "lower" : "higher";
  return { pct, improved, label: `${Math.abs(pct).toFixed(1)}% ${word}` };
}

export function formatScore(n: number, unit: string): string {
  const v = String(round(n));
  const u = unit.trim();
  if (!u) return v;
  return u === "%" || u === "s" ? `${v}${u}` : `${v} ${u}`;
}

export function parseYouTubeId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const ok = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? id : null);
  if (host === "youtu.be") return ok(u.pathname.slice(1).split("/")[0]);
  if (host !== "youtube.com") return null;
  if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
  const m = /^\/(shorts|embed|live)\/([\w-]+)/.exec(u.pathname);
  return ok(m?.[2]);
}

export function coachDisplayName(name: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return `Coach ${first || "David"}`;
}

export type ReportKind = "baseline" | "progress" | "final" | "blurb";

export const REPORT_NAME: Record<ReportKind, string> = {
  baseline: "Initial Review",
  progress: "Midterm Review",
  final: "Final Review",
  blurb: "Session Note",
};

export type EventKind = "session" | "test" | "report" | "film";

export type CalendarEvent = {
  id: string; date: string; time: string | null; kind: EventKind;
  title: string; fullTitle: string; status: string; detail: string;
};

export type CalendarInput = {
  sessions: NumberedSession[];
  testDays: { date: string; tests: number }[];
  reports: { id: string; type: ReportKind; title: string; date: string }[];
  film: { id: string; title: string; submittedDate: string; reviewedDate: string | null; number: number }[];
};

const KIND_ORDER: Record<EventKind, number> = { report: 0, session: 1, test: 2, film: 3 };

export function buildCalendar(input: CalendarInput): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const x of input.sessions) {
    out.push({
      id: `session-${x.source}-${x.sessionId}`, date: x.localDate, time: x.localTime, kind: "session",
      title: x.label, fullTitle: `Private Training · ${x.label}`, status: x.status,
      detail: [x.title, x.location].filter(Boolean).join(" · "),
    });
  }
  for (const d of input.testDays) {
    out.push({
      id: `test-${d.date}`, date: d.date, time: null, kind: "test", title: "Test results",
      fullTitle: "Performance testing", status: "Completed",
      detail: `${d.tests} test${d.tests === 1 ? "" : "s"} recorded.`,
    });
  }
  for (const r of input.reports) {
    const name = REPORT_NAME[r.type];
    out.push({
      id: `report-${r.id}`, date: r.date, time: null, kind: "report",
      title: name.charAt(0) + name.slice(1).toLowerCase(), fullTitle: name, status: "Published", detail: r.title,
    });
  }
  for (const f of input.film) {
    out.push({
      id: `film-sub-${f.id}`, date: f.submittedDate, time: null, kind: "film", title: "Film submitted",
      fullTitle: "Film Analysis · Footage submitted", status: "Submitted", detail: f.title,
    });
    if (f.reviewedDate) {
      out.push({
        id: `film-rev-${f.id}`, date: f.reviewedDate, time: null, kind: "film", title: `Film review ${f.number}`,
        fullTitle: `Film Analysis · Review ${f.number}`, status: "Reviewed", detail: f.title,
      });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? KIND_ORDER[a.kind] - KIND_ORDER[b.kind] : a.date < b.date ? -1 : 1));
}
```
Note: `"Initial Review"` → title `"Initial review"` (sentence case for chips).
- [ ] **Step 4:** Update the `package.json` test script, then run `npm test`. Expected: all pass, including the existing `lib/*.test.ts`.
- [ ] **Step 5:** Commit: `Program rules: package pick, usage, scoring, calendar (unit tested)`.

---

### Task 3: Migration

**Files:** Create `migrations/0062_player_program.sql`

- [ ] **Step 1:** Write the file with the SQL from spec §2, with these exact names:
  - `attempt_values numeric[]` in results.
  - Indexes `player_custom_tests(crm_player_id)`, `player_custom_test_results(test_id, result_date)`, `player_film_submissions(crm_player_id, submitted_at DESC)`.
  - `set_updated_at` triggers on the three tables that have `updated_at`, following `0038`.
  - The constraint swap, using the confirmed name `player_coaching_reports_type_check`.
- [ ] **Step 2:** Show David the SQL and ask in chat: "Run migration 0062 on the shared prod DB?" **Stop until he says yes.**
- [ ] **Step 3:** After the yes, run `npm run migrate`. Expected: `0062_player_program.sql` applied.
- [ ] **Step 4:** Verify with read-only queries: the three tables exist, and the constraint text includes `final`.
- [ ] **Step 5:** Commit: `Migration 0062: custom tests, film submissions, focus, final report type`.

---

### Task 4: Program loader

**Files:** Create `lib/program/data.ts`

**Interfaces (Produces):**
```ts
export type CustomTest = { id: string; title: string; description: string | null; measure: string; unit: string; attempts: number; scoring: Scoring; direction: Direction; target: number | null; sortOrder: number; results: TestResult[] };
export type TestResult = { id: string; date: string; values: number[]; score: number; notes: string | null };
export type ReportRow = { id: string; type: ReportKind; title: string; date: string; content: Record<string, unknown> };
export type FilmRow = { id: string; title: string; notes: string | null; source: "upload" | "link"; videoUrl: string; fileName: string | null; sizeBytes: number | null; durationSeconds: number | null; status: "submitted" | "reviewed"; responseKind: "upload" | "youtube" | null; responseUrl: string | null; responseNotes: string | null; submittedDate: string; reviewedDate: string | null; packageId: number | null; number: number };
export type ProgramSnapshot = {
  pkg: (PackageRow & { config: ProgramConfig | null; usage: Usage; coach: string }) | null;
  sessions: NumberedSession[];          // this player's, oldest first
  tests: CustomTest[];                  // non-archived, sort_order then created_at
  reports: ReportRow[];                 // newest first
  film: FilmRow[];                      // newest first
  filmAllowance: number;                // 0 when no program
  filmUsed: number;                     // submissions against current package
  focus: { text: string; updatedDate: string } | null;
  events: CalendarEvent[];
  todayLocal: string;                   // Arizona YYYY-MM-DD
};
export async function loadProgram(player: { id: number; parentId: number }): Promise<ProgramSnapshot>;
export async function getFilmQuota(player: { id: number; parentId: number }): Promise<{ allowance: number; used: number; packageId: number | null }>;
```

- [ ] **Step 1:** Implement with these queries, run in parallel with `Promise.all`:
```ts
const PHX = "America/Phoenix";
// active packages for the parent
sql`SELECT p.id, p.package_type, p.total_sessions, st.name AS coach_name
    FROM crm_packages p LEFT JOIN crm_staff st ON st.id = p.coach_id
    WHERE p.parent_id = ${parentId} AND p.is_active`
// this player's sessions (regular + first)
sql`SELECT 'regular'::text AS source, cs.id AS session_id, cs.package_id, cs.title, cs.location,
      to_char((cs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'YYYY-MM-DD') AS local_date,
      to_char((cs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'FMHH12:MI AM') AS local_time,
      (cs.session_date::timestamptz) <= now() AS is_past
    FROM crm_session_attendees a JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
    WHERE a.player_id = ${playerId} AND cs.cancelled = false
    UNION ALL
    SELECT 'first', fs.id, NULL, fs.title, fs.location,
      to_char((fs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'YYYY-MM-DD'),
      to_char((fs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'FMHH12:MI AM'),
      (fs.session_date::timestamptz) <= now()
    FROM crm_session_attendees a JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
    WHERE a.player_id = ${playerId} AND fs.cancelled = false`
// tests + results, reports, film, focus, today
sql`SELECT id, title, description, measure, unit, attempts, scoring, direction, target::float8 AS target, sort_order
    FROM player_custom_tests WHERE crm_player_id = ${playerId} AND archived_at IS NULL
    ORDER BY sort_order, created_at`
sql`SELECT r.id, r.test_id, r.result_date::text AS date, r.attempt_values::float8[] AS vals, r.score::float8 AS score, r.notes
    FROM player_custom_test_results r JOIN player_custom_tests t ON t.id = r.test_id
    WHERE t.crm_player_id = ${playerId} AND t.archived_at IS NULL ORDER BY r.result_date, r.created_at`
sql`SELECT id, type, title, report_date::text AS date, content FROM player_coaching_reports
    WHERE crm_player_id = ${playerId} ORDER BY report_date DESC, created_at DESC`
sql`SELECT *, to_char(submitted_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS submitted_date,
      to_char(reviewed_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS reviewed_date
    FROM player_film_submissions WHERE crm_player_id = ${playerId} ORDER BY submitted_at ASC`
sql`SELECT focus, to_char(updated_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS d FROM player_program_focus WHERE crm_player_id = ${playerId}`
sql`SELECT to_char(now() AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS today`
```
  Then:
  - `pkg = pickPackage(active, sessions)`.
  - If `pkg`, load package-wide past flags: `sql\`SELECT (session_date::timestamptz) <= now() AS is_past FROM crm_sessions WHERE package_id = ${pkg.id} AND cancelled = false\``.
  - `usage = packageUsage(pkg.totalSessions, flags)`.
  - `config = programFor(pkg.packageType)`.
  - `filmAllowance = config?.filmReviews ?? 0`.
  - `filmUsed` = film rows with `crm_package_id === pkg.id`.
  - Film `number` = 1-based index in submitted order. Then reverse to newest first.
  - Test days = distinct result dates with a count of tests.
  - `events = buildCalendar({...})`.
  - The `blurb` type maps to `ReportKind` as is.

  `getFilmQuota` reuses the packages + sessions queries and counts `player_film_submissions` with `crm_package_id = pkg.id`.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: clean.
- [ ] **Step 3:** Smoke test read-only in a scratch script against a real player who has an active package (e.g. a player on package 61 or 45). Print `pkg.usage`, the session labels and the event count. Expected: plausible numbers, and no write queries are issued.
- [ ] **Step 4:** Commit: `Program loader: one snapshot from CRM + app tables`.

---

### Task 5: Shared program UI kit

**Files:** Create `app/ui/program/program.css`, `Icon.tsx`, `bits.tsx`, `Calendar.tsx`, `EventDialog.tsx`, `TestChart.tsx`

- [ ] **Step 1: `program.css`.** Port the prototype `<style>` block, scoped:
  - Every selector is prefixed with `.dst ` (e.g. `.dst .card`, `.dst .btn.primary`). `:root` vars move to `.dst { --green:#008c62; ... }`.
  - Drop the prototype's `.header*`, `.shell`, `.side*`, `.footer`, dialog-backdrop and toast rules for layout. Keep `.dialog-back/.dialog` for `EventDialog`.
  - Keep all component classes: `card, btn, pill, dot, bar, hero, ring, stats, stat, columns, calendar-card, cal-*, day, event, legend, event-row, date-box, focus, test-overview, test-mini, calendar-large, filters, filter-button, agenda, stat-row, metric-card, session-table, credits, credit, chart-*, review-*, upload-area, upload-drop, film*, timecode, page-top, section-head, subtle, row, spread, stack`.
  - Keep both `@media` blocks, prefixed.
  - Add dark overrides:
  ```css
  html.dark .dst{--ink:#e7edf0;--muted:#97a6ae;--border:#26323a;--bg:#0f151b;--green-bg:#0f2a20;--blue-bg:#14233a;--purple-bg:#24183a;--orange-bg:#2e2412}
  html.dark .dst .card,html.dark .dst .btn,html.dark .dst .day,html.dark .dst .navbtn,html.dark .dst .filter-button{background:#141a22;border-color:#26323a;color:var(--ink)}
  html.dark .dst .hero,html.dark .dst .upload-area{background:linear-gradient(110deg,#141a22,#10241c)}
  html.dark .dst .day.today{background:#10241c}
  ```
- [ ] **Step 2: `Icon.tsx`.** `export function Icon({ name, size = 17 }: { name: keyof typeof ICONS; size?: number })` maps the prototype icon names to lucide-react components:
  - LayoutDashboard, CalendarDays, CalendarCheck, ChartNoAxesCombined, ClipboardList, Video, Settings, ChevronRight, ChevronLeft, Check, Clock3, Plus, ArrowUpRight, Target, CircleCheck, Info, TrendingUp, TrendingDown, ExternalLink, FileText, Calendar, UploadCloud, Link, Play, Film, UserRound, GraduationCap, Download, X.
  - Render with `strokeWidth={1.8}`.
- [ ] **Step 3: `bits.tsx`** (server-safe, no hooks):
```tsx
export function PageTop({ title, sub, actions }: { title: string; sub: string; actions?: React.ReactNode });
export function SectionHead({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode });
export function Pill({ children, tone = "green" }: { children: React.ReactNode; tone?: "green"|"blue"|"purple"|"orange"|"gray" }); // green adds <span className="dot"/>
export function Stat({ icon, tone, label, value, percent, caption }: {...}); // .card.stat markup from prototype stat()
export function Ring({ done, total }: { done: number; total: number }); // conic-gradient inline style
export function EventRow({ e, href }: { e: CalendarEvent; href?: string }); // .event-row with date-box; when no href it renders a <div>
export const KIND_TONE: Record<EventKind, "green"|"blue"|"purple"|"orange"> = { session:"green", test:"blue", report:"purple", film:"orange" };
export function shortDate(iso: string): { mon: string; day: number } // "DEC", 15
```
- [ ] **Step 4: `Calendar.tsx`** (`"use client"`). Props are `{ events: CalendarEvent[]; today: string; large?: boolean; showFilters?: boolean; onSelectDay?: (d: string) => void }`.
  - Behaviour is a straight port of the prototype's `cal()` + `changeMonth` + `setFilter`, starting on the month of `today`.
  - Clicking a chip opens `EventDialog`.
  - Chips with `status === "Scheduled"` get the `scheduled` class.
  - The legend lists Training / Testing / Reviews / Film analysis.
  - With `large` and `showFilters`, it renders the filter buttons and calls `onSelectDay`.
  - Export `CalendarWithAgenda` (client), used only by `/calendar`. It wraps `Calendar large` plus the agenda column (selected-day events, else the next 4 upcoming in the month) and the "Recent history" card (last 3 non-scheduled events).
- [ ] **Step 5: `EventDialog.tsx`** (client): `{ event: CalendarEvent | null; onClose: () => void }`. Port of `showEvent`, with Escape and backdrop click closing it.
- [ ] **Step 6: `TestChart.tsx`** (server-safe SVG). Props are `{ points: { date: string; score: number }[]; unit: string; direction: Direction; target: number | null }`. Generalise the prototype `chart()`:
  - **Y range:** `min/max` across scores and target, padded by 10%. Clamp at 0 when every value is ≥ 0. Use a 0–100 domain when `unit === "%"`.
  - **X axis:** points evenly spaced from x=29 to 225 (a single point sits in the centre). Show 4 gridlines with labels.
  - **Lines:** the area path and line path, with a dashed horizontal target line when a target exists.
  - **Footer:** dates formatted `Mon D`.
  - **Gradient id:** unique per chart, via a `useId`-free counter prop `chartId: string` passed by the caller.
- [ ] **Step 7:** Run `npx tsc --noEmit`, then commit: `Program UI kit: scoped styles, calendar, chart, dialog`.

---

### Task 6: Player layout, sidebar, dashboard

**Files:**
- Modify: `app/player/[playerId]/layout.tsx` (import `@/app/ui/program/program.css`, wrap the body in `<div className="dst">`, pass a `program` summary to the sidebar)
- Modify: `app/player/[playerId]/ui/PlayerSidebar.tsx`
- Rewrite: `app/player/[playerId]/page.tsx`

- [ ] **Step 1: Sidebar.**
  - `ITEMS` becomes Dashboard `""`, Calendar `/calendar`, Private Training `/training`, Testing & Progress `/progress`, Development Reviews `/reviews`, Film Analysis `/film`, Settings `/settings`.
  - After the items, an external `<a href="https://online.davidssoccertraining.com/" target="_blank" rel="noopener noreferrer">` labelled "DST Online" with an ExternalLink icon.
  - Desktop gets a footer: `{programName}` and `{total} private training sessions` when `program` is provided.
  - The new prop is `program?: { name: string; total: number } | null`. The layout gets it from `loadProgram(player)` (only `pkg` fields).
  - The mobile drawer stays as is, using the same items.
- [ ] **Step 2: Dashboard page.** Server component. `const snap = await loadProgram(player)`. Render the prototype `dashboard()`:
  - **PageTop:** `Hey, {first}!`, with sub `Here is your {pkg.config.name}.` (or `Here's where you stand today.` when there's no program), and a "View calendar" button linking to `${base}/calendar`.
  - **Profile banner:** keep the existing amber profile-incomplete banner (Tailwind markup, unchanged).
  - **Hero, with a program:** "ACTIVE PROGRAM", `config.name`, `{coach} · {remaining} private sessions remaining`, and `Ring done={usage.completed} total={usage.total}` with `{completed} completed` / `{remaining} sessions remaining`.
  - **Hero, with a non-program package:** the same card with label "ACTIVE PACKAGE" and the name `Private training package`.
  - **Hero, with no package:** a card reading "No active program", with sub "When you start a 6- or 12-week program it will show here."
  - **Stats (4):**
    - Private training: `completed / total` (with no package, `{sessions.filter(past).length}` sessions).
    - Performance tests: `tests.length`, 100% bar when 3, caption `{n} personalized tests tracked`.
    - Development reviews: written milestones (baseline/progress/final present) `x / 3`.
    - Film analysis: `filmUsed / filmAllowance`, only when `filmAllowance > 0`. Otherwise this card shows "Last session" with the date.
  - **Columns, left side:**
    - "Development calendar" card with `<Calendar events today />`.
    - "Personalized performance tests" card with a test-mini per test: latest `formatScore`, `changeFromBaseline` label (TrendingUp when improved, TrendingDown otherwise), bar = progress toward target if a target exists, "Baseline {score}". When there are no tests: subtle text "Coach David will set up your three personalized tests."
  - **Columns, right stack:**
    - "Coming up next": events with `status === "Scheduled"`, next 3, else subtle "Nothing scheduled yet."
    - Focus card when `focus` is set (`Focus set by {coach} · Updated {date}`).
    - "Latest coach activity": last 3 events where `status !== "Scheduled"`, newest first.
    - DST Online card: title, sub "Your at-home development course", and an "Open course" link. No progress numbers.
- [ ] **Step 3:** `npx tsc --noEmit && npm run build`. Expected: pass.
- [ ] **Step 4:** Commit: `Player dashboard from the CRM program`.

---

### Task 7: Calendar and Private Training pages

**Files:** Create `app/player/[playerId]/calendar/page.tsx`, `app/player/[playerId]/training/page.tsx`

- [ ] **Step 1: Calendar page.** `PageTop` ("Calendar", "A complete timeline of training, assessments and feedback.") with no add button, then `<CalendarWithAgenda events today />`. The agenda banner text is "Sessions, test results, reports and film reviews are added to your calendar automatically."
- [ ] **Step 2: Training page** (prototype `training()`):
  - **Metric cards:** Completed `usage.completed of usage.total` (no package: count of past sessions); Remaining `usage.remaining`; Next scheduled session = first future session's `shortDate` + label + time, or "—".
  - **Session credits card** (only with a package): `total` boxes. The first `completed` are `done` with a check, the next `scheduled` are `next`, the rest are numbered. Caption `{completed} completed · {scheduled} scheduled` / `{remaining} unbooked`. Sub "Counts every session on your family's package."
  - **Session history table:** this player's sessions newest first. Columns are Session (label), Date, Time, Location, and Status (Pill green Completed / blue Scheduled).
  - **Latest session feedback card:** the newest `blurb` report's `content.text` with its date and `{coach}`. Without one: "Session notes from your coach will show here."
- [ ] **Step 3:** Build, then commit: `Player calendar and private training pages`.

---

### Task 8: Testing & Progress and Development Reviews pages

**Files:** Create `app/player/[playerId]/progress/page.tsx`, `app/player/[playerId]/reviews/page.tsx`

- [ ] **Step 1: Progress page** (prototype `progress()`):
  - **Header:** "Testing & Progress", sub "Personalized tests built around your development goals."
  - **Chart cards (one per test with at least one result):** title, big latest `formatScore`, trend line `{change.label} from baseline`, `<TestChart chartId={t.id} …/>`, and description = `t.measure` (plus `t.description` in subtle text).
  - **Tests without results:** a card with title, measure and "Not tested yet".
  - **Summary table:** Test (title + `{attempts} attempts · {scoring} · {higher|lower} is better`), Baseline, Latest, Improvement (Pill green when improved, gray when not), Target (`formatScore` or "—"). The section sub is `Last measured {latest result date} · {n} tests tracked`.
  - **No tests at all:** "Coach David will set up up to three personalized tests for you."
  - **Focus card:** shown when set.
- [ ] **Step 2: Reviews page** (prototype `reviews()`):
  - **Milestones card:** `{written} of 3 development reviews completed`, a bar, and a Pill ("In progress" / "Complete" when 3).
  - **Timeline:** three items, Initial (`baseline`), Midterm (`progress`), Final (`final`). Each uses the newest report of that type when present (`review-dot` with check, `Pill Published`, `{date} · {coach}`), otherwise a muted dot, `Pill gray "Not written yet"` and a one-line description of what the review covers (copy from the prototype).
  - **Body of a written review** (each sub-block shown only when it has content):
    - `baseline`: `early_coaching_read` paragraph, review-highlights for Strengths (`early_strengths`) and Focus areas (`early_focus_areas`), and Starting direction list.
    - `progress` / `final`: `overall_strengths`, `continue_focus`, `long_term_goals` as highlights, plus a compact skills list (`PROGRESS_SKILLS` label, rating `x/5`, notes).
  - **"Session notes" card:** every `blurb` newest first, with date and text.
- [ ] **Step 3:** Build, then commit: `Player progress and development reviews pages`.

---

### Task 9: Film — player API + page

**Files:**
- Create: `app/api/players/[playerId]/film/upload/route.ts`, `app/api/players/[playerId]/film/route.ts`
- Create: `app/player/[playerId]/film/page.tsx`, `app/player/[playerId]/film/ui/FilmUploader.tsx`

- [ ] **Step 1: Upload token route.**
```ts
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";
import { assertPlayerAccess } from "@/lib/playerAccess";
import { getFilmQuota } from "@/lib/program/data";

export async function POST(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await ctx.params;
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname) => {
        const access = await assertPlayerAccess(req, playerId);
        if (!access.ok) throw new Error("Not allowed");
        const q = await getFilmQuota(access.player);
        if (q.used >= q.allowance) throw new Error("No film reviews left on this package");
        if (!pathname.startsWith(`film/${access.crmPlayerId}/`)) throw new Error("Bad path");
        return { allowedContentTypes: ["video/*"], maximumSizeInBytes: 20 * 1024 ** 3, addRandomSuffix: true };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload refused" }, { status: 400 });
  }
}
```
- [ ] **Step 2: Submission route.**
  - `GET` returns `{ film: snapshot.film }` (player access).
  - `POST` takes body `{ title, notes?, source: "upload"|"link", videoUrl, fileName?, sizeBytes?, durationSeconds? }`.
  - Validation:
    - title is 1–120 characters.
    - `source === "upload"` requires `videoUrl` on host `*.public.blob.vercel-storage.com` with the path containing `/film/{crmPlayerId}/`.
    - `source === "link"` requires an `https:` URL.
    - The quota is checked again (`getFilmQuota`) and returns 403 with the message when used up.
  - Inserts with `crm_package_id = quota.packageId` and returns `{ id }` with status 201.
- [ ] **Step 3: `FilmUploader.tsx`** (client), props `{ playerId: string; remaining: number }`:
  - **Two buttons:** "Upload video" and "Paste video link". Each opens the `.dialog` form.
  - **Upload form:** file input (`accept="video/*"`), title, "What would you like your coach to review?" textarea.
  - **Before uploading:** read the duration with `const v = document.createElement("video"); v.preload = "metadata"; v.src = URL.createObjectURL(file); await new Promise(r => v.onloadedmetadata = r); duration = Math.round(v.duration)`.
  - **Upload call:** `upload(\`film/${playerId}/${safeName}\`, file, { access: "public", handleUploadUrl: \`/api/players/${playerId}/film/upload\`, multipart: true, onUploadProgress: ({ percentage }) => setPct(percentage) })`. Here `safeName` replaces anything outside `[\w.-]` with `-`.
  - **Then** POST to `/api/players/${playerId}/film` and `router.refresh()`.
  - **Link form:** URL, title, notes.
  - **States:** progress bar while uploading, an error message on failure, and the buttons are disabled while busy.
- [ ] **Step 4: Film page** (prototype `film()`):
  - **No program, or `filmAllowance === 0`:** a single card, "Film reviews come with 12-week programs and The Complete Player Program." Still list any past submissions.
  - **With an allowance:**
    - Upload area with the label `{filmUsed} OF {filmAllowance} FILM REVIEWS USED`, prototype copy (mention 30-second clips up to full games), and `<FilmUploader remaining>` (the button area shows "All film reviews used" when `remaining === 0`).
    - Film grid card per submission: `film-preview` (the pitch art from the prototype). Uploads get a play overlay and duration `m:ss` / `h:mm:ss`; links show "Link".
    - Each card has title, `Submitted {date}` (+ ` · Reviewed {date} by {coach}`), a status Pill (orange Submitted / green Reviewed), and the player's notes.
    - Buttons: "Watch" (uploads: opens an inline `<video controls preload="metadata">` in a details/summary; links: `<a target=_blank>` "Open link") and "Download" (uploads: `${videoUrl}?download=1`).
    - When reviewed, a "Coach response" block: a YouTube `<iframe src="https://www.youtube-nocookie.com/embed/{id}">` (16:9) or a `<video controls>` for uploads, plus `response_notes`.
  - **Remaining placeholders:** one card per unused review ("Film review {n}" / Available).
  - **Footer:** the "What should I film?" focus card.
- [ ] **Step 5:** Build, then commit: `Film analysis: player upload (multipart blob), links, page`.

---

### Task 10: Settings program card

**Files:** Modify `app/player/[playerId]/settings/page.tsx`

- [ ] **Step 1:** Above the existing content, add a `.card` "Program details" with these rows:
  - Program (`config.name` / "Private training package" / "None")
  - Coach
  - Sessions `{completed} of {total} used`
  - Film reviews `{used} of {allowance}` (hidden when 0)
  - DST Online with an "Open DST Online" `.btn` external link
- [ ] **Step 2:** Build, then commit: `Settings: program details`.

---

### Task 11: Admin APIs

**Files:**
- Create: `app/api/admin/players/[playerId]/custom-tests/route.ts` (POST)
- Create: `.../custom-tests/[testId]/route.ts` (PATCH, DELETE = archive)
- Create: `.../custom-tests/[testId]/results/route.ts` (POST)
- Create: `.../custom-tests/[testId]/results/[resultId]/route.ts` (PATCH, DELETE)
- Create: `.../focus/route.ts` (PUT), `.../film/[filmId]/route.ts` (PATCH), `.../film/upload/route.ts` (POST)
- Create: `lib/program/validate.ts` + `lib/program/validate.test.ts`
- Modify: `lib/coachingReports.ts` (add `final`), `app/api/admin/players/[playerId]/coaching-reports/route.ts` and `[reportId]/route.ts` (accept `final`)

**Interfaces (Produces, `validate.ts`, pure):**
```ts
export type TestInput = { title: string; description: string | null; measure: string; unit: string; attempts: number; scoring: Scoring; direction: Direction; target: number | null };
export function parseTestInput(body: unknown): { ok: true; value: TestInput } | { ok: false; error: string };
export function parseResultInput(body: unknown, attempts: number): { ok: true; value: { date: string; values: number[]; notes: string | null } } | { ok: false; error: string };
export function parseFilmResponse(body: unknown, crmPlayerId: number): { ok: true; value: { kind: "upload" | "youtube"; url: string; notes: string | null } } | { ok: false; error: string };
```

- [ ] **Step 1: Failing tests** `lib/program/validate.test.ts`:
```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTestInput, parseResultInput, parseFilmResponse } from "./validate";

const good = { title: "Weak-foot passing", description: "", measure: "Passes through gates", unit: "%", attempts: 3, scoring: "best", direction: "higher", target: "80" };

test("parseTestInput accepts a full test and trims", () => {
  const r = parseTestInput({ ...good, title: "  Weak-foot passing " });
  assert.ok(r.ok);
  assert.deepEqual(r.value, { title: "Weak-foot passing", description: null, measure: "Passes through gates", unit: "%", attempts: 3, scoring: "best", direction: "higher", target: 80 });
});

test("parseTestInput rejects bad fields", () => {
  for (const bad of [{ title: "" }, { measure: "" }, { unit: "" }, { attempts: 0 }, { attempts: 21 }, { attempts: 2.5 }, { scoring: "max" }, { direction: "up" }, { target: "abc" }]) {
    assert.equal(parseTestInput({ ...good, ...bad }).ok, false, JSON.stringify(bad));
  }
  const noTarget = parseTestInput({ ...good, target: "" });
  assert.ok(noTarget.ok && noTarget.value.target === null);
});

test("parseResultInput needs exactly `attempts` numbers and a date", () => {
  const r = parseResultInput({ date: "2026-12-15", values: ["4", 6, "5.5"], notes: " " }, 3);
  assert.ok(r.ok);
  assert.deepEqual(r.value, { date: "2026-12-15", values: [4, 6, 5.5], notes: null });
  assert.equal(parseResultInput({ date: "2026-12-15", values: [1, 2] }, 3).ok, false);
  assert.equal(parseResultInput({ date: "12/15/2026", values: [1, 2, 3] }, 3).ok, false);
  assert.equal(parseResultInput({ date: "2026-12-15", values: [1, "x", 3] }, 3).ok, false);
});

test("parseFilmResponse allows our blob uploads or YouTube only", () => {
  const up = parseFilmResponse({ kind: "upload", url: "https://abc.public.blob.vercel-storage.com/film-responses/7/a-xyz.mp4", notes: "Nice" }, 7);
  assert.ok(up.ok);
  const yt = parseFilmResponse({ kind: "youtube", url: "https://youtu.be/dQw4w9WgXcQ" }, 7);
  assert.ok(yt.ok && yt.value.notes === null);
  assert.equal(parseFilmResponse({ kind: "youtube", url: "https://vimeo.com/1" }, 7).ok, false);
  assert.equal(parseFilmResponse({ kind: "upload", url: "https://evil.com/film-responses/7/a.mp4" }, 7).ok, false);
  assert.equal(parseFilmResponse({ kind: "upload", url: "https://abc.public.blob.vercel-storage.com/film-responses/8/a.mp4" }, 7).ok, false);
});
```
- [ ] **Step 2:** Run `npm test`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `validate.ts`:
```ts
import { parseYouTubeId, type Direction, type Scoring } from "./rules";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const numOrNull = (v: unknown): number | null | undefined => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined; // undefined = invalid
};
const rec = (b: unknown): Record<string, unknown> => (b && typeof b === "object" ? (b as Record<string, unknown>) : {});

export type TestInput = { title: string; description: string | null; measure: string; unit: string; attempts: number; scoring: Scoring; direction: Direction; target: number | null };

export function parseTestInput(body: unknown): { ok: true; value: TestInput } | { ok: false; error: string } {
  const b = rec(body);
  const title = str(b.title, 80), measure = str(b.measure, 160), unit = str(b.unit, 16);
  const description = str(b.description, 1000) || null;
  const attempts = Number(b.attempts);
  const target = numOrNull(b.target);
  if (!title) return { ok: false, error: "Title is required" };
  if (!measure) return { ok: false, error: "Say what is being measured" };
  if (!unit) return { ok: false, error: "Unit is required" };
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 20) return { ok: false, error: "Attempts must be 1 to 20" };
  if (b.scoring !== "best" && b.scoring !== "average" && b.scoring !== "total") return { ok: false, error: "Scoring must be best, average or total" };
  if (b.direction !== "higher" && b.direction !== "lower") return { ok: false, error: "Pick whether higher or lower is better" };
  if (target === undefined) return { ok: false, error: "Target must be a number" };
  return { ok: true, value: { title, description, measure, unit, attempts, scoring: b.scoring, direction: b.direction, target } };
}

export function parseResultInput(body: unknown, attempts: number) {
  const b = rec(body);
  const date = str(b.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false as const, error: "Date must be YYYY-MM-DD" };
  const raw = Array.isArray(b.values) ? b.values : [];
  if (raw.length !== attempts) return { ok: false as const, error: `Enter all ${attempts} attempts` };
  const values = raw.map((v) => numOrNull(v));
  if (values.some((v) => v === null || v === undefined)) return { ok: false as const, error: "Every attempt needs a number" };
  return { ok: true as const, value: { date, values: values as number[], notes: str(b.notes, 1000) || null } };
}

export function parseFilmResponse(body: unknown, crmPlayerId: number) {
  const b = rec(body);
  const url = str(b.url, 2000);
  const notes = str(b.notes, 4000) || null;
  if (b.kind === "youtube") {
    return parseYouTubeId(url) ? { ok: true as const, value: { kind: "youtube" as const, url, notes } } : { ok: false as const, error: "Use a YouTube link" };
  }
  if (b.kind === "upload") {
    let u: URL;
    try { u = new URL(url); } catch { return { ok: false as const, error: "Bad upload URL" }; }
    const okHost = u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com");
    if (!okHost || !u.pathname.startsWith(`/film-responses/${crmPlayerId}/`)) return { ok: false as const, error: "Bad upload URL" };
    return { ok: true as const, value: { kind: "upload" as const, url, notes } };
  }
  return { ok: false as const, error: "Response must be an upload or a YouTube link" };
}
```
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Routes.** Each starts with `const err = await assertAdmin(req); if (err) return err;`, then `parseCrmPlayerId` + `loadPlayer` (404 if missing).
  - **POST custom-tests:**
    - Count non-archived; return 409 "This player already has 3 tests. Retire one first." when ≥ 3.
    - Insert with `sort_order = count`. Return 201 `{ id }`.
  - **PATCH custom-test:** `parseTestInput`, `UPDATE ... WHERE id = $testId AND crm_player_id = $player AND archived_at IS NULL`.
    - Changing `attempts` when results exist returns 409 "Attempts can't change once results are recorded".
    - 404 when 0 rows.
  - **DELETE custom-test:** `UPDATE ... SET archived_at = now()` (history kept).
  - **POST results:**
    - Load the test (owned, not archived).
    - `parseResultInput(body, test.attempts)`, then `score = scoreAttempts(values, test.scoring, test.direction)`.
    - Insert `attempt_values = ${values}::numeric[]`.
    - Then `await closeDataReminders(crmPlayerId)` (see Step 6).
  - **PATCH result:** the same validation, then update. **DELETE result:** delete.
    - Both scoped with `JOIN player_custom_tests t ON t.id = r.test_id AND t.crm_player_id = $player`.
  - **PUT focus:**
    - Body `{ focus }`, trimmed, at most 300 characters.
    - Empty deletes the row. Otherwise `INSERT ... ON CONFLICT (crm_player_id) DO UPDATE SET focus = excluded.focus, updated_at = now()`.
  - **PATCH film/[filmId]:** `parseFilmResponse`, then `UPDATE player_film_submissions SET response_kind, response_url, response_notes, status = 'reviewed', reviewed_at = COALESCE(reviewed_at, now()), updated_at = now() WHERE id AND crm_player_id`.
  - **POST film/upload:** same as Task 9 Step 1, but with `assertAdmin` in `onBeforeGenerateToken` (pass `req`), the path prefix `film-responses/{crmPlayerId}/`, and no quota check.
- [ ] **Step 6: Data reminders.**
  - In `lib/coachReminders.ts`, change `closeSatisfiedData` to also count custom results:
    ```sql
    ... AND (EXISTS (SELECT 1 FROM player_tests t WHERE t.crm_player_id = cr.crm_player_id AND t.test_date >= cr.anchor_date)
         OR EXISTS (SELECT 1 FROM player_custom_test_results r JOIN player_custom_tests ct ON ct.id = r.test_id
                    WHERE ct.crm_player_id = cr.crm_player_id AND r.result_date >= cr.anchor_date))
    ```
  - Give it an optional `onlyPlayer` parameter like `closeSatisfied`.
  - Export `closeDataReminders(crmPlayerId)`, which calls it.
- [ ] **Step 7: Reports `final`.**
  - In `lib/coachingReports.ts`:
    - `ReportType = "blurb" | "baseline" | "progress" | "final"`.
    - `REPORT_LABEL` = `{ blurb: "Session Note", baseline: "Initial Review", progress: "Midterm Review", final: "Final Review" }`.
    - `normalizeReportContentForSave` already treats non-blurb/baseline as progress-shaped, so it covers `final`.
  - In both coaching-report routes, accept `"final"` in the type checks.
  - In `closeSatisfied`, the CASE stays as is (`final` closes nothing).
- [ ] **Step 8:** `npx tsc --noEmit && npm test`, then commit: `Admin APIs: custom tests, results, focus, film responses; final report type`.

---

### Task 12: Admin player page rebuild

**Files:**
- Rewrite: `app/admin/player/[playerId]/page.tsx`
- Create: `app/admin/player/[playerId]/ui/AdminPlayerShell.tsx` (client, tab state in `?tab=`), `OverviewTab.tsx`, `TestsTab.tsx`, `ReportsTab.tsx`, `FilmTab.tsx`, `ProfileTab.tsx`, `adminFetch.ts`
- Modify: `app/admin/coach/add-report/ui/AddReportForm.tsx` (optional `existing` prop for edit mode, `final` in the type picker, optional `onDone` callback)
- Delete: `app/admin/player/[playerId]/ui/AdminPlayerClient.tsx`, `app/admin/coach/add-tests/**`, `app/api/admin/players/[playerId]/tests/**`, `app/api/admin/players/[playerId]/profiles/**`, `lib/testDefinitions.ts`, `lib/computePlayerProfile.ts`
- Modify: `app/admin/reminders/ui/RemindersClient.tsx` (`data_collection` → `/admin/player/${id}?tab=tests`; remove the add-tests special case in `withReturn`)

- [ ] **Step 1: `adminFetch.ts`.**
```ts
export async function adminFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) }, cache: "no-store" });
  if (!res.ok) throw new Error((await res.text()) || `Request failed (${res.status})`);
  return (res.status === 204 ? null : await res.json().catch(() => null)) as T;
}
```
  The staff session cookie authorises it (`assertAdmin` accepts staff viewers), so no security-code prompt is needed.
- [ ] **Step 2: `page.tsx`.**
  - `requireStaffPage`, `loadPlayer`, `loadProgram(player)`.
  - Render inside `<div className="dst min-h-screen bg-[var(--bg)]">` with an admin header bar: back link "← Players" to `/admin/players`, the player name, pills (team / position / age), "View as player" to `/player/{id}`, and "Open in CRM" (`CRM_BASE_URL/contacts/{parentId}`).
  - Then `<AdminPlayerShell player snapshot crmContactUrl />`. Pass only serialisable data (plain objects).
- [ ] **Step 3: `AdminPlayerShell`.**
  - Tab strip of `.filter-button`s: Overview, Tests (`{tests.length}/3`), Reports, Film (pending count badge), Profile.
  - The active tab lives in the `tab` search param via `useRouter().replace` / `useSearchParams`, so `?tab=tests` deep links work.
- [ ] **Step 4: `OverviewTab`.**
  - Program card: name, coach, `Ring`, usage numbers, and film `{used}/{allowance}`. With no program: "No active 6- or 12-week program on this family's account."
  - Focus editor: textarea + Save. PUT `/focus`, then `router.refresh()`.
  - "Coming up" and "Recent" event lists using `EventRow`.
- [ ] **Step 5: `TestsTab`.**
  - **Header:** `{n} of 3 tests`. The "New test" button is disabled at 3, with the tooltip "Retire a test to add another".
  - **New/Edit test form** (inline card):
    - Title.
    - What's measured.
    - Unit, as a select of common units (`%`, `s`, `reps`, `yds`, `m`, `mph`, `pts`) plus "Other…" free text.
    - Attempts per test day (number, 1–20).
    - Scoring (segmented: Best / Average / Total), with helper text "Best = the single best attempt".
    - Direction (segmented: Higher is better / Lower is better).
    - Target (optional).
    - Description / how to run it (textarea).
    - Saving POSTs or PATCHes and shows API errors inline.
  - **Per test card:**
    - Title, measure, spec line, latest score and change label.
    - Menu buttons Edit and Retire (`confirm("Retire this test? Its results stay in history.")` → DELETE).
    - "Record result" opens an inline form: date (default today), `attempts` number inputs labelled "Attempt 1…n", a live score preview using `scoreAttempts` (try/catch → "—"), notes, Save (POST).
    - Results table (date, attempts joined by ", ", score, notes, Edit / Delete). Edit reuses the same inline form (PATCH).
- [ ] **Step 6: `ReportsTab`.**
  - Four buttons: "Write Initial review", "Write Midterm review", "Write Final review", "Add session note". Each opens `AddReportForm` inline with `initialType`, `reminderId={null}`, `coach={null}` and `onDone={() => { setOpen(null); router.refresh(); }}`.
  - List of reports newest first: type Pill, title, date, Edit (opens `AddReportForm` with `existing`) and Delete (confirm → DELETE `/coaching-reports/{id}`).
  - **`AddReportForm` changes:**
    - With `existing`, initial state comes from it. Save PATCHes `/api/admin/players/{id}/coaching-reports/{existing.id}` instead of POST.
    - List fields convert from arrays to newline text for the textareas.
    - When `onDone` is given, call it after save instead of the reminder/back navigation.
    - Add `final` to the type picker (rendered with the progress fields).
- [ ] **Step 7: `FilmTab`.**
  - Submissions newest first. Each shows title, date, source, size (`(bytes/1024**3).toFixed(2) GB` or MB), duration and the player's notes.
  - Viewer: `<video controls preload="metadata">` for uploads, or an "Open link" button. Plus a Download button for uploads.
  - Respond panel:
    - Segmented control: "Upload video" or "YouTube link".
    - Upload uses `upload(\`film-responses/${id}/${safeName}\`, file, { access: "public", handleUploadUrl: \`/api/admin/players/${id}/film/upload\`, multipart: true, onUploadProgress })`.
    - YouTube is a URL input validated client-side with `parseYouTubeId`.
    - Notes textarea.
    - Save PATCHes `/film/{filmId}`. Reviewed items show the response and an "Edit response" button.
- [ ] **Step 8: `ProfileTab`.**
  - Fields: position, secondary position, dominant foot, shirt size, location, photo URL (with the existing `/api/blob/upload` photo upload), in privates.
  - Load the current values from `player` and save with `PATCH /api/admin/players/{id}` using the same body keys the old client sent: `position, secondary_position, dominant_foot, shirt_size, location, photo_url, in_privates`.
  - Name, team, birthday, gender and notes are read-only, with the note "Edited in the CRM" and the CRM link.
  - Before writing this tab, read the current `app/api/admin/players/[playerId]/route.ts` PATCH to confirm the accepted keys.
- [ ] **Step 9:** Delete the files listed above. Run `grep -rn "testDefinitions\|computePlayerProfile\|AdminPlayerClient\|add-tests\|/profiles" app lib`. Expected: no hits (except `player_profiles` SQL in `lib/chat-context.ts`, which stays).
- [ ] **Step 10:** `npx tsc --noEmit && npm test && npm run build`, then commit: `Admin player page rebuilt: overview, tests, reports, film, profile`.

---

### Task 13: Verify

- [ ] **Step 1:** `preview_start` "Next.js Dev". Hit every player and admin route unauthenticated: expect redirects, not 500s. `preview_logs` level error: expect none.
- [ ] **Step 2:** Ask David to sign in in the preview pane, as staff (so both views work). Then walk through:
  - Dashboard, Calendar (month navigation, filters, dialog), Training, Progress, Reviews, Film and Settings for a player on an active 12-week package.
  - The same for a player with no package.
  - Each admin tab.
  - Screenshot each.
- [ ] **Step 3: Writes, with permission.** Ask David before any write test on prod. If he agrees, pick a test player from the seeded rank test players (memory `rank-test-players`):
  - Snapshot their rows first.
  - Create a test, record a result, write a session note, submit a short film link, respond with a YouTube link.
  - Confirm the calendar shows each.
  - Then delete exactly the rows created (by id).
- [ ] **Step 4:** Resize to mobile (375) and check the sidebar scroll and the calendar. Check dark mode via Settings.
- [ ] **Step 5:** Report the results, then ask about push/deploy for both repos.
