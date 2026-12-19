import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_ASSIST_MODEL, askWithRetry, buildResponseBody, type ModelCall } from "./request";
import { checkAnswer } from "./validate";

const usage = { input: 10, output: 5, reasoning: 2 };
const good = JSON.stringify({ reply: "Done", fields: { date: "2026-12-17", values: [1, 2, 3], notes: "" } });
const bad = JSON.stringify({ reply: "Done", fields: { date: "2026-12-17", values: [1, 2], notes: "" } });
const check = (raw: unknown) => checkAnswer({ form: "score" }, raw, { attempts: 3 });

test("buildResponseBody uses the model, high reasoning, strict schema, no storage", () => {
  const body = buildResponseBody({ target: { form: "score" }, context: "CTX", messages: [{ role: "coach", text: "7 8 9" }, { role: "ai", text: "ok" }, { role: "coach", text: "make it 9 9 9" }], current: { notes: "" }, retryNote: null });
  assert.equal(body.model, AI_ASSIST_MODEL);
  assert.equal(AI_ASSIST_MODEL, "gpt-6.2-sol");
  assert.deepEqual(body.reasoning, { effort: "high" });
  assert.equal(body.store, false);
  assert.equal(body.text.format.type, "json_schema");
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.name, "ai_assist_score");
  assert.deepEqual(body.input.map((m) => m.role), ["user", "user", "assistant", "user"]);
  assert.match(body.input[0].content, /CTX/);
  assert.match(body.input[0].content, /CURRENT FORM/);
  const retry = buildResponseBody({ target: { form: "score" }, context: "CTX", messages: [{ role: "coach", text: "x" }], current: {}, retryNote: "fix it" });
  assert.equal(retry.input[retry.input.length - 1].content, "fix it");
});

test("askWithRetry returns the first good answer", async () => {
  const call: ModelCall = async () => ({ text: good, usage });
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "ok");
  assert.deepEqual(r.answer?.fields.values, [1, 2, 3]);
  assert.deepEqual(r.usage, usage);
});

test("askWithRetry retries once with the error, then succeeds", async () => {
  const notes: (string | null)[] = [];
  const call: ModelCall = async (note) => { notes.push(note); return { text: notes.length === 1 ? bad : good, usage }; };
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "retried_ok");
  assert.equal(notes[0], null);
  assert.match(String(notes[1]), /Enter all 3 attempts/);
  assert.deepEqual(r.usage, { input: 20, output: 10, reasoning: 4 });
});

test("askWithRetry gives up after the second bad answer, including bad JSON", async () => {
  const call: ModelCall = async () => ({ text: "not json", usage });
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "invalid");
  assert.equal(r.answer, null);
  assert.ok(r.error);
});

test("askWithRetry keeps the first call's usage when the retry throws", async () => {
  let n = 0;
  const call: ModelCall = async () => {
    n += 1;
    if (n === 1) return { text: bad, usage };
    throw new Error("socket hang up");
  };
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "error");
  assert.equal(r.answer, null);
  assert.deepEqual(r.usage, usage);
  assert.equal(r.error, "socket hang up");
});

test("askWithRetry reports a retry timeout via isTimeout", async () => {
  class Late extends Error {}
  let n = 0;
  const call: ModelCall = async () => {
    n += 1;
    if (n === 1) return { text: "not json", usage };
    throw new Late("no time left to retry");
  };
  const r = await askWithRetry(call, check, { isTimeout: (e) => e instanceof Late });
  assert.equal(r.outcome, "timeout");
  assert.deepEqual(r.usage, usage);
  assert.equal(r.error, "no time left to retry");
});

test("askWithRetry lets a first-call throw propagate", async () => {
  const call: ModelCall = async () => { throw new Error("boom"); };
  await assert.rejects(askWithRetry(call, check), /boom/);
});
