# CRM-owned login, plan 2 of 3: app login

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The training app logs people in from `crm_staff` / `crm_parents` + `app_logins` instead of its own `parents` table, forces first-time users through `/welcome` (own password, then kid details), and stops creating accounts itself.

**Architecture:** Pure rules (identifier parsing, ambiguity and expiry decisions, password and kid-detail validation, which paths a half-set-up login may reach) live in `lib/loginRules.ts` and `lib/welcomeRules.ts` with `node:test` tests. `lib/loginStore.ts` holds the `app_logins` queries. NextAuth keeps its credentials provider id (`parent-credentials`) but authorizes against the CRM tables; the JWT carries `{ kind, ownerId, loginId, isAdmin, mustFinishSetup }` and re-checks the login against the database at most every 60 s, so turning access off in the CRM ends sessions. Route handlers re-check on every call through `getViewerFromRequest`. Middleware sends unfinished logins to `/welcome`; admin pages need a staff login.

**Tech Stack:** Next.js 16, next-auth 4.24 (JWT sessions, credentials provider, `useSession().update()`), `@neondatabase/serverless`, `bcryptjs` cost 10, `tsx --test` with `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-crm-owned-login-design.md` (section 1, Login). Plan 1 (done, live): `docs/superpowers/plans/2026-12-16-crm-login-1-archive-schema-crm-button.md`, including its "Carry-forward from the plan 1 final review" section.

## Global Constraints

- **Branch `crm-cutover`**, created from `main` in `/Users/davidfales/davids-private-training-app`. Plans 2 and 3 both land on it. **Never merge it into `main`, push `main`, or push the branch** until the cutover task in plan 3: the live site would log everyone out and break every parent page. Commit locally only.
- **No schema changes.** Plan 1 created every table and column this plan uses (`app_logins`, `crm_parents.app_enabled`, `parent_password_reset_codes.crm_parent_id`, `player_details.*`, `*_by_staff_id`).
- The local `DATABASE_URL` **is production**. The only writes this plan makes outside normal app code are in Task 6's fixture, which records every id and prior value and restores them. Never `DELETE ... WHERE` anything but a recorded id.
- **Identity matching** (must equal the CRM's `normalizeContact` in `davids-soccer-training-crm/lib/appAccessCore.ts`): email is `lower(trim(email))`; phone is the last 10 digits of the digits-only value, and only when there are at least 10 digits. SQL: `right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10)` guarded by `length(regexp_replace(coalesce(phone, ''), '\\D', '', 'g')) >= 10` (the doubled backslash is how this repo writes `\D` inside `sql` templates).
- **Who can log in:** a staff member with an `app_logins` row (`crm_staff_id`); a parent with `crm_parents.app_enabled = true` and an `app_logins` row (`crm_parent_id`). Every staff login is an admin. If an identifier matches more than one login (any mix of staff and parents), refuse; never pick one.
- **Temp password expiry:** refuse when `must_finish_setup AND temp_password_expires_at < now()`. Every write that sets a password sets `temp_password_expires_at = NULL` and `updated_at = now()`; every `app_logins` write sets `updated_at = now()` (there is no trigger).
- **Welcome steps:** `temp_password_expires_at IS NOT NULL` means "still on the temp password" (step 1). After that, a parent with CRM players fills kid details (step 2). Staff, and parents with no CRM players, finish after step 1.
- **Passwords:** minimum 8 characters everywhere in the app (`MIN_PASSWORD_LENGTH`), bcrypt cost 10.
- **Copy, verbatim:**
  - Expired: `This temporary password has expired. Ask Coach David to resend it.`
  - Ambiguous: `More than one account uses this email or phone. Contact Coach David.`
  - Bad credentials: `Invalid email/phone or password.`
  - Blocked during setup (API 403): `Finish setting up your account first.`
- `session.user.id` stays, set to `"parent:<crmParentId>"` or `"staff:<staffId>"`, only so pages that check `session?.user?.id` for "logged in" keep compiling. It is **not** a database id. Plan 3 removes every other use.
- Out of scope here (plan 3): every page or API that reads `players` / `parents` by the old ids, `lib/assertOwnsPlayer.ts`, `/api/admin/parents*`, `/admin/parent/*`, `/admin/aprent/*`, `app/admin/private-sessions`, `app/players/**`. They will error or show nothing on this branch until plan 3. That is expected; do not patch them here.
- Never `git add -A` / `git add .`; add the files you changed by name.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Branch, test runner, and pure login rules

**Files:**
- Modify: `package.json`, `package-lock.json` (add `tsx` dev dependency and a `test` script)
- Create: `lib/loginRules.ts`, `lib/loginRules.test.ts`
- Create: `lib/welcomeRules.ts`, `lib/welcomeRules.test.ts`

**Interfaces:**
- Produces (`lib/loginRules.ts`, no imports, safe for client, server and edge):
  - `MIN_PASSWORD_LENGTH = 8`
  - `type LoginKind = "parent" | "staff"`
  - `type LoginCandidate = { kind: LoginKind; loginId: number; ownerId: number; passwordHash: string; mustFinishSetup: boolean; tempPasswordExpiresAt: Date | null }`
  - `type LoginIdentifier = { type: "email"; email: string } | { type: "phone"; phone: string }`
  - `normalizeEmail(value: string | null | undefined): string | null`
  - `phoneKey(value: string | null | undefined): string | null`
  - `parseIdentifier(raw: string): LoginIdentifier | null`
  - `type LoginErrorCode = "CredentialsSignin" | "Ambiguous" | "Expired"`
  - `type LoginDecision = { ok: true; candidate: LoginCandidate } | { ok: false; error: LoginErrorCode }`
  - `decideLogin(candidates: LoginCandidate[], passwordMatches: boolean[], now: Date): LoginDecision`
  - `isTempPasswordExpired(c: { mustFinishSetup: boolean; tempPasswordExpiresAt: Date | null }, now: Date): boolean`
  - `newPasswordProblem(password: string, confirm: string): string | null`
  - `type WelcomeStep = "password" | "players" | "done"`
  - `welcomeStep(s: { mustFinishSetup: boolean; tempPasswordExpiresAt: Date | null }): WelcomeStep`
  - `isSetupAllowedPath(pathname: string): boolean`
  - `LOGIN_ERRORS` and `loginErrorMessage(code: string | null): string | null`
- Produces (`lib/welcomeRules.ts`, no imports):
  - `DOMINANT_FEET = ["Right", "Left", "Both"] as const`
  - `type WelcomePlayerInput = { crmPlayerId: number; birthdate: string | null; position: string; secondaryPosition: string | null; dominantFoot: string; photoUrl: string | null }`
  - `cleanWelcomePlayer(raw: unknown, today: string): { ok: true; value: WelcomePlayerInput } | { ok: false; error: string }`
  - `isValidBirthdate(value: string, today: string): boolean`

- [ ] **Step 1: Create the branch and add the test runner**

```bash
cd /Users/davidfales/davids-private-training-app
git checkout main && git pull --ff-only
git checkout -b crm-cutover
npm install --save-dev tsx
```

In `package.json` `"scripts"`, add after `"migrate"`:

```json
    "test": "tsx --test lib/*.test.ts"
```

(Keep the comma rules valid: add a comma after the `"migrate"` line.)

- [ ] **Step 2: Write the failing tests for `lib/loginRules.ts`**

Create `lib/loginRules.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  decideLogin,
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
});
```

- [ ] **Step 3: Run it and see it fail**

Run: `npx tsx --test lib/loginRules.test.ts`
Expected: FAIL, cannot find module `./loginRules`.

- [ ] **Step 4: Implement `lib/loginRules.ts`**

```ts
// Pure rules for the CRM-owned login. No imports: used by the server, the
// login form, and edge middleware, and tested with node:test.

export const MIN_PASSWORD_LENGTH = 8;

export type LoginKind = "parent" | "staff";

export type LoginCandidate = {
  kind: LoginKind;
  loginId: number; // app_logins.id
  ownerId: number; // crm_parents.id or crm_staff.id
  passwordHash: string;
  mustFinishSetup: boolean;
  tempPasswordExpiresAt: Date | null;
};

export type LoginIdentifier =
  | { type: "email"; email: string }
  | { type: "phone"; phone: string };

// Same rules as the CRM's normalizeContact, so a login matches exactly the
// records the CRM's duplicate check compares.
export function normalizeEmail(value: string | null | undefined): string | null {
  const v = String(value ?? "").trim().toLowerCase();
  return v || null;
}

export function phoneKey(value: string | null | undefined): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export function parseIdentifier(raw: string): LoginIdentifier | null {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) {
    const email = normalizeEmail(trimmed);
    return email ? { type: "email", email } : null;
  }
  const phone = phoneKey(trimmed);
  return phone ? { type: "phone", phone } : null;
}

export type LoginErrorCode = "CredentialsSignin" | "Ambiguous" | "Expired";

export type LoginDecision =
  | { ok: true; candidate: LoginCandidate }
  | { ok: false; error: LoginErrorCode };

export function isTempPasswordExpired(
  c: { mustFinishSetup: boolean; tempPasswordExpiresAt: Date | null },
  now: Date
): boolean {
  return (
    c.mustFinishSetup &&
    c.tempPasswordExpiresAt !== null &&
    c.tempPasswordExpiresAt.getTime() < now.getTime()
  );
}

// passwordMatches[i] is whether the typed password matched candidates[i].
// Ambiguity is only reported once the password matched something, so a
// wrong password never reveals that an email has two accounts.
export function decideLogin(
  candidates: LoginCandidate[],
  passwordMatches: boolean[],
  now: Date
): LoginDecision {
  const matched = candidates.filter((_, i) => passwordMatches[i] === true);
  if (matched.length === 0) return { ok: false, error: "CredentialsSignin" };
  if (candidates.length > 1) return { ok: false, error: "Ambiguous" };
  const candidate = matched[0];
  if (isTempPasswordExpired(candidate, now)) return { ok: false, error: "Expired" };
  return { ok: true, candidate };
}

export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) return "Passwords do not match.";
  return null;
}

export type WelcomeStep = "password" | "players" | "done";

// A temp password is in use while temp_password_expires_at is set; every
// write of a real password clears it.
export function welcomeStep(s: {
  mustFinishSetup: boolean;
  tempPasswordExpiresAt: Date | null;
}): WelcomeStep {
  if (!s.mustFinishSetup) return "done";
  return s.tempPasswordExpiresAt !== null ? "password" : "players";
}

const SETUP_ALLOWED_SUBTREES = ["/welcome", "/api/welcome", "/api/auth", "/api/blob/upload"];

export function isSetupAllowedPath(pathname: string): boolean {
  return SETUP_ALLOWED_SUBTREES.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`)
  );
}

export const LOGIN_ERRORS: Record<LoginErrorCode, string> = {
  Expired: "This temporary password has expired. Ask Coach David to resend it.",
  Ambiguous: "More than one account uses this email or phone. Contact Coach David.",
  CredentialsSignin: "Invalid email/phone or password.",
};

// next-auth puts the thrown error's message in ?error=.
export function loginErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return code in LOGIN_ERRORS
    ? LOGIN_ERRORS[code as LoginErrorCode]
    : LOGIN_ERRORS.CredentialsSignin;
}
```

- [ ] **Step 5: Run it and see it pass**

Run: `npx tsx --test lib/loginRules.test.ts`
Expected: all tests pass.

- [ ] **Step 6: Write the failing tests for `lib/welcomeRules.ts`**

Create `lib/welcomeRules.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanWelcomePlayer, isValidBirthdate } from "./welcomeRules";

const TODAY = "2026-12-20";

const good = {
  crmPlayerId: 7,
  birthdate: "",
  position: "  CM ",
  secondaryPosition: "",
  dominantFoot: "Right",
  photoUrl: null,
};

test("a complete card is cleaned and trimmed", () => {
  assert.deepEqual(cleanWelcomePlayer(good, TODAY), {
    ok: true,
    value: {
      crmPlayerId: 7,
      birthdate: null,
      position: "CM",
      secondaryPosition: null,
      dominantFoot: "Right",
      photoUrl: null,
    },
  });
});

test("birthday, secondary position and photo are kept when valid", () => {
  const r = cleanWelcomePlayer(
    { ...good, birthdate: "2015-06-01", secondaryPosition: " LW ", dominantFoot: "Both", photoUrl: "https://x.public.blob.vercel-storage.com/a.jpg" },
    TODAY
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.birthdate, "2015-06-01");
    assert.equal(r.value.secondaryPosition, "LW");
    assert.equal(r.value.dominantFoot, "Both");
    assert.equal(r.value.photoUrl, "https://x.public.blob.vercel-storage.com/a.jpg");
  }
});

test("the player id must be a positive integer", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, crmPlayerId: "7" }, TODAY), { ok: false, error: "Unknown player." });
  assert.deepEqual(cleanWelcomePlayer({ ...good, crmPlayerId: 0 }, TODAY), { ok: false, error: "Unknown player." });
  assert.deepEqual(cleanWelcomePlayer(null, TODAY), { ok: false, error: "Unknown player." });
});

test("position is required and capped at 40 characters", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, position: "  " }, TODAY), {
    ok: false,
    error: "Add a position for each player (up to 40 characters).",
  });
  assert.equal(cleanWelcomePlayer({ ...good, position: "x".repeat(41) }, TODAY).ok, false);
  assert.equal(cleanWelcomePlayer({ ...good, secondaryPosition: "x".repeat(41) }, TODAY).ok, false);
});

test("dominant foot must be Right, Left or Both", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, dominantFoot: "Sideways" }, TODAY), {
    ok: false,
    error: "Pick a dominant foot for each player.",
  });
  assert.equal(cleanWelcomePlayer({ ...good, dominantFoot: "" }, TODAY).ok, false);
});

test("a bad birthday is refused", () => {
  for (const b of ["2015-02-30", "2027-01-01", "1980-05-05", "06/01/2015"]) {
    assert.deepEqual(cleanWelcomePlayer({ ...good, birthdate: b }, TODAY), { ok: false, error: "Enter a valid birthday." }, b);
  }
});

test("a non-https photo url is refused", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, photoUrl: "http://x/a.jpg" }, TODAY), {
    ok: false,
    error: "Photo upload failed. Try again.",
  });
});

test("isValidBirthdate bounds", () => {
  assert.equal(isValidBirthdate("1990-01-01", TODAY), true);
  assert.equal(isValidBirthdate(TODAY, TODAY), true);
  assert.equal(isValidBirthdate("1989-12-31", TODAY), false);
});
```

- [ ] **Step 7: Run it and see it fail**

Run: `npx tsx --test lib/welcomeRules.test.ts`
Expected: FAIL, cannot find module `./welcomeRules`.

- [ ] **Step 8: Implement `lib/welcomeRules.ts`**

```ts
// Validation for the kid-details step of /welcome. No imports; tested with
// node:test and shared by the form and the API.

export const DOMINANT_FEET = ["Right", "Left", "Both"] as const;
const MAX_POSITION_LENGTH = 40;
const EARLIEST_BIRTHDATE = "1990-01-01";

export type WelcomePlayerInput = {
  crmPlayerId: number;
  birthdate: string | null;
  position: string;
  secondaryPosition: string | null;
  dominantFoot: string;
  photoUrl: string | null;
};

export function isValidBirthdate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return false;
  return value >= EARLIEST_BIRTHDATE && value <= today;
}

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

// today is YYYY-MM-DD.
export function cleanWelcomePlayer(
  raw: unknown,
  today: string
): { ok: true; value: WelcomePlayerInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;

  const crmPlayerId = r.crmPlayerId;
  if (typeof crmPlayerId !== "number" || !Number.isInteger(crmPlayerId) || crmPlayerId <= 0) {
    return { ok: false, error: "Unknown player." };
  }

  const position = text(r.position);
  if (!position || position.length > MAX_POSITION_LENGTH) {
    return { ok: false, error: "Add a position for each player (up to 40 characters)." };
  }

  const secondary = text(r.secondaryPosition);
  if (secondary.length > MAX_POSITION_LENGTH) {
    return { ok: false, error: "Secondary position can be up to 40 characters." };
  }

  const dominantFoot = text(r.dominantFoot);
  if (!(DOMINANT_FEET as readonly string[]).includes(dominantFoot)) {
    return { ok: false, error: "Pick a dominant foot for each player." };
  }

  const birth = text(r.birthdate);
  if (birth && !isValidBirthdate(birth, today)) {
    return { ok: false, error: "Enter a valid birthday." };
  }

  const photo = r.photoUrl;
  let photoUrl: string | null = null;
  if (photo !== null && photo !== undefined && photo !== "") {
    if (typeof photo !== "string" || !photo.startsWith("https://") || photo.length > 500) {
      return { ok: false, error: "Photo upload failed. Try again." };
    }
    photoUrl = photo;
  }

  return {
    ok: true,
    value: {
      crmPlayerId,
      birthdate: birth || null,
      position,
      secondaryPosition: secondary || null,
      dominantFoot,
      photoUrl,
    },
  };
}
```

- [ ] **Step 9: Run all tests, type-check, lint**

Run: `npm test && npx tsc --noEmit && npx eslint lib/loginRules.ts lib/loginRules.test.ts lib/welcomeRules.ts lib/welcomeRules.test.ts`
Expected: every test passes; tsc and eslint print nothing.

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json lib/loginRules.ts lib/loginRules.test.ts lib/welcomeRules.ts lib/welcomeRules.test.ts
git commit -m "Add pure login and welcome rules for the CRM-owned login

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Log in from the CRM tables

**Files:**
- Create: `lib/loginStore.ts`, `lib/viewer.ts`
- Modify: `lib/auth.ts` (whole file), `types/next-auth.d.ts` (whole file)

**Interfaces:**
- Consumes: Task 1's `LoginCandidate`, `LoginIdentifier`, `LoginKind`, `decideLogin`, `parseIdentifier`.
- Produces:
  - `lib/loginStore.ts` (server-only): `findLoginCandidates(id: LoginIdentifier): Promise<LoginCandidate[]>`, `type LiveLogin = LoginCandidate`, `loadLiveLogin(loginId: number): Promise<LiveLogin | null>`, `recordLogin(loginId: number): Promise<void>`, `setOwnPassword(loginId: number, passwordHash: string, finishSetup: boolean): Promise<void>`, `markSetupFinished(loginId: number): Promise<void>`, `countCrmPlayers(crmParentId: number): Promise<number>`.
  - `lib/viewer.ts` (server-only): `type Viewer = { kind: "parent"; crmParentId: number; loginId: number; mustFinishSetup: boolean } | { kind: "staff"; staffId: number; loginId: number; mustFinishSetup: boolean }`, `getViewerFromRequest(req: NextRequest): Promise<Viewer | null>` (re-checks the database every call).
  - `lib/auth.ts`: `authOptions` (provider id still `parent-credentials`), `LIVE_CHECK_MS = 60_000`.
  - Session: `session.user` has `id` (`"parent:105"` / `"staff:4"`), `kind`, `crmParentId` (number or null), `staffId` (number or null), `loginId`, `isAdmin`, `mustFinishSetup`. A revoked or old-format token yields a session with no `user`.
  - JWT: `kind`, `ownerId`, `loginId`, `isAdmin`, `mustFinishSetup`, `checkedAt`, `revoked`.

- [ ] **Step 1: Create `lib/loginStore.ts`**

```ts
import "server-only";

import { sql } from "@/db";
import type { LoginCandidate, LoginIdentifier, LoginKind } from "@/lib/loginRules";

type LoginRow = {
  kind: LoginKind;
  login_id: number;
  owner_id: number;
  password_hash: string;
  must_finish_setup: boolean;
  temp_password_expires_at: string | Date | null;
};

function toCandidate(r: LoginRow): LoginCandidate {
  return {
    kind: r.kind,
    loginId: Number(r.login_id),
    ownerId: Number(r.owner_id),
    passwordHash: r.password_hash,
    mustFinishSetup: r.must_finish_setup === true,
    tempPasswordExpiresAt: r.temp_password_expires_at ? new Date(r.temp_password_expires_at) : null,
  };
}

// Every login the identifier could mean: staff with a login, plus parents
// with app access and a login. More than one is ambiguous (decideLogin).
export async function findLoginCandidates(id: LoginIdentifier): Promise<LoginCandidate[]> {
  const email = id.type === "email" ? id.email : null;
  const phone = id.type === "phone" ? id.phone : null;

  const rows = (await sql`
    SELECT 'staff' AS kind, l.id AS login_id, s.id AS owner_id, l.password_hash,
           l.must_finish_setup, l.temp_password_expires_at
    FROM crm_staff s
    JOIN app_logins l ON l.crm_staff_id = s.id
    WHERE (${email}::text IS NOT NULL AND lower(trim(s.email)) = ${email}::text)
       OR (${phone}::text IS NOT NULL
           AND length(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g')) >= 10
           AND right(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g'), 10) = ${phone}::text)
    UNION ALL
    SELECT 'parent' AS kind, l.id AS login_id, p.id AS owner_id, l.password_hash,
           l.must_finish_setup, l.temp_password_expires_at
    FROM crm_parents p
    JOIN app_logins l ON l.crm_parent_id = p.id
    WHERE p.app_enabled = true
      AND ((${email}::text IS NOT NULL AND lower(trim(p.email)) = ${email}::text)
        OR (${phone}::text IS NOT NULL
            AND length(regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g')) >= 10
            AND right(regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g'), 10) = ${phone}::text))
  `) as unknown as LoginRow[];

  return rows.map(toCandidate);
}

export type LiveLogin = LoginCandidate;

// The login as it stands now, or null if access was turned off: the staff
// row deleted, or the parent's app_enabled switched off.
export async function loadLiveLogin(loginId: number): Promise<LiveLogin | null> {
  const rows = (await sql`
    SELECT CASE WHEN l.crm_staff_id IS NOT NULL THEN 'staff' ELSE 'parent' END AS kind,
           l.id AS login_id,
           coalesce(l.crm_staff_id, l.crm_parent_id) AS owner_id,
           l.password_hash, l.must_finish_setup, l.temp_password_expires_at
    FROM app_logins l
    LEFT JOIN crm_parents p ON p.id = l.crm_parent_id
    WHERE l.id = ${loginId}
      AND (l.crm_staff_id IS NOT NULL OR p.app_enabled = true)
    LIMIT 1
  `) as unknown as LoginRow[];
  return rows[0] ? toCandidate(rows[0]) : null;
}

export async function recordLogin(loginId: number): Promise<void> {
  await sql`UPDATE app_logins SET last_login_at = now() WHERE id = ${loginId}`;
}

// Replaces the temp (or current) password. finishSetup ends setup now, for
// staff and for parents with no players to describe.
export async function setOwnPassword(
  loginId: number,
  passwordHash: string,
  finishSetup: boolean
): Promise<void> {
  await sql`
    UPDATE app_logins
    SET password_hash = ${passwordHash},
        temp_password_expires_at = NULL,
        must_finish_setup = CASE WHEN ${finishSetup}::boolean THEN false ELSE must_finish_setup END,
        updated_at = now()
    WHERE id = ${loginId}
  `;
}

export async function markSetupFinished(loginId: number): Promise<void> {
  await sql`
    UPDATE app_logins SET must_finish_setup = false, updated_at = now() WHERE id = ${loginId}
  `;
}

export async function countCrmPlayers(crmParentId: number): Promise<number> {
  const rows = (await sql`
    SELECT count(*)::int AS n FROM crm_players WHERE parent_id = ${crmParentId}
  `) as unknown as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}
```

- [ ] **Step 2: Replace `types/next-auth.d.ts`**

```ts
import "next-auth";
import "next-auth/jwt";

type LoginKind = "parent" | "staff";

declare module "next-auth" {
  interface User {
    kind?: LoginKind;
    ownerId?: number;
    loginId?: number;
    isAdmin?: boolean;
    mustFinishSetup?: boolean;
  }

  interface Session {
    user?: {
      // "parent:<crmParentId>" or "staff:<staffId>". Only a logged-in marker;
      // never a database id.
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      kind?: LoginKind;
      crmParentId?: number | null;
      staffId?: number | null;
      loginId?: number;
      isAdmin?: boolean;
      mustFinishSetup?: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    kind?: LoginKind;
    ownerId?: number;
    loginId?: number;
    isAdmin?: boolean;
    mustFinishSetup?: boolean;
    checkedAt?: number;
    revoked?: boolean;
  }
}
```

- [ ] **Step 3: Replace `lib/auth.ts`**

```ts
import crypto from "crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";

import { decideLogin, parseIdentifier } from "@/lib/loginRules";
import { findLoginCandidates, loadLiveLogin, recordLogin } from "@/lib/loginStore";

// How stale a session's view of its login may get before the jwt callback
// re-reads app_logins. Route handlers re-check on every call
// (lib/viewer.ts); this covers pages.
export const LIVE_CHECK_MS = 60_000;

// Compared when nothing matches, so a miss costs as much as a wrong password.
let dummyHash: string | null = null;
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync(crypto.randomUUID(), 10);
  return dummyHash;
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      // The id stays so the login form's signIn("parent-credentials") call
      // is unchanged; it now covers staff too.
      id: "parent-credentials",
      name: "App login",
      credentials: {
        identifier: { label: "Email or phone", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const identifier = parseIdentifier(String(credentials?.identifier ?? ""));
        const password = String(credentials?.password ?? "");
        if (!identifier || !password) return null;

        const candidates = await findLoginCandidates(identifier);
        if (candidates.length === 0) {
          await bcrypt.compare(password, getDummyHash());
          return null;
        }

        const matches = await Promise.all(
          candidates.map((c) => bcrypt.compare(password, c.passwordHash))
        );
        const decision = decideLogin(candidates, matches, new Date());
        if (!decision.ok) {
          if (decision.error === "CredentialsSignin") return null;
          // next-auth sends the message to /login?error=<message>.
          throw new Error(decision.error);
        }

        const c = decision.candidate;
        await recordLogin(c.loginId);
        return {
          id: `${c.kind}:${c.ownerId}`,
          kind: c.kind,
          ownerId: c.ownerId,
          loginId: c.loginId,
          isAdmin: c.kind === "staff",
          mustFinishSetup: c.mustFinishSetup,
        };
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.kind = user.kind;
        token.ownerId = user.ownerId;
        token.loginId = user.loginId;
        token.isAdmin = user.isAdmin === true;
        token.mustFinishSetup = user.mustFinishSetup === true;
        token.checkedAt = Date.now();
        token.revoked = false;
        return token;
      }

      if (!token.loginId || token.revoked) return token;

      const stale = Date.now() - (token.checkedAt ?? 0) > LIVE_CHECK_MS;
      if (trigger === "update" || stale) {
        const live = await loadLiveLogin(token.loginId);
        if (!live || live.kind !== token.kind || live.ownerId !== token.ownerId) {
          token.revoked = true;
          return token;
        }
        token.mustFinishSetup = live.mustFinishSetup;
        token.checkedAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      // Tokens from the old parents-table login have no kind; treat them, and
      // revoked logins, as signed out.
      if (!token.kind || !token.ownerId || !token.loginId || token.revoked) {
        return { ...session, user: undefined };
      }
      session.user = {
        ...session.user,
        id: `${token.kind}:${token.ownerId}`,
        kind: token.kind,
        crmParentId: token.kind === "parent" ? token.ownerId : null,
        staffId: token.kind === "staff" ? token.ownerId : null,
        loginId: token.loginId,
        isAdmin: token.isAdmin === true,
        mustFinishSetup: token.mustFinishSetup === true,
      };
      return session;
    },
  },
};
```

- [ ] **Step 4: Create `lib/viewer.ts`**

```ts
import "server-only";

import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

import { loadLiveLogin } from "@/lib/loginStore";

export type Viewer =
  | { kind: "parent"; crmParentId: number; loginId: number; mustFinishSetup: boolean }
  | { kind: "staff"; staffId: number; loginId: number; mustFinishSetup: boolean };

// For route handlers: who is calling, checked against the database on every
// call, so turning access off in the CRM stops API access at once.
export async function getViewerFromRequest(req: NextRequest): Promise<Viewer | null> {
  const token = await getToken({ req, secret: process.env.AUTH_SECRET });
  if (!token?.kind || !token.ownerId || !token.loginId || token.revoked) return null;

  const live = await loadLiveLogin(token.loginId);
  if (!live || live.kind !== token.kind || live.ownerId !== token.ownerId) return null;

  return live.kind === "staff"
    ? { kind: "staff", staffId: live.ownerId, loginId: live.loginId, mustFinishSetup: live.mustFinishSetup }
    : { kind: "parent", crmParentId: live.ownerId, loginId: live.loginId, mustFinishSetup: live.mustFinishSetup };
}
```

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit && npx eslint lib/auth.ts lib/loginStore.ts lib/viewer.ts types/next-auth.d.ts`
Expected: no output. (Pages that use `session.user.id` as a `parents.id` still compile; they are plan 3.)

If tsc reports errors in files outside this task's list, they come from the changed `Session` / `JWT` types. Stop and report them (file:line and message); do not edit those files.

- [ ] **Step 6: Read-only smoke test of the store's SQL**

Create `.superpowers/sdd/login-store-smoke.mts` (git-excluded scratch; `.mts` so top-level `await` works). Run it from the repo root so `@/` paths and `.env` resolve:

```ts
import fs from "node:fs";
for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^DATABASE_URL=(.*)$/);
  if (m) process.env.DATABASE_URL = m[1].replace(/^"|"$/g, "");
}
const { findLoginCandidates, loadLiveLogin, countCrmPlayers } = await import("@/lib/loginStore");
console.log("email miss:", (await findLoginCandidates({ type: "email", email: "nobody@example.invalid" })).length);
console.log("phone miss:", (await findLoginCandidates({ type: "phone", phone: "0000000000" })).length);
console.log("login -1:", await loadLiveLogin(-1));
console.log("players of contact 105:", await countCrmPlayers(105));
```

Run: `npx tsx --conditions=react-server .superpowers/sdd/login-store-smoke.mts && rm .superpowers/sdd/login-store-smoke.mts`
Expected: `email miss: 0`, `phone miss: 0`, `login -1: null`, `players of contact 105: 1`. (The `react-server` condition lets `server-only` load outside Next.)

- [ ] **Step 7: Commit**

```bash
git add lib/loginStore.ts lib/viewer.ts lib/auth.ts types/next-auth.d.ts
git commit -m "Log in from crm_staff and crm_parents through app_logins

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Middleware setup gate, and admin means a live staff login

**Files:**
- Modify: `middleware.ts` (whole file)
- Modify: `lib/adminAuth.ts` (`assertAdmin`, replace `getAdminActorId` with `getAdminStaffId`)
- Modify: `app/api/admin/reminders/[reminderId]/route.ts`, `app/api/admin/video-reports/route.ts`, `app/api/admin/players/[playerId]/pin-video/route.ts` (the only `getAdminActorId` callers)

**Interfaces:**
- Consumes: `isSetupAllowedPath` (Task 1), `getViewerFromRequest` (Task 2), JWT fields `kind`, `revoked`, `isAdmin`, `mustFinishSetup` (Task 2).
- Produces: `assertAdmin(req)` (same signature; passes for the security-code header or a live staff login), `getAdminStaffId(req: NextRequest): Promise<number | null>`.

- [ ] **Step 1: Replace `middleware.ts`**

```ts
import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

import { isSetupAllowedPath } from "@/lib/loginRules";
import { isOwnerPath, isGateConfigured, requestHasOwnerAccess } from "@/lib/ownerGate";

function isAdminPage(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export default withAuth(
  async function middleware(req) {
    const { pathname, search } = req.nextUrl;
    const isApi = pathname.startsWith("/api/");
    const token = req.nextauth.token;

    // A login still on its temp password, or with kid details to fill in,
    // reaches only /welcome (and sign-in, sign-out, photo upload) until done.
    if (
      token?.kind &&
      token.revoked !== true &&
      token.mustFinishSetup === true &&
      !isSetupAllowedPath(pathname)
    ) {
      return isApi
        ? NextResponse.json({ error: "Finish setting up your account first." }, { status: 403 })
        : NextResponse.redirect(new URL("/welcome", req.url));
    }

    if (!isOwnerPath(pathname)) return NextResponse.next();

    // Fail closed: with no code configured there is nothing to check against,
    // so the owner sections stay shut rather than falling open to every admin.
    if (!isGateConfigured()) {
      return isApi
        ? new NextResponse("OWNER_CODE is not configured.", { status: 500 })
        : NextResponse.redirect(new URL("/admin/unlock?reason=unconfigured", req.url));
    }

    if (await requestHasOwnerAccess(req)) return NextResponse.next();

    if (isApi) return new NextResponse("Owner code required.", { status: 403 });

    const url = new URL("/admin/unlock", req.url);
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  },
  {
    callbacks: {
      // Admin pages need a staff login, or it's a redirect to /login. Every
      // other path passes here: API routes check for themselves (assertAdmin
      // keeps the x-security-code scripting path and its 401/403s), and
      // other pages are public or check their own session.
      authorized: ({ token, req }) => {
        if (!isAdminPage(req.nextUrl.pathname)) return true;
        return token?.kind === "staff" && token.revoked !== true && token.isAdmin === true;
      },
    },
  }
);

export const config = {
  // Everything except Next's own assets and static files, so the setup gate
  // covers every page and API.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|webmanifest|mp4)$).*)",
  ],
};
```

- [ ] **Step 2: Update `lib/adminAuth.ts`**

Replace `assertAdmin` and `getAdminActorId` (keep `hasValidSecurityCode`, `isSecurityCodeConfigured`, `assertSecurityCode` as they are). Add the `getViewerFromRequest` import. The file becomes:

```ts
import "server-only";

import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { sql } from "@/db";
import { getViewerFromRequest } from "@/lib/viewer";

function hasValidSecurityCode(req: NextRequest) {
  const expected = process.env.SECURITY_CODE;
  if (!expected) return false;
  const provided = req.headers.get("x-security-code") ?? "";
  return provided === expected;
}

// Admin = a staff login that is still live in app_logins, or the
// SECURITY_CODE header (scripts).
export async function assertAdmin(req: NextRequest) {
  if (hasValidSecurityCode(req)) return null;

  const viewer = await getViewerFromRequest(req);
  if (viewer?.kind === "staff") return null;

  const token = await getToken({ req, secret: process.env.AUTH_SECRET });
  if (token?.kind) return new Response("Forbidden", { status: 403 });
  return new Response("Unauthorized", { status: 401 });
}

// The staff member acting, for the *_by_staff_id columns. With only the
// security code (scripts), it is the owner's staff row.
export async function getAdminStaffId(req: NextRequest): Promise<number | null> {
  const viewer = await getViewerFromRequest(req);
  if (viewer?.kind === "staff") return viewer.staffId;

  if (!hasValidSecurityCode(req)) return null;

  const rows = (await sql`
    SELECT id FROM crm_staff WHERE is_owner = true ORDER BY id ASC LIMIT 1
  `) as unknown as Array<{ id: number }>;
  return rows[0]?.id ?? null;
}

export function isSecurityCodeConfigured() {
  return Boolean(process.env.SECURITY_CODE);
}

export function assertSecurityCode(req: NextRequest) {
  if (!isSecurityCodeConfigured()) {
    return new Response("SECURITY_CODE is not configured.", { status: 500 });
  }
  if (!hasValidSecurityCode(req)) {
    return new Response("Forbidden", { status: 403 });
  }

  return null;
}
```

- [ ] **Step 3: Switch the three callers to staff ids**

`app/api/admin/reminders/[reminderId]/route.ts`: change the import to `import { assertAdmin, getAdminStaffId } from "@/lib/adminAuth";`, `const actor = await getAdminActorId(req);` to `const staffId = await getAdminStaffId(req);`, and the `UPDATE` to:

```ts
  const rows = (await sql`
    UPDATE coach_reminders
    SET status           = ${status},
        done_at          = CASE WHEN ${status} = 'done' THEN now() ELSE NULL END,
        done_by          = NULL,
        done_by_staff_id = ${status === "done" ? staffId : null}
    WHERE id = ${reminderId}
    RETURNING id
  `) as unknown as Array<{ id: string }>;
```

`app/api/admin/video-reports/route.ts` (PATCH): change the import to `getAdminStaffId`; replace

```ts
    const userId = await getAdminActorId(req);
    if (!userId) return new Response("Unauthorized", { status: 401 });
```

with

```ts
    const staffId = await getAdminStaffId(req);
    if (!staffId) return new Response("Unauthorized", { status: 401 });
```

and in the `UPDATE video_reports` statement replace the line `resolved_by = ${userId}` with `resolved_by_staff_id = ${staffId}` (keep its trailing comma or lack of one as it was). If `userId` appears anywhere else in that handler, report it instead of guessing.

`app/api/admin/players/[playerId]/pin-video/route.ts` (POST): change the import to `getAdminStaffId`; replace the `userId` lines the same way as above, and the insert with:

```ts
    await sql`
      INSERT INTO coach_video_pins (player_id, video_id, pinned_by_staff_id, priority, note)
      VALUES (${playerId}, ${videoId}, ${staffId}, ${priority || 1}, ${note || null})
      ON CONFLICT (player_id, video_id)
      DO UPDATE SET
        priority = ${priority || 1},
        note = ${note || null}
    `;
```

(`player_id` stays the old id here; plan 3 moves this route to CRM ids.)

- [ ] **Step 4: Check nothing else uses the old helper, then type-check and lint**

Run: `grep -rn "getAdminActorId" app lib; npx tsc --noEmit && npx eslint middleware.ts lib/adminAuth.ts "app/api/admin/reminders/[reminderId]/route.ts" app/api/admin/video-reports/route.ts "app/api/admin/players/[playerId]/pin-video/route.ts"`
Expected: grep prints nothing; tsc and eslint print nothing.

- [ ] **Step 5: Commit**

```bash
git add middleware.ts lib/adminAuth.ts "app/api/admin/reminders/[reminderId]/route.ts" app/api/admin/video-reports/route.ts "app/api/admin/players/[playerId]/pin-video/route.ts"
git commit -m "Gate unfinished logins to /welcome; admin means a live staff login

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `/welcome`: own password, then kid details

**Files:**
- Create: `app/welcome/page.tsx`, `app/welcome/ui/WelcomeFlow.tsx`
- Create: `app/api/welcome/password/route.ts`, `app/api/welcome/players/route.ts`

**Interfaces:**
- Consumes: `loadLiveLogin`, `setOwnPassword`, `markSetupFinished`, `countCrmPlayers` (Task 2); `getViewerFromRequest` (Task 2); `welcomeStep`, `newPasswordProblem`, `MIN_PASSWORD_LENGTH`, `WelcomeStep` (Task 1); `cleanWelcomePlayer`, `DOMINANT_FEET` (Task 1); `session.user.loginId`; the jwt callback's `trigger === "update"` refresh (Task 2); `POST /api/blob/upload` (existing: multipart `file`, returns `{ url }`).
- Produces:
  - `POST /api/welcome/password` `{ password, confirm }` → `200 { next: "players" | "done" }`, or `4xx { error }`.
  - `POST /api/welcome/players` `{ players: WelcomePlayerInput[] }` (one entry per CRM player of the parent) → `200 { ok: true }`, or `4xx { error }`.

- [ ] **Step 1: Create `app/api/welcome/password/route.ts`**

```ts
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { newPasswordProblem, welcomeStep } from "@/lib/loginRules";
import { countCrmPlayers, loadLiveLogin, setOwnPassword } from "@/lib/loginStore";
import { getViewerFromRequest } from "@/lib/viewer";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Please sign in again." }, 401);

  const body = (await req.json().catch(() => null)) as
    | { password?: unknown; confirm?: unknown }
    | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const confirm = typeof body?.confirm === "string" ? body.confirm : "";

  const problem = newPasswordProblem(password, confirm);
  if (problem) return json({ error: problem }, 400);

  const live = await loadLiveLogin(viewer.loginId);
  if (!live) return json({ error: "Please sign in again." }, 401);
  if (welcomeStep(live) !== "password") {
    return json({ error: "Your password is already set." }, 409);
  }
  if (await bcrypt.compare(password, live.passwordHash)) {
    return json({ error: "Choose a new password, not the temporary one." }, 400);
  }

  const hasPlayers =
    viewer.kind === "parent" && (await countCrmPlayers(viewer.crmParentId)) > 0;
  await setOwnPassword(viewer.loginId, await bcrypt.hash(password, 10), !hasPlayers);

  return json({ next: hasPlayers ? "players" : "done" });
}
```

- [ ] **Step 2: Create `app/api/welcome/players/route.ts`**

```ts
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { markSetupFinished } from "@/lib/loginStore";
import { getViewerFromRequest } from "@/lib/viewer";
import { cleanWelcomePlayer, type WelcomePlayerInput } from "@/lib/welcomeRules";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Please sign in again." }, 401);
  if (viewer.kind !== "parent") {
    return json({ error: "Only parents add player details." }, 403);
  }

  const body = (await req.json().catch(() => null)) as { players?: unknown } | null;
  if (!body || !Array.isArray(body.players)) {
    return json({ error: "Invalid request." }, 400);
  }

  const today = new Date().toISOString().slice(0, 10);
  const cleaned: WelcomePlayerInput[] = [];
  for (const raw of body.players) {
    const r = cleanWelcomePlayer(raw, today);
    if (!r.ok) return json({ error: r.error }, 400);
    cleaned.push(r.value);
  }

  // The list must be exactly this parent's CRM players: no strangers, no
  // repeats, none missing.
  const owned = (await sql`
    SELECT id FROM crm_players WHERE parent_id = ${viewer.crmParentId}
  `) as unknown as Array<{ id: number }>;
  const ownedIds = new Set(owned.map((r) => Number(r.id)));
  const sentIds = new Set(cleaned.map((p) => p.crmPlayerId));
  const matches =
    sentIds.size === cleaned.length &&
    sentIds.size === ownedIds.size &&
    cleaned.every((p) => ownedIds.has(p.crmPlayerId));
  if (!matches) {
    return json({ error: "Your player list changed. Reload the page." }, 409);
  }

  for (const p of cleaned) {
    await sql`
      INSERT INTO player_details (
        crm_player_id, birthdate, position, secondary_position, dominant_foot, photo_url, updated_at
      )
      VALUES (
        ${p.crmPlayerId}, ${p.birthdate}, ${p.position}, ${p.secondaryPosition},
        ${p.dominantFoot}, ${p.photoUrl}, now()
      )
      ON CONFLICT (crm_player_id) DO UPDATE SET
        birthdate          = COALESCE(EXCLUDED.birthdate, player_details.birthdate),
        position           = EXCLUDED.position,
        secondary_position = EXCLUDED.secondary_position,
        dominant_foot      = EXCLUDED.dominant_foot,
        photo_url          = COALESCE(EXCLUDED.photo_url, player_details.photo_url),
        updated_at         = now()
    `;
  }

  await markSetupFinished(viewer.loginId);
  return json({ ok: true });
}
```

- [ ] **Step 3: Create `app/welcome/ui/WelcomeFlow.tsx`**

```tsx
"use client";

import { SessionProvider, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { MIN_PASSWORD_LENGTH, newPasswordProblem, type WelcomeStep } from "@/lib/loginRules";
import { DOMINANT_FEET } from "@/lib/welcomeRules";

export type WelcomePlayer = {
  id: number;
  name: string;
  crmBirthday: string | null; // YYYY-MM-DD from crm_players; shown, not editable
  birthdate: string | null; // YYYY-MM-DD from player_details
  position: string | null;
  secondaryPosition: string | null;
  dominantFoot: string | null;
  photoUrl: string | null;
};

type Props = {
  firstName: string;
  initialStep: WelcomeStep;
  players: WelcomePlayer[];
  home: string;
};

const INPUT =
  "w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-50";
const BUTTON =
  "rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-70";
const CARD = "space-y-4 rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm";
const ERROR = "rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800";

async function postJson(
  url: string,
  body: unknown
): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: null };
  }
}

function errorFrom(data: Record<string, unknown> | null, fallback: string): string {
  return typeof data?.error === "string" ? data.error : fallback;
}

export function WelcomeFlow(props: Props) {
  return (
    <SessionProvider>
      <Flow {...props} />
    </SessionProvider>
  );
}

function Flow({ firstName, initialStep, players, home }: Props) {
  const { update } = useSession();
  const router = useRouter();
  const [step, setStep] = useState<WelcomeStep>(initialStep);
  const [finishError, setFinishError] = useState<string | null>(null);

  // The session cookie still says "must finish setup" until it is refreshed;
  // update() re-reads app_logins in the jwt callback.
  const finish = useCallback(async () => {
    setFinishError(null);
    const session = await update().catch(() => null);
    if (!session?.user) {
      setFinishError("Your account is ready, but your login could not be refreshed. Reload this page.");
      return;
    }
    router.replace(home);
    router.refresh();
  }, [update, router, home]);

  useEffect(() => {
    if (step === "done") void finish();
  }, [step, finish]);

  const subtitle =
    step === "password"
      ? "Step 1: choose your own password."
      : step === "players"
        ? "Step 2: tell us about your players."
        : "All set. Taking you in…";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-gray-900">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-gray-600">{subtitle}</p>
      </header>

      {step === "password" && <PasswordStep onDone={setStep} />}
      {step === "players" && <PlayersStep players={players} onDone={() => setStep("done")} />}
      {step === "done" && finishError && <div className={ERROR}>{finishError}</div>}
    </div>
  );
}

function PasswordStep({ onDone }: { onDone: (next: WelcomeStep) => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit() {
    const problem = newPasswordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setPending(true);
    setError(null);
    const { ok, data } = await postJson("/api/welcome/password", { password, confirm });
    setPending(false);
    if (!ok) {
      setError(errorFrom(data, "Could not save your password. Try again."));
      return;
    }
    onDone(data?.next === "players" ? "players" : "done");
  }

  return (
    <form
      className={CARD}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">New password</span>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">Confirm new password</span>
        <input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={INPUT}
        />
      </label>
      <p className="text-xs text-gray-500">
        At least {MIN_PASSWORD_LENGTH} characters, and not the temporary password from your email.
      </p>
      {error && <div className={ERROR}>{error}</div>}
      <button type="submit" disabled={pending} className={BUTTON}>
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}

type Draft = {
  crmPlayerId: number;
  name: string;
  crmBirthday: string | null;
  birthdate: string;
  position: string;
  secondaryPosition: string;
  dominantFoot: string;
  photoUrl: string | null;
  uploading: boolean;
};

function PlayersStep({ players, onDone }: { players: WelcomePlayer[]; onDone: () => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    players.map((p) => ({
      crmPlayerId: p.id,
      name: p.name,
      crmBirthday: p.crmBirthday,
      birthdate: p.birthdate ?? "",
      position: p.position ?? "",
      secondaryPosition: p.secondaryPosition ?? "",
      dominantFoot: p.dominantFoot ?? "",
      photoUrl: p.photoUrl,
      uploading: false,
    }))
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const patch = (i: number, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...change } : d)));

  async function upload(i: number, file: File) {
    patch(i, { uploading: true });
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/blob/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error("upload failed");
      const data = (await res.json()) as { url: string };
      patch(i, { photoUrl: data.url, uploading: false });
    } catch {
      patch(i, { uploading: false });
      setError("Photo upload failed. Try again.");
    }
  }

  async function submit() {
    setPending(true);
    setError(null);
    const { ok, data } = await postJson("/api/welcome/players", {
      players: drafts.map((d) => ({
        crmPlayerId: d.crmPlayerId,
        birthdate: d.crmBirthday ? null : d.birthdate || null,
        position: d.position,
        secondaryPosition: d.secondaryPosition || null,
        dominantFoot: d.dominantFoot,
        photoUrl: d.photoUrl,
      })),
    });
    setPending(false);
    if (!ok) {
      setError(errorFrom(data, "Could not save your players. Try again."));
      return;
    }
    onDone();
  }

  const uploading = drafts.some((d) => d.uploading);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {drafts.map((d, i) => (
        <section key={d.crmPlayerId} className={CARD}>
          <h2 className="text-lg font-semibold text-gray-900">{d.name}</h2>

          {d.crmBirthday ? (
            <p className="text-sm text-gray-600">Birthday: {d.crmBirthday}</p>
          ) : (
            <label className="block space-y-1">
              <span className="text-sm font-medium text-gray-700">Birthday</span>
              <input
                type="date"
                value={d.birthdate}
                onChange={(e) => patch(i, { birthdate: e.target.value })}
                className={INPUT}
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Position</span>
            <input
              value={d.position}
              onChange={(e) => patch(i, { position: e.target.value })}
              placeholder="e.g. CM, striker, center back"
              maxLength={40}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Secondary position (optional)</span>
            <input
              value={d.secondaryPosition}
              onChange={(e) => patch(i, { secondaryPosition: e.target.value })}
              maxLength={40}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Dominant foot</span>
            <select
              value={d.dominantFoot}
              onChange={(e) => patch(i, { dominantFoot: e.target.value })}
              className={INPUT}
            >
              <option value="">Choose…</option>
              {DOMINANT_FEET.map((foot) => (
                <option key={foot} value={foot}>
                  {foot}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-gray-700">Photo (optional)</span>
            {d.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.photoUrl} alt="" className="h-24 w-24 rounded-2xl object-cover" />
            )}
            <input
              type="file"
              accept="image/*"
              disabled={d.uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(i, file);
              }}
              className="block text-sm text-gray-700"
            />
            {d.uploading && <p className="text-xs text-gray-500">Uploading…</p>}
          </div>
        </section>
      ))}

      {error && <div className={ERROR}>{error}</div>}
      <button type="submit" disabled={pending || uploading} className={BUTTON}>
        {pending ? "Saving…" : "Finish"}
      </button>
    </form>
  );
}
```

- [ ] **Step 4: Create `app/welcome/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";

import { sql } from "@/db";
import { authOptions } from "@/lib/auth";
import { welcomeStep } from "@/lib/loginRules";
import { loadLiveLogin, markSetupFinished } from "@/lib/loginStore";

import { WelcomeFlow, type WelcomePlayer } from "./ui/WelcomeFlow";

export const dynamic = "force-dynamic";

type PlayerRow = {
  id: number;
  name: string;
  crm_birthday: string | null;
  birthdate: string | null;
  position: string | null;
  secondary_position: string | null;
  dominant_foot: string | null;
  photo_url: string | null;
};

export default async function WelcomePage() {
  const session = await getServerSession(authOptions);
  const loginId = session?.user?.loginId;
  if (!loginId) redirect("/login?callbackUrl=%2Fwelcome");

  const live = await loadLiveLogin(loginId);
  if (!live) redirect("/login?callbackUrl=%2Fwelcome");

  const nameRows = (live.kind === "staff"
    ? await sql`SELECT name FROM crm_staff WHERE id = ${live.ownerId}`
    : await sql`SELECT name FROM crm_parents WHERE id = ${live.ownerId}`) as unknown as Array<{
    name: string | null;
  }>;
  const firstName = (nameRows[0]?.name ?? "").trim().split(/\s+/)[0] ?? "";

  const rows =
    live.kind === "parent"
      ? ((await sql`
          SELECT c.id, c.name, c.birthday::text AS crm_birthday,
                 d.birthdate::text AS birthdate, d.position, d.secondary_position,
                 d.dominant_foot, d.photo_url
          FROM crm_players c
          LEFT JOIN player_details d ON d.crm_player_id = c.id
          WHERE c.parent_id = ${live.ownerId}
          ORDER BY c.id
        `) as unknown as PlayerRow[])
      : [];

  const players: WelcomePlayer[] = rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    crmBirthday: r.crm_birthday,
    birthdate: r.birthdate,
    position: r.position,
    secondaryPosition: r.secondary_position,
    dominantFoot: r.dominant_foot,
    photoUrl: r.photo_url,
  }));

  let step = welcomeStep(live);
  // Kids removed in the CRM after the password step: nothing left to fill in.
  if (step === "players" && players.length === 0) {
    await markSetupFinished(live.loginId);
    step = "done";
  }

  return (
    <div className="min-h-screen bg-emerald-50">
      <main className="relative mx-auto max-w-2xl px-6 py-10">
        <WelcomeFlow
          firstName={firstName}
          initialStep={step}
          players={players}
          home={live.kind === "staff" ? "/admin" : "/players"}
        />
      </main>
    </div>
  );
}
```

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit && npx eslint app/welcome "app/api/welcome"`
Expected: no output.

- [ ] **Step 6: Commit**

```bash
git add app/welcome/page.tsx app/welcome/ui/WelcomeFlow.tsx app/api/welcome/password/route.ts app/api/welcome/players/route.ts
git commit -m "Add /welcome: own password, then kid details into player_details

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Password reset, account API and login copy on the CRM login; remove self-signup

**Files:**
- Modify: `app/api/parents/password-reset/request/route.ts`, `app/api/parents/password-reset/confirm/route.ts` (whole files)
- Modify: `app/api/parents/me/route.ts` (whole file)
- Modify: `app/ui/LoginForm.tsx` (error text and reset length), `app/login/page.tsx` (right-hand card), `app/page.tsx` ("New parent?" card), `app/ui/PublicSiteHeader.tsx` (Sign up link)
- Delete: `app/signup/`, `app/ui/SignupForm.tsx`, `app/setup/`, `app/api/parents/signup/`, `app/api/parents/setup/`

**Interfaces:**
- Consumes: `normalizeEmail`, `MIN_PASSWORD_LENGTH`, `newPasswordProblem`, `loginErrorMessage` (Task 1); `getViewerFromRequest` (Task 2); `loadLiveLogin` (Task 2); `sendPasswordResetCodeEmail` (existing in `lib/email.ts`).
- Produces: the same reset and `/api/parents/me` URLs and response shapes as today. `PATCH /api/parents/me` now always refuses (403), because email and phone belong to the CRM.

- [ ] **Step 1: Replace `app/api/parents/password-reset/request/route.ts`**

```ts
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { sendPasswordResetCodeEmail } from "@/lib/email";
import { normalizeEmail } from "@/lib/loginRules";

const RESET_CODE_TTL_MINUTES = 15;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function isValidEmail(input: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

function generateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

// Parents only; staff reset through the CRM's App access card.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = normalizeEmail(body?.email);

  if (!email || !isValidEmail(email)) {
    return json({ error: "Please enter a valid email." }, 400);
  }

  const parents = (await sql`
    SELECT p.id, p.email
    FROM crm_parents p
    JOIN app_logins l ON l.crm_parent_id = p.id
    WHERE p.app_enabled = true AND lower(trim(p.email)) = ${email}
    LIMIT 2
  `) as unknown as Array<{ id: number; email: string }>;

  if (parents.length === 0) {
    return json(
      { error: "No app account was found with that email. Ask Coach David to set one up." },
      404
    );
  }
  if (parents.length > 1) {
    return json(
      { error: "More than one account uses this email or phone. Contact Coach David." },
      409
    );
  }
  const parent = parents[0];

  await sql`
    UPDATE parent_password_reset_codes
    SET used_at = CURRENT_TIMESTAMP
    WHERE crm_parent_id = ${parent.id}
      AND used_at IS NULL
  `;

  const code = generateCode();
  const codeHash = await bcrypt.hash(code, 10);

  await sql`
    INSERT INTO parent_password_reset_codes (crm_parent_id, email, code_hash, expires_at)
    VALUES (
      ${parent.id},
      ${email},
      ${codeHash},
      CURRENT_TIMESTAMP + (${RESET_CODE_TTL_MINUTES} || ' minutes')::interval
    )
  `;

  const sent = await sendPasswordResetCodeEmail({
    to: parent.email.trim(),
    code,
    expiresInMinutes: RESET_CODE_TTL_MINUTES,
  });

  if (!sent.success) {
    return json({ error: "Could not send reset code. Try again later." }, 500);
  }

  return json({ ok: true });
}
```

- [ ] **Step 2: Replace `app/api/parents/password-reset/confirm/route.ts`**

```ts
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { MIN_PASSWORD_LENGTH, normalizeEmail } from "@/lib/loginRules";

type ResetCodeRow = {
  id: string;
  crm_parent_id: number;
  code_hash: string;
  attempt_count: number;
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function isValidEmail(input: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { email?: string; code?: string; password?: string }
    | null;

  const email = normalizeEmail(body?.email);
  const code = String(body?.code ?? "").replace(/\D/g, "");
  const password = String(body?.password ?? "");

  if (!email || !isValidEmail(email)) {
    return json({ error: "Please enter a valid email." }, 400);
  }
  if (!/^\d{6}$/.test(code)) {
    return json({ error: "Enter the 6-digit reset code." }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, 400);
  }

  // Codes from the old parents-table reset have no crm_parent_id and are ignored.
  const resetRows = (await sql`
    SELECT id, crm_parent_id, code_hash, attempt_count
    FROM parent_password_reset_codes
    WHERE lower(email) = ${email}
      AND crm_parent_id IS NOT NULL
      AND used_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
    ORDER BY created_at DESC
    LIMIT 1
  `) as unknown as ResetCodeRow[];

  const reset = resetRows[0];
  if (!reset) {
    return json({ error: "Reset code was not found or has expired." }, 400);
  }

  if (reset.attempt_count >= 5) {
    await sql`
      UPDATE parent_password_reset_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ${reset.id}
    `;
    return json({ error: "Too many incorrect attempts. Request a new code." }, 429);
  }

  if (!(await bcrypt.compare(code, reset.code_hash))) {
    await sql`
      UPDATE parent_password_reset_codes
      SET attempt_count = attempt_count + 1
      WHERE id = ${reset.id}
    `;
    return json({ error: "Incorrect reset code." }, 400);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const updated = (await sql`
    UPDATE app_logins l
    SET password_hash = ${passwordHash},
        temp_password_expires_at = NULL,
        updated_at = now()
    FROM crm_parents p
    WHERE l.crm_parent_id = p.id
      AND p.id = ${reset.crm_parent_id}
      AND p.app_enabled = true
    RETURNING l.id
  `) as unknown as Array<{ id: number }>;

  if (updated.length === 0) {
    return json({ error: "This account no longer has app access. Contact Coach David." }, 400);
  }

  await sql`
    UPDATE parent_password_reset_codes
    SET used_at = CURRENT_TIMESTAMP
    WHERE crm_parent_id = ${reset.crm_parent_id}
      AND used_at IS NULL
  `;

  return json({ ok: true });
}
```

- [ ] **Step 3: Replace `app/api/parents/me/route.ts`**

```ts
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { newPasswordProblem } from "@/lib/loginRules";
import { loadLiveLogin } from "@/lib/loginStore";
import { getViewerFromRequest } from "@/lib/viewer";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function GET(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Unauthorized" }, 401);

  const rows = (viewer.kind === "parent"
    ? await sql`SELECT email, phone FROM crm_parents WHERE id = ${viewer.crmParentId}`
    : await sql`SELECT email, phone FROM crm_staff WHERE id = ${viewer.staffId}`) as unknown as Array<{
    email: string | null;
    phone: string | null;
  }>;
  const row = rows[0];
  if (!row) return json({ error: "Account not found" }, 404);

  return json({ email: row.email, phone: row.phone });
}

// Email and phone live in Coach David's CRM; the app no longer edits them.
export async function PATCH() {
  return json(
    { error: "Your email and phone come from Coach David's records. Text Coach David to change them." },
    403
  );
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Unauthorized" }, 401);

  const body = (await req.json().catch(() => null)) as
    | { oldPassword?: string; newPassword?: string }
    | null;
  if (!body) return json({ error: "Invalid JSON body" }, 400);

  const oldPassword = String(body.oldPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  if (!oldPassword) return json({ error: "Old password is required." }, 400);

  const problem = newPasswordProblem(newPassword, newPassword);
  if (problem) return json({ error: problem }, 400);

  const live = await loadLiveLogin(viewer.loginId);
  if (!live) return json({ error: "Unauthorized" }, 401);

  if (!(await bcrypt.compare(oldPassword, live.passwordHash))) {
    return json({ error: "Old password is incorrect." }, 401);
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  await sql`
    UPDATE app_logins
    SET password_hash = ${nextHash}, temp_password_expires_at = NULL, updated_at = now()
    WHERE id = ${viewer.loginId}
  `;

  return json({ ok: true });
}
```

- [ ] **Step 4: Update `app/ui/LoginForm.tsx`**

Add the import after the existing imports:

```ts
import { MIN_PASSWORD_LENGTH, loginErrorMessage } from "@/lib/loginRules";
```

Replace

```ts
    if (resetPassword.length < 6) {
      setResetError("Password must be at least 6 characters.");
      return;
    }
```

with

```ts
    if (resetPassword.length < MIN_PASSWORD_LENGTH) {
      setResetError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
```

Replace

```tsx
            {localSuccess ?? localError ?? "Invalid email/phone or password."}
```

with

```tsx
            {localSuccess ?? localError ?? loginErrorMessage(error)}
```

- [ ] **Step 5: Update the login page, home page and header copy**

`app/login/page.tsx`: delete the `import Link from "next/link";` line, and replace the right-hand `<section>`'s heading, paragraph and `<Link …>Create account</Link>` (everything before the `<div className="mt-6 rounded-2xl …">` box) with:

```tsx
            <h3 className="text-xl font-semibold text-gray-900">New to the app?</h3>
            <p className="mt-2 text-sm text-gray-600">
              Coach David turns on app access for each family. When he does, you&apos;ll get an
              email with a temporary password to sign in here.
            </p>
```

`app/page.tsx`: in the "New parent?" card, replace its paragraph and `<Link href="/signup?callbackUrl=%2Fplayers" …>Create account</Link>` with:

```tsx
            <p className="mt-2 text-sm text-gray-600">
              Coach David sets up your app account and emails you a temporary password.
            </p>
```

`app/ui/PublicSiteHeader.tsx`: delete the whole `<Link href={`/signup?callbackUrl=${encodedCallback}`} …>Sign up</Link>` element.

- [ ] **Step 6: Delete self-signup and the setup-link flow**

```bash
git rm -r app/signup app/setup app/api/parents/signup app/api/parents/setup app/ui/SignupForm.tsx
grep -rn "SignupForm\|/signup\|api/parents/setup\|api/parents/signup" app lib middleware.ts
```

Expected: grep prints only lines under `app/api/admin/parents` (the admin SMS setup link; plan 3 deletes that route). Anything else is a leftover link: remove it and note it in your report.

- [ ] **Step 7: Type-check, lint, test**

Run: `npm test && npx tsc --noEmit && npx eslint app/api/parents app/ui/LoginForm.tsx app/login/page.tsx app/page.tsx app/ui/PublicSiteHeader.tsx`
Expected: tests pass; tsc and eslint print nothing.

- [ ] **Step 8: Commit**

```bash
git add app/api/parents/password-reset/request/route.ts app/api/parents/password-reset/confirm/route.ts app/api/parents/me/route.ts app/ui/LoginForm.tsx app/login/page.tsx app/page.tsx app/ui/PublicSiteHeader.tsx
git commit -m "Reset and account APIs on app_logins; remove self-signup and setup links

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(The `git rm` in Step 6 already staged the deletions; they go in this commit.)

---

### Task 6: End-to-end check on the local dev server (controller)

Run by the controller in the browser pane, not a subagent. It writes to production through a fixture that records and restores every row.

**Test identities:**
- Contact #105 "Admin": David's own inbox, 1 CRM player, `app_enabled` false today.
- Staff #4 David Fales, owner.
- They share an **email** but not a phone. Logging in by that email must be refused as ambiguous, so the parent and staff logins are tested **by phone**.

**Files:**
- Create (git-excluded scratch): `.superpowers/sdd/login-fixture.mjs`. It writes `.superpowers/sdd/login-fixture.json`, which holds the generated test passwords and the snapshot. Never paste the passwords in chat.

- [ ] **Step 1: Write the fixture**

```js
// Test logins for plan 2's end-to-end check. Writes to PRODUCTION: every
// row it creates is recorded here and removed by id; prior values restored.
import fs from "node:fs";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { neon } from "@neondatabase/serverless";

const STATE = new URL("./login-fixture.json", import.meta.url);
const PARENT_ID = 105; // "Admin" test contact
const STAFF_ID = 4; // David Fales, owner

for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^DATABASE_URL=(.*)$/);
  if (m) process.env.DATABASE_URL = m[1].replace(/^"|"$/g, "");
}
const sql = neon(process.env.DATABASE_URL);

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const tempPassword = () =>
  Array.from({ length: 12 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
const load = () => JSON.parse(fs.readFileSync(STATE, "utf8"));
const save = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 2));

const cmd = process.argv[2];

if (cmd === "up") {
  if (fs.existsSync(STATE)) throw new Error("Fixture is already up; run down first.");
  const existing = await sql`
    SELECT id FROM app_logins WHERE crm_parent_id = ${PARENT_ID} OR crm_staff_id = ${STAFF_ID}`;
  if (existing.length) {
    throw new Error(`app_logins already has rows ${existing.map((r) => r.id)} for these owners; not touching them.`);
  }
  const [parent] = await sql`SELECT app_enabled FROM crm_parents WHERE id = ${PARENT_ID}`;
  const kidIds = (await sql`SELECT id FROM crm_players WHERE parent_id = ${PARENT_ID} ORDER BY id`).map((k) => k.id);
  const detailsBefore = kidIds.length
    ? await sql`SELECT * FROM player_details WHERE crm_player_id = ANY(${kidIds})`
    : [];
  const passwords = { parent: tempPassword(), staff: tempPassword() };
  const [p] = await sql`
    INSERT INTO app_logins (crm_parent_id, password_hash, must_finish_setup, temp_password_expires_at)
    VALUES (${PARENT_ID}, ${await bcrypt.hash(passwords.parent, 10)}, true, now() + interval '7 days')
    RETURNING id`;
  const [s] = await sql`
    INSERT INTO app_logins (crm_staff_id, password_hash, must_finish_setup, temp_password_expires_at)
    VALUES (${STAFF_ID}, ${await bcrypt.hash(passwords.staff, 10)}, true, now() + interval '7 days')
    RETURNING id`;
  await sql`UPDATE crm_parents SET app_enabled = true WHERE id = ${PARENT_ID}`;
  save({ parentLoginId: p.id, staffLoginId: s.id, parentWasEnabled: parent.app_enabled, kidIds, detailsBefore, passwords });
  console.log(`up: parent login ${p.id}, staff login ${s.id}, kids ${kidIds.join(",")}, ${detailsBefore.length} player_details rows saved`);
} else if (cmd === "expire" || cmd === "unexpire") {
  const s = load();
  if (cmd === "expire") {
    await sql`UPDATE app_logins SET temp_password_expires_at = now() - interval '1 day', updated_at = now() WHERE id = ${s.parentLoginId}`;
  } else {
    await sql`UPDATE app_logins SET temp_password_expires_at = now() + interval '7 days', updated_at = now() WHERE id = ${s.parentLoginId}`;
  }
  console.log(`${cmd}: login ${s.parentLoginId}`);
} else if (cmd === "revoke" || cmd === "enable") {
  await sql`UPDATE crm_parents SET app_enabled = ${cmd === "enable"} WHERE id = ${PARENT_ID}`;
  console.log(`${cmd}: contact ${PARENT_ID}`);
} else if (cmd === "show") {
  const s = load();
  const rows = await sql`
    SELECT id, crm_parent_id, crm_staff_id, must_finish_setup,
           temp_password_expires_at IS NULL AS temp_cleared, last_login_at IS NOT NULL AS logged_in
    FROM app_logins WHERE id = ANY(${[s.parentLoginId, s.staffLoginId]}) ORDER BY id`;
  const details = s.kidIds.length
    ? await sql`SELECT crm_player_id, birthdate::text, position, secondary_position, dominant_foot, photo_url IS NOT NULL AS has_photo
                FROM player_details WHERE crm_player_id = ANY(${s.kidIds})`
    : [];
  console.log(JSON.stringify({ logins: rows, details }, null, 2));
} else if (cmd === "down") {
  const s = load();
  await sql`DELETE FROM app_logins WHERE id = ANY(${[s.parentLoginId, s.staffLoginId]})`;
  await sql`UPDATE crm_parents SET app_enabled = ${s.parentWasEnabled} WHERE id = ${PARENT_ID}`;
  const had = new Set(s.detailsBefore.map((r) => r.crm_player_id));
  for (const id of s.kidIds) {
    if (!had.has(id)) await sql`DELETE FROM player_details WHERE crm_player_id = ${id}`;
  }
  for (const r of s.detailsBefore) {
    await sql`
      UPDATE player_details
      SET birthdate = ${r.birthdate}, position = ${r.position}, secondary_position = ${r.secondary_position},
          dominant_foot = ${r.dominant_foot}, photo_url = ${r.photo_url}, updated_at = ${r.updated_at}
      WHERE crm_player_id = ${r.crm_player_id}`;
  }
  const [left] = await sql`
    SELECT count(*)::int AS n FROM app_logins WHERE crm_parent_id = ${PARENT_ID} OR crm_staff_id = ${STAFF_ID}`;
  const [after] = await sql`SELECT app_enabled FROM crm_parents WHERE id = ${PARENT_ID}`;
  fs.rmSync(STATE);
  console.log(`down: logins left ${left.n}, contact ${PARENT_ID} app_enabled ${after.app_enabled}`);
} else {
  console.log("usage: node .superpowers/sdd/login-fixture.mjs up|show|expire|unexpire|revoke|enable|down");
}
```

- [ ] **Step 2: Bring the fixture up and start the app**

Run: `node .superpowers/sdd/login-fixture.mjs up`
Expected: `up: parent login <id>, staff login <id>, kids <id>, 0 player_details rows saved`.

Start the training app's dev server (`preview_start` with name `Next.js Dev`, port 3000). Read the two test passwords from `.superpowers/sdd/login-fixture.json`, and the two phone numbers with a read-only query (`crm_parents` 105, `crm_staff` 4).

- [ ] **Step 3: Ambiguous email is refused**

Sign in with the shared email and the parent's temp password.
Expected: `/login` shows `More than one account uses this email or phone. Contact Coach David.`

- [ ] **Step 4: Staff first login**

1. Sign in with the staff phone and the staff temp password. Expected: landing on any page redirects to `/welcome`, which shows step 1.
2. In the page, `fetch("/api/admin/coaches")`. Expected: 403 with `{"error":"Finish setting up your account first."}`.
3. Submit the temp password as the new password. Expected: `Choose a new password, not the temporary one.`
4. Set a new password (record it in the fixture JSON as `passwords.staffNew`). Expected: redirect to `/admin`, which loads.
5. Open `/admin/players`. Expected: redirect to `/admin/unlock` (the owner gate is unchanged).
6. Sign out.

- [ ] **Step 5: Expired temp password, then parent first login**

1. Run `node .superpowers/sdd/login-fixture.mjs expire`, then sign in with the parent phone and the parent temp password. Expected: `This temporary password has expired. Ask Coach David to resend it.`
2. Run `unexpire` and sign in again. Expected: `/welcome` step 1. Set a new password (record it as `passwords.parentNew`). Expected: step 2 shows one card with the kid's name.
3. Submit with Position empty. Expected: `Add a position for each player (up to 40 characters).`
4. Fill Position `CM` and Dominant foot `Right`, then Finish. Expected: the URL becomes `/players`. The page may error or show nothing on this branch; plan 3 builds it.
5. Run `show`. Expected: the parent login has `must_finish_setup` false, `temp_cleared` true and `logged_in` true; one `player_details` row with `CM` / `Right`.
6. Open `/welcome` again. Expected: it moves straight on to `/players` (step `done`).

- [ ] **Step 6: Turning access off ends the session**

1. Run `revoke`. In the page, `fetch("/api/parents/me")`. Expected: 401.
2. Reload `/welcome`. Expected: redirect to `/login`.
3. Run `enable`.

- [ ] **Step 7: Reset API on the new tables (no email sent)**

`POST /api/parents/password-reset/request` with `{"email":"nobody@example.invalid"}`.
Expected: 404 `No app account was found with that email. Ask Coach David to set one up.`
The full code-by-email reset is exercised at cutover with a real family's consent; it would email David's inbox here.

- [ ] **Step 8: Tear down and confirm**

Sign out, stop the dev server, run `node .superpowers/sdd/login-fixture.mjs down`.
Expected: `down: logins left 0, contact 105 app_enabled false`. Record the results of Steps 3–7 in `.superpowers/sdd/progress.md`.

---

## Notes for plan 3

- `session.user.id` is `"parent:<id>"` / `"staff:<id>"`. Every page that queries `parents` / `players` with it (or with `token.sub`) must switch to `session.user.crmParentId` / `staffId` / `isAdmin`, or to `getViewerFromRequest` in route handlers. Then delete `id` from the `Session` type so tsc finds any stragglers.
- Rebuild `lib/assertOwnsPlayer.ts` on `getViewerFromRequest`: staff can see any player; a parent only players with `crm_players.parent_id = crmParentId`.
- Delete `/api/admin/parents*`, `/admin/parent/*`, `/admin/aprent/*`. Repoint or remove the `/admin/parent/…` links in `app/admin/group-training/page.tsx`, `app/admin/coach-sessions/ui/CoachSessionsClient.tsx`, `app/admin/coach-players/ui/CoachPlayersClient.tsx`. Rework `app/admin/private-sessions` (it creates app parents through `/api/admin/parents`).
- `app/players/ui/ParentAccountSettings.tsx`: drop the email/phone form (the API now refuses it) and show the CRM values read-only.
- Kid birthdays: display `coalesce(crm_players.birthday, player_details.birthdate)`. `/welcome` writes `player_details.birthdate` only when the CRM has none.
- Contacts #105 and #130 share an email or phone with a staff member. Logins by those identifiers are refused as ambiguous. At cutover, give David a staff login only, and fix #130 in the CRM before inviting that family.

## Outcome (2026-12-16)

Built on `crm-cutover` (local, unpushed): `2f19fc8..d5ce279`. All six tasks passed review. The final review verdict was "Ready to merge (with plan 3)".

What changed versus the tasks above:
- next-auth `pages.error = "/login"`, so Ambiguous/Expired land on the login form.
- `/welcome` shows "App access is off" with a sign-out button when the login is gone. Before, it looped against `/login` while the cookie was still fresh.
- Sessions store `authTime` and are revoked when `app_logins.invited_at` is later. A CRM resend or re-enable therefore ends older sessions.
- Every server-rendered `app/admin` page calls `requireStaffPage()`.
- The reset confirm claims attempts atomically and re-checks the parent's current email. Reset requests are capped at 3 per hour per parent.

Cutover checks this adds:
- Read-only: no `app_enabled` parent may share staff #4's email or phone. Contact #105 does share the email, so leave #105 off, or change its email, before inviting David as staff.
- Send the staff invites within 7 days before the deploy.
