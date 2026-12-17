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
