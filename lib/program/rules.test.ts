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

test("programFor maps package types to film allowance and review milestones", () => {
  const short = ["baseline", "final"];
  const full = ["baseline", "progress", "final"];
  assert.deepEqual(programFor("6_week_1x"), { name: "6-Week Program", filmReviews: 0, reviews: short });
  assert.deepEqual(programFor("6_week_2x"), { name: "6-Week Program", filmReviews: 0, reviews: short });
  assert.deepEqual(programFor("12_week_2x"), { name: "12-Week Program", filmReviews: 1, reviews: full });
  assert.deepEqual(programFor("complete_player_program"), {
    name: "The Complete Player Program", filmReviews: 2, reviews: full,
  });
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

test("regular sessions before a package don't count toward it", () => {
  // 5 pay-per-session privates (no package), then a 6-week package is bought.
  const pkg = { id: 10, packageType: "6_week_1x", totalSessions: 6, coachName: null };
  const loose = [1, 2, 3, 4, 5].map((i) =>
    s({ sessionId: i, packageId: null, localDate: `2026-11-0${i}` }),
  );
  const first = s({ sessionId: 6, packageId: 10, localDate: "2026-12-01", isPast: false });
  const all = [...loose, first];

  assert.equal(pickPackage([pkg], all)?.id, 10);
  // Usage is fed only the package's own sessions (SQL: package_id = pkg.id).
  const pkgFlags = all.filter((x) => x.packageId === pkg.id).map((x) => x.isPast);
  assert.deepEqual(packageUsage(6, pkgFlags), { total: 6, completed: 0, scheduled: 1, remaining: 5 });
  assert.deepEqual(numberSessions(10, all).map((x) => x.label), [
    "Private session", "Private session", "Private session", "Private session", "Private session", "Session 1",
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
    online: [],
  });
  assert.deepEqual(ev.map((e) => [e.date, e.kind, e.title, e.status]), [
    ["2026-11-30", "report", "Initial review", "Published"],
    ["2026-12-01", "session", "Session 1", "Completed"],
    ["2026-12-01", "test", "Test results", "Completed"],
    ["2026-12-02", "film", "Film submitted", "Submitted"],
    ["2026-12-04", "film", "Film review 1", "Reviewed"],
  ]);
});

test("buildCalendar emits completed DST Online lessons after film on the same day", () => {
  const ev = buildCalendar({
    sessions: [], testDays: [], reports: [],
    film: [{ id: "f1", title: "Game", submittedDate: "2026-12-18", reviewedDate: null, number: 1 }],
    online: [{ number: 3, title: "Weak foot", date: "2026-12-18" }],
  });
  assert.deepEqual(ev.map((e) => e.kind), ["film", "online"]);
  const o = ev[1];
  assert.equal(o.title, "DST Online · Lesson 3");
  assert.equal(o.fullTitle, "DST Online · Lesson 3: Weak foot");
  assert.equal(o.status, "Completed");
  assert.equal(o.date, "2026-12-18");
  assert.equal(o.time, null);
});
