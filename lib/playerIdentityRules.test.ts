import test from "node:test";
import assert from "node:assert/strict";

import { canViewPlayer, effectiveBirthdate, parseCrmPlayerId } from "./playerIdentityRules";

test("parseCrmPlayerId accepts positive int4 strings only", () => {
  assert.equal(parseCrmPlayerId("50"), 50);
  assert.equal(parseCrmPlayerId("2147483647"), 2147483647);
  for (const bad of [
    "0", "-1", "2147483648", "1.5", " 5", "5 ", "05", "",
    "3f2c9a8e-1b2c-4d5e-8f90-123456789abc", "abc", null, undefined,
  ]) {
    assert.equal(parseCrmPlayerId(bad as string | null | undefined), null, String(bad));
  }
});

test("effectiveBirthdate prefers the CRM birthday", () => {
  assert.equal(effectiveBirthdate("2014-03-02", "2015-01-01"), "2014-03-02");
  assert.equal(effectiveBirthdate(null, "2015-01-01"), "2015-01-01");
  assert.equal(effectiveBirthdate(null, null), null);
});

test("canViewPlayer: staff see everyone", () => {
  assert.equal(canViewPlayer({ kind: "staff" }, { parentId: 9, parentAppEnabled: false }), true);
});

test("canViewPlayer: a parent sees only their own kids while app access is on", () => {
  const me = { kind: "parent" as const, crmParentId: 9 };
  assert.equal(canViewPlayer(me, { parentId: 9, parentAppEnabled: true }), true);
  assert.equal(canViewPlayer(me, { parentId: 9, parentAppEnabled: false }), false);
  assert.equal(canViewPlayer(me, { parentId: 10, parentAppEnabled: true }), false);
});
