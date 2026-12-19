import { test } from "node:test";
import assert from "node:assert/strict";
import { answerSchema, schemaName } from "./schemas";
import { checkAnswer, parseAssistRequest } from "./validate";

const testFields = {
  title: "Weak-foot passing", measure: "Passes through the gate out of 10", unit: "reps",
  attempts: 3, scoring: "best", direction: "higher", target: 8, description: "10 yards, left foot only",
};

test("checkAnswer accepts a good test and normalizes it", () => {
  const r = checkAnswer({ form: "test" }, { reply: "Done.", fields: testFields }, {});
  assert.ok(r.ok);
  assert.equal(r.reply, "Done.");
  assert.deepEqual(r.fields, testFields);
});

test("checkAnswer rejects a bad test", () => {
  for (const bad of [{ title: "" }, { attempts: 0 }, { attempts: 21 }, { scoring: "max" }, { direction: "up" }, { unit: "" }]) {
    const r = checkAnswer({ form: "test" }, { reply: "x", fields: { ...testFields, ...bad } }, {});
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
});

test("checkAnswer rejects a non-object answer or missing reply", () => {
  assert.equal(checkAnswer({ form: "test" }, null, {}).ok, false);
  assert.equal(checkAnswer({ form: "test" }, { fields: testFields }, {}).ok, false);
  assert.equal(checkAnswer({ form: "test" }, { reply: "x" }, {}).ok, false);
});

test("checkAnswer needs exactly `attempts` score entries, numbers or blanks", () => {
  const good = checkAnswer({ form: "score" }, { reply: "ok", fields: { date: "2026-12-15", values: [7, 8, 9], notes: "" } }, { attempts: 3 });
  assert.ok(good.ok);
  assert.deepEqual(good.fields, { date: "2026-12-15", values: [7, 8, 9], notes: "" });
  const blanks = checkAnswer({ form: "score" }, { reply: "What was the third?", fields: { date: "2026-12-15", values: [7, 8, null], notes: " windy " } }, { attempts: 3 });
  assert.ok(blanks.ok);
  assert.deepEqual(blanks.fields, { date: "2026-12-15", values: [7, 8, null], notes: "windy" });
  const allBlank = checkAnswer({ form: "score" }, { reply: "I can't make up scores.", fields: { date: "2026-12-15", values: [null, null, null], notes: "" } }, { attempts: 3 });
  assert.ok(allBlank.ok);
  assert.deepEqual(allBlank.fields.values, [null, null, null]);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, 8], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, null], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [5, 6, 7, 8], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, NaN, 9], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, "8", 9], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, "8", null], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "soon", values: [7, null, null], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, null, null], notes: "x".repeat(1001) } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "12/15/2026", values: [7, 8, 9], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, 8, 9], notes: "" } }, {}).ok, false);
});

const skill = (rating: number | null) => ({ rating, notes: "Good" });
const progressFields = {
  title: "Midterm Review", report_date: "2026-12-15",
  first_touch: skill(4), dribbling: skill(3), passing: skill(null), shot_technique: skill(5), vision: skill(2), soccer_habits: skill(1),
  overall_strengths: "a", continue_focus: "b", long_term_goals: "c",
};

test("checkAnswer accepts progress/final with ratings 1-5 or null", () => {
  for (const reportType of ["progress", "final"] as const) {
    const r = checkAnswer({ form: "report", reportType }, { reply: "ok", fields: progressFields }, {});
    assert.ok(r.ok, reportType);
  }
});

test("checkAnswer rejects ratings outside 1-5 or fractional", () => {
  for (const rating of [0, 6, 2.5]) {
    const r = checkAnswer({ form: "report", reportType: "progress" }, { reply: "", fields: { ...progressFields, dribbling: skill(rating) } }, {});
    assert.equal(r.ok, false, String(rating));
  }
});

test("checkAnswer checks report dates and lists", () => {
  const base = {
    title: "Initial Review", report_date: "2026-12-15", early_coaching_read: "Read",
    early_strengths: ["Pace", " "], early_focus_areas: ["Weak foot"], learning_notes: "Visual", starting_direction: ["Touch"],
  };
  const r = checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: base }, {});
  assert.ok(r.ok);
  assert.deepEqual(r.fields.early_strengths, ["Pace"]);
  assert.equal(checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: { ...base, report_date: "soon" } }, {}).ok, false);
  assert.equal(checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: { ...base, early_strengths: "Pace" } }, {}).ok, false);
});

test("checkAnswer accepts a session note, even an empty one", () => {
  const r = checkAnswer({ form: "report", reportType: "blurb" }, { reply: "What did you work on?", fields: { title: "", report_date: "2026-12-15", text: "" } }, {});
  assert.ok(r.ok);
});

test("every schema is strict: no extra keys, everything required", () => {
  const targets = [
    { form: "test" }, { form: "score" },
    { form: "report", reportType: "blurb" }, { form: "report", reportType: "baseline" },
    { form: "report", reportType: "progress" }, { form: "report", reportType: "final" },
  ] as const;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object") {
      assert.equal(n.additionalProperties, false);
      assert.deepEqual([...(n.required as string[])].sort(), Object.keys(n.properties as object).sort());
    }
    for (const v of Object.values(n)) walk(v);
  };
  const names = new Set<string>();
  for (const t of targets) {
    walk(answerSchema(t));
    assert.match(schemaName(t), /^[a-z_]+$/);
    names.add(schemaName(t));
  }
  assert.equal(names.size, 6);
});

test("parseAssistRequest validates the request body", () => {
  const ok = parseAssistRequest({ form: "score", testId: "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d", messages: [{ role: "coach", text: " 7, 8, 9 " }], current: {} });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.messages, [{ role: "coach", text: "7, 8, 9" }]);
  assert.equal(parseAssistRequest({ form: "report", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false, "report needs a type");
  assert.equal(parseAssistRequest({ form: "score", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false, "score needs a test");
  assert.equal(parseAssistRequest({ form: "test", messages: [], current: {} }).ok, false, "needs a message");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "ai", text: "x" }], current: {} }).ok, false, "last must be the coach");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "coach", text: "x".repeat(4001) }], current: {} }).ok, false, "too long");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "coach", text: "x" }], current: [] }).ok, false, "current must be an object");
  assert.equal(parseAssistRequest({ form: "nope", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false);
});

test("parseAssistRequest caps the form size", () => {
  const msg = [{ role: "coach", text: "x" }];
  assert.ok(parseAssistRequest({ form: "test", messages: msg, current: { notes: "a".repeat(19000) } }).ok);
  const big = parseAssistRequest({ form: "test", messages: msg, current: { notes: "a".repeat(20001) } });
  assert.equal(big.ok, false);
  assert.equal(!big.ok && big.error, "Form is too large");
});

test("parseAssistRequest takes an optional report id for reports only", () => {
  const msg = [{ role: "coach", text: "x" }];
  const id = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
  const ok = parseAssistRequest({ form: "report", reportType: "blurb", reportId: id, messages: msg, current: {} });
  assert.ok(ok.ok);
  assert.equal(ok.value.reportId, id);
  const none = parseAssistRequest({ form: "report", reportType: "blurb", messages: msg, current: {} });
  assert.ok(none.ok);
  assert.equal(none.value.reportId, null);
  assert.equal(parseAssistRequest({ form: "report", reportType: "blurb", reportId: "nope", messages: msg, current: {} }).ok, false);
  assert.equal(parseAssistRequest({ form: "test", reportId: id, messages: msg, current: {} }).ok, false);
});
