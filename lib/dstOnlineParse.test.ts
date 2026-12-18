import test from "node:test";
import assert from "node:assert/strict";
import { arizonaDate, connectUrlFrom, hasProgramCourse, onlineLessonDates, parseDstState, priceLabel, resolveDst } from "./dstOnlineParse";

const valid = () => ({
  link: { email: "pa***@gmail.com", linkedAt: "2026-12-01T10:00:00Z" },
  code: null,
  course: { title: "The Complete Player Program", url: "https://online.davidssoccertraining.com/courses/complete-player-program", totalLessons: 12 },
  lessons: [{ number: 1, title: "Intro", completedAt: "2026-12-18T01:15:00Z" }],
  nextLesson: { number: 2, title: "Touch" },
  certificate: { serial: "DST-0001", issuedAt: "2026-12-20T00:00:00Z", url: "https://online.davidssoccertraining.com/verify/DST-0001" },
});

test("parseDstState accepts a full valid payload", () => {
  assert.deepEqual(parseDstState(valid()), { ...valid(), outline: [], courses: [] });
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

test("onlineLessonDates maps completed lessons to Arizona dates", () => {
  const st = parseDstState(valid())!;
  assert.deepEqual(onlineLessonDates({ status: "ok", state: st }), [{ number: 1, title: "Intro", date: "2026-12-17" }]);
  assert.deepEqual(onlineLessonDates({ status: "unreachable" }), []);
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

const validJson = valid;

test("courses are parsed leniently", () => {
  const good = {
    slug: "complete-player-program", title: "The Complete Player Program", summary: "s", category: "technical",
    lessonCount: 12, isFree: false, priceCents: 0, url: "https://online.example.com/app/courses/complete-player-program",
    status: "active", lessonsDone: 3, lastActivity: "2026-12-10T18:00:00Z",
  };
  const s = parseDstState({
    ...validJson(),
    courses: [
      good,
      { ...good, slug: "b", url: "javascript:alert(1)" },
      { ...good, slug: "c", status: "weird" },
      { ...good, slug: "d", lessonsDone: null, lastActivity: null, status: "available", isFree: true },
      "junk",
    ],
  });
  assert.ok(s);
  assert.deepEqual(s.courses.map((c) => c.slug), ["complete-player-program", "d"]);
  assert.equal(s.courses[1].lessonsDone, null);
  assert.equal(hasProgramCourse(s), true);
  assert.equal(priceLabel(s.courses[1]), "Free");
});

test("missing courses parse as []", () => {
  const s = parseDstState(validJson());
  assert.ok(s);
  assert.deepEqual(s.courses, []);
  assert.equal(hasProgramCourse(s), false);
});

test("priceLabel", () => {
  const base = { slug: "x", title: "X", summary: "", category: "technical", lessonCount: 4, url: "https://a.test", status: "available" as const, lessonsDone: null, lastActivity: null };
  assert.equal(priceLabel({ ...base, isFree: true, priceCents: 0 }), "Free");
  assert.equal(priceLabel({ ...base, isFree: false, priceCents: 2000 }), "$20");
  assert.equal(priceLabel({ ...base, isFree: false, priceCents: 1999 }), "$19.99");
  assert.equal(priceLabel({ ...base, isFree: false, priceCents: 0 }), "Included with a program");
});

test("resolveDst", () => {
  assert.deepEqual(resolveDst(null), { status: "unreachable" });
  const s = parseDstState(validJson());
  assert.ok(s);
  assert.deepEqual(resolveDst(s), { status: "ok", state: s });
});

test("connectUrlFrom keeps only the token and uses our own DST address", () => {
  const tok = "Gtv-Q4Fr9NKdfUS27_LAXqh3bDTOqoAuJ60lT0xhV4o";
  const ours = "https://online.davidssoccertraining.com";
  assert.equal(connectUrlFrom(`https://dst-online.vercel.app/connect/${tok}`, ours), `${ours}/connect/${tok}`);
  assert.equal(connectUrlFrom(`${ours}/connect/${tok}`, `${ours}/`), `${ours}/connect/${tok}`);
  for (const bad of [null, 42, "not a url", `https://evil.test/login?next=/connect/${tok}`, `${ours}/connect/short`, `${ours}/connect/${tok}/x`]) {
    assert.equal(connectUrlFrom(bad, ours), null);
  }
  assert.equal(connectUrlFrom(`${ours}/connect/${tok}`, undefined), null);
});
