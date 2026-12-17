import test from "node:test";
import assert from "node:assert/strict";
import { arizonaDate, onlineLessonDates, parseDstState, resolveDst } from "./dstOnlineParse";

const valid = () => ({
  link: { email: "pa***@gmail.com", linkedAt: "2026-12-01T10:00:00Z" },
  code: null,
  course: { title: "The Complete Player Program", url: "https://online.davidssoccertraining.com/courses/complete-player-program", totalLessons: 12 },
  lessons: [{ number: 1, title: "Intro", completedAt: "2026-12-18T01:15:00Z" }],
  nextLesson: { number: 2, title: "Touch" },
  certificate: { serial: "DST-0001", issuedAt: "2026-12-20T00:00:00Z", url: "https://online.davidssoccertraining.com/verify/DST-0001" },
});

test("parseDstState accepts a full valid payload", () => {
  assert.deepEqual(parseDstState(valid()), { ...valid(), outline: [] });
});

test("parseDstState accepts unlinked player with open code", () => {
  const j = { ...valid(), link: null, code: "CPP-7KQ4-M9XA", lessons: [], nextLesson: null, certificate: null };
  const s = parseDstState(j);
  assert.equal(s?.link, null);
  assert.equal(s?.code, "CPP-7KQ4-M9XA");
});

test("parseDstState allows http://localhost urls", () => {
  const j = valid();
  j.course.url = "http://localhost:3001/courses/x";
  assert.ok(parseDstState(j));
});

test("parseDstState rejects malformed payloads", () => {
  const { course: _course, ...noCourse } = valid();
  void _course;
  assert.equal(parseDstState(noCourse), null);
  const badLesson = valid();
  badLesson.lessons = [{ number: 1.5, title: "x", completedAt: "2026-12-18T01:15:00Z" }];
  assert.equal(parseDstState(badLesson), null);
  const badCert = valid();
  badCert.certificate.url = "javascript:alert(1)";
  assert.equal(parseDstState(badCert), null);
  const httpCourse = valid();
  httpCourse.course.url = "http://evil.example.com/x";
  assert.equal(parseDstState(httpCourse), null);
  assert.equal(parseDstState("nope"), null);
  assert.equal(parseDstState(null), null);
  assert.equal(parseDstState([]), null);
});

test("arizonaDate converts UTC to Arizona calendar day", () => {
  assert.equal(arizonaDate("2026-12-18T01:15:00Z"), "2026-12-17");
  assert.equal(arizonaDate("2026-12-18T08:00:00Z"), "2026-12-18");
  assert.equal(arizonaDate("garbage"), null);
});

test("resolveDst decides the snapshot branch", () => {
  const st = parseDstState({ ...valid(), link: null, code: null })!;
  assert.deepEqual(resolveDst("12_week_2x", st, null), { status: "not_eligible" });
  assert.deepEqual(resolveDst(undefined, st, null), { status: "not_eligible" });
  assert.deepEqual(resolveDst("complete_player_program", null, null), { status: "unreachable" });
  assert.deepEqual(resolveDst("complete_player_program", st, null), { status: "ok", state: st });
  assert.deepEqual(resolveDst("complete_player_program", st, "CPP-7KQ4-M9XA"), { status: "ok", state: { ...st, code: "CPP-7KQ4-M9XA" } });
  const linked = parseDstState(valid())!;
  assert.deepEqual(resolveDst("complete_player_program", linked, "CPP-7KQ4-M9XA"), { status: "ok", state: linked });
});

test("onlineLessonDates maps completed lessons to Arizona dates", () => {
  const st = parseDstState(valid())!;
  assert.deepEqual(onlineLessonDates({ status: "ok", state: st }), [{ number: 1, title: "Intro", date: "2026-12-17" }]);
  assert.deepEqual(onlineLessonDates({ status: "unreachable" }), []);
  assert.deepEqual(onlineLessonDates({ status: "not_eligible" }), []);
});

test("parseDstState reads the lesson outline leniently", () => {
  assert.deepEqual(parseDstState(valid())?.outline, []); // older DST Online: no outline
  const s = parseDstState({
    ...valid(),
    outline: [
      { number: 2, title: "Ball Mastery", objective: "Touches.", module: 1, moduleTitle: "Foundation", url: "https://online.example.com/l/2" },
      { number: 1, title: "Know Yourself", objective: "Start.", module: 1, moduleTitle: "Foundation", url: "javascript:alert(1)" },
      { number: "3", title: "bad" },
    ],
  });
  assert.equal(s?.outline.length, 2);
  assert.deepEqual(s?.outline.map((l) => l.number), [1, 2]);
  assert.equal(s?.outline[0].url, null);
  assert.equal(s?.outline[1].url, "https://online.example.com/l/2");
});
