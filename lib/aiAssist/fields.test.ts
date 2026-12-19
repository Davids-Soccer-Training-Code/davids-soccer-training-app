import { test } from "node:test";
import assert from "node:assert/strict";
import { changedPaths, flattenFields } from "./fields";

test("flattenFields makes dotted paths and joins arrays", () => {
  assert.deepEqual(flattenFields({ title: "A", target: null, values: [7, 8], first_touch: { rating: 4, notes: "x" } }), {
    title: "A", target: "", values: "7\n8", "first_touch.rating": "4", "first_touch.notes": "x",
  });
});

test("changedPaths lists only what differs", () => {
  const before = { title: "", attempts: 3, first_touch: { rating: null, notes: "" }, early_strengths: [] };
  const after = { title: "Sprint", attempts: 3, first_touch: { rating: 4, notes: "" }, early_strengths: ["Pace"] };
  assert.deepEqual(changedPaths(before, after), ["early_strengths", "first_touch.rating", "title"]);
});

test("changedPaths treats null, undefined and empty string as equal", () => {
  assert.deepEqual(changedPaths({ target: null }, { target: "" }), []);
  assert.deepEqual(changedPaths({}, { target: null }), []);
});
