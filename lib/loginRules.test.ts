import { test } from "node:test";
import assert from "node:assert/strict";

import {
  decideLogin,
  isSessionStale,
  isSetupAllowedPath,
  isTempPasswordExpired,
  loginErrorMessage,
  newPasswordProblem,
  normalizeEmail,
  parseIdentifier,
  phoneKey,
  welcomeStep,
  type LoginCandidate,
} from "./loginRules";

const NOW = new Date("2026-12-20T12:00:00Z");
const FUTURE = new Date("2026-12-27T12:00:00Z");
const PAST = new Date("2026-12-19T12:00:00Z");

function candidate(over: Partial<LoginCandidate> = {}): LoginCandidate {
  return {
    kind: "parent",
    loginId: 1,
    ownerId: 105,
    passwordHash: "hash",
    mustFinishSetup: false,
    tempPasswordExpiresAt: null,
    invitedAt: new Date("2026-12-01T12:00:00Z"),
    ...over,
  };
}

test("normalizeEmail trims and lowercases, empty is null", () => {
  assert.equal(normalizeEmail("  Foo@Bar.COM "), "foo@bar.com");
  assert.equal(normalizeEmail(""), null);
  assert.equal(normalizeEmail("   "), null);
  assert.equal(normalizeEmail(null), null);
});

test("phoneKey keeps the last 10 digits, needs at least 10", () => {
  assert.equal(phoneKey("+1 (720) 612-2980"), "7206122980");
  assert.equal(phoneKey("720.612.2980"), "7206122980");
  assert.equal(phoneKey("612-2980"), null);
  assert.equal(phoneKey(null), null);
});

test("parseIdentifier picks email when there is an @, else phone", () => {
  assert.deepEqual(parseIdentifier(" Mom@Example.com "), { type: "email", email: "mom@example.com" });
  assert.deepEqual(parseIdentifier("17206122980"), { type: "phone", phone: "7206122980" });
  assert.equal(parseIdentifier("12345"), null);
  assert.equal(parseIdentifier("   "), null);
});

test("decideLogin: no password match is bad credentials", () => {
  assert.deepEqual(decideLogin([], [], NOW), { ok: false, error: "CredentialsSignin" });
  assert.deepEqual(decideLogin([candidate()], [false], NOW), { ok: false, error: "CredentialsSignin" });
});

test("decideLogin: one match on one candidate logs in", () => {
  const c = candidate();
  assert.deepEqual(decideLogin([c], [true], NOW), { ok: true, candidate: c });
});

test("decideLogin: two candidates refuse even when the password matches one", () => {
  const staff = candidate({ kind: "staff", loginId: 2, ownerId: 4 });
  assert.deepEqual(decideLogin([candidate(), staff], [true, false], NOW), {
    ok: false,
    error: "Ambiguous",
  });
});

test("decideLogin: an expired temp password is refused", () => {
  const c = candidate({ mustFinishSetup: true, tempPasswordExpiresAt: PAST });
  assert.deepEqual(decideLogin([c], [true], NOW), { ok: false, error: "Expired" });
});

test("isTempPasswordExpired only while setup is unfinished", () => {
  assert.equal(isTempPasswordExpired({ mustFinishSetup: true, tempPasswordExpiresAt: PAST }, NOW), true);
  assert.equal(isTempPasswordExpired({ mustFinishSetup: true, tempPasswordExpiresAt: FUTURE }, NOW), false);
  assert.equal(isTempPasswordExpired({ mustFinishSetup: false, tempPasswordExpiresAt: PAST }, NOW), false);
  assert.equal(isTempPasswordExpired({ mustFinishSetup: true, tempPasswordExpiresAt: null }, NOW), false);
});

test("newPasswordProblem checks length then match", () => {
  assert.equal(newPasswordProblem("short", "short"), "Password must be at least 8 characters.");
  assert.equal(newPasswordProblem("longenough", "different1"), "Passwords do not match.");
  assert.equal(newPasswordProblem("longenough", "longenough"), null);
});

test("welcomeStep follows the temp password and the setup flag", () => {
  assert.equal(welcomeStep({ mustFinishSetup: true, tempPasswordExpiresAt: FUTURE }), "password");
  assert.equal(welcomeStep({ mustFinishSetup: true, tempPasswordExpiresAt: null }), "players");
  assert.equal(welcomeStep({ mustFinishSetup: false, tempPasswordExpiresAt: null }), "done");
  assert.equal(welcomeStep({ mustFinishSetup: false, tempPasswordExpiresAt: FUTURE }), "done");
});

test("isSetupAllowedPath lets a half-set-up login reach only welcome, auth and upload", () => {
  for (const p of ["/welcome", "/welcome/anything", "/api/welcome/password", "/api/auth/session", "/api/auth/signout", "/api/blob/upload"]) {
    assert.equal(isSetupAllowedPath(p), true, p);
  }
  for (const p of ["/welcomes", "/players", "/admin", "/api/parents/me", "/api/admin/coaches", "/"]) {
    assert.equal(isSetupAllowedPath(p), false, p);
  }
});

test("loginErrorMessage maps codes, unknown codes read as bad credentials", () => {
  assert.equal(loginErrorMessage(null), null);
  assert.equal(loginErrorMessage("Expired"), "This temporary password has expired. Ask Coach David to resend it.");
  assert.equal(loginErrorMessage("Ambiguous"), "More than one account uses this email or phone. Contact Coach David.");
  assert.equal(loginErrorMessage("CredentialsSignin"), "Invalid email/phone or password.");
  assert.equal(loginErrorMessage("Whatever"), "Invalid email/phone or password.");
  assert.equal(loginErrorMessage("constructor"), "Invalid email/phone or password.");
  assert.equal(loginErrorMessage("__proto__"), "Invalid email/phone or password.");
});

test("decideLogin: two candidates with no password match stay CredentialsSignin, no ambiguity leak", () => {
  assert.deepEqual(
    decideLogin([candidate(), candidate({ kind: "staff", loginId: 2, ownerId: 4 })], [false, false], NOW),
    { ok: false, error: "CredentialsSignin" }
  );
});

test("isSessionStale: signed in after the invite is fresh", () => {
  const invitedAt = new Date("2026-12-10T12:00:00Z");
  assert.equal(isSessionStale(invitedAt, invitedAt.getTime() + 1), false);
  assert.equal(isSessionStale(invitedAt, invitedAt.getTime()), false);
});

test("isSessionStale: a newer invite ends an older session", () => {
  const invitedAt = new Date("2026-12-10T12:00:00Z");
  assert.equal(isSessionStale(invitedAt, invitedAt.getTime() - 1), true);
});

test("isSessionStale: a token with no authTime is stale", () => {
  assert.equal(isSessionStale(new Date("2026-12-10T12:00:00Z"), undefined), true);
});
