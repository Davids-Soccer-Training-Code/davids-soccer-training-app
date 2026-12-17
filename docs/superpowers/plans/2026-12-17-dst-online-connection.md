# DST Online Connection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete Player Program families get a one-time code in the app, redeem it on DST Online to unlock the course, and the app then shows that player's course progress (page, dashboard, calendar, coach view).

**Architecture:** DST Online stores codes and app-player links in its own database and exposes a private partner API (`/api/partner/…`, shared bearer secret). The training app calls only that API, server side, cached 60 s, and folds the result into its existing program snapshot (`loadProgram`), so every page and the calendar get it in one place.

**Tech Stack:** Both apps are Next.js 16 app router + TypeScript + Neon serverless Postgres. DST Online tests: vitest (`tests/**/*.test.ts`). App tests: `tsx --test 'lib/**/*.test.ts'`.

Spec: `docs/superpowers/specs/2026-12-17-dst-online-connection-design.md` (training app repo).

## Global Constraints

- Repos: DST Online = `/Users/davidfales/dst-online` (live online.davidssoccertraining.com, local :3001). App = `/Users/davidfales/davids-private-training-app` (live app.davidssoccertraining.com, local :3000, branch `crm-cutover`).
- DST Online's AGENTS.md: its Next.js has breaking changes; read `node_modules/next/dist/docs/` for any API you're unsure of before using it.
- The two apps have different databases. The app's `DATABASE_URL` is the shared production DB: never write to it in this plan (no app migration is needed). Before running DST Online's `npm run migrate` or any DST Online write, ask David which database DST Online's local `.env` points at and get a yes.
- Course: The Complete Player Program only (`COMPLETE_PLAYER_PROGRAM_SLUG = "complete-player-program"` in DST Online). Eligible app players: active package type `complete_player_program`.
- Code format `CPP-XXXX-XXXX`, alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, 8 random chars (40 bits). Rate limit 10 redemption attempts per DST account per rolling hour.
- One active link per app player per course and one per DST account per course. Unlinking keeps the DST enrollment (course stays unlocked).
- Settings in both apps: `DST_PARTNER_SECRET` (same value); app also `DST_ONLINE_URL` (`http://localhost:3001` locally, `https://online.davidssoccertraining.com` in production).
- Partner API exposes only: masked email (`pa***@gmail.com`), link date, open code, completed lessons with dates and titles, next lesson, certificate serial/date/verify URL.
- App calls to DST Online: 4 s timeout, cached 60 s per player, failure → `null` and the UI says "Couldn't reach DST Online right now." Never breaks the page.
- Calendar: new event kind `online`, colour teal `#0f8b8d`, legend label "DST Online", title `DST Online · Lesson n`.
- Every commit ends with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## Part A — DST Online (`/Users/davidfales/dst-online`)

### Task 1: Code helpers (pure) + partner auth

**Files:**
- Create: `lib/access-codes.ts`, `lib/partner-auth.ts`
- Test: `tests/access-codes.test.ts`, `tests/partner-auth.test.ts`

**Interfaces (Produces):**
```ts
// lib/access-codes.ts (no "server-only": pure)
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function generateCode(random?: (n: number) => Uint8Array): string;     // "CPP7KQ4M9XA" normalised (no dashes)
export function normaliseCode(input: string): string | null;                    // null if not 8 valid chars after cleanup
export function formatCode(normalised: string): string;                         // "CPP-7KQ4-M9XA"
export function maskEmail(email: string): string;                               // "pa***@gmail.com"
export type RedemptionCheck =
  | { ok: true }
  | { ok: false; error: string };
export function checkRedemption(input: {
  attemptsLastHour: number;
  code: { appPlayerId: number } | null;                // open code found for this course
  accountLinkedPlayerId: number | null;                // this DST account's active link (any player)
  playerLinkedToOtherAccount: boolean;                 // the code's player already linked to another account
}): RedemptionCheck;
// lib/partner-auth.ts
export function partnerAuthError(header: string | null, secret: string | undefined): Response | null; // 503 if no secret, 401 if wrong, null if ok
```

- [ ] **Step 1: Failing tests** `tests/access-codes.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, checkRedemption, formatCode, generateCode, maskEmail, normaliseCode } from "@/lib/access-codes";

describe("codes", () => {
  it("generates CPP + 8 alphabet chars", () => {
    const c = generateCode();
    expect(c).toMatch(/^CPP[0-9A-HJKMNP-TV-Z]{8}$/);
    for (const ch of c.slice(3)) expect(CODE_ALPHABET).toContain(ch);
  });
  it("uses the random source", () => {
    expect(generateCode(() => new Uint8Array(8))).toBe("CPP00000000");
  });
  it("normalises what people type", () => {
    expect(normaliseCode("cpp-7kq4-m9xa")).toBe("CPP7KQ4M9XA");
    expect(normaliseCode(" 7KQ4 M9XA ")).toBe("CPP7KQ4M9XA");
    expect(normaliseCode("CPP-7KQ4-M9XO")).toBe("CPP7KQ4M9X0");   // O -> 0
    expect(normaliseCode("CPP-IKQ4-L9XA")).toBe("CPP1KQ419XA");          // I,L -> 1
    expect(normaliseCode("CPP-7KQ4")).toBeNull();
    expect(normaliseCode("CPP-7KQ4-M9XU")).toBeNull();            // U not in alphabet
    expect(normaliseCode("test")).toBeNull();
  });
  it("formats with dashes", () => {
    expect(formatCode("CPP7KQ4M9XA")).toBe("CPP-7KQ4-M9XA");
  });
  it("masks emails", () => {
    expect(maskEmail("parent@gmail.com")).toBe("pa***@gmail.com");
    expect(maskEmail("a@x.co")).toBe("a***@x.co");
  });
});

describe("checkRedemption", () => {
  const base = { attemptsLastHour: 0, code: { appPlayerId: 22 }, accountLinkedPlayerId: null, playerLinkedToOtherAccount: false };
  it("accepts a clean redemption", () => expect(checkRedemption(base)).toEqual({ ok: true }));
  it("rate limits at 10", () => expect(checkRedemption({ ...base, attemptsLastHour: 10 }).ok).toBe(false));
  it("rejects unknown codes", () => expect(checkRedemption({ ...base, code: null })).toEqual({ ok: false, error: "That access code is not valid." }));
  it("refuses a second player on one account", () =>
    expect(checkRedemption({ ...base, accountLinkedPlayerId: 23 })).toEqual({ ok: false, error: "This DST Online account is already connected to another player. Each player needs their own account." }));
  it("allows re-redeeming for the same player", () => expect(checkRedemption({ ...base, accountLinkedPlayerId: 22 })).toEqual({ ok: true }));
  it("refuses a player already linked elsewhere", () =>
    expect(checkRedemption({ ...base, playerLinkedToOtherAccount: true })).toEqual({ ok: false, error: "This player is already connected to another DST Online account. Ask your coach to unlink it." }));
});
```
`tests/partner-auth.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { partnerAuthError } from "@/lib/partner-auth";

describe("partnerAuthError", () => {
  it("503 when unconfigured", () => expect(partnerAuthError("Bearer x", undefined)?.status).toBe(503));
  it("401 when missing or wrong", () => {
    expect(partnerAuthError(null, "s3cret")?.status).toBe(401);
    expect(partnerAuthError("Bearer nope", "s3cret")?.status).toBe(401);
    expect(partnerAuthError("s3cret", "s3cret")?.status).toBe(401);
  });
  it("null when right", () => expect(partnerAuthError("Bearer s3cret", "s3cret")).toBeNull());
});
```
- [ ] **Step 2:** `npx vitest run tests/access-codes.test.ts tests/partner-auth.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement.**
```ts
// lib/access-codes.ts
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PREFIX = "CPP";

export function generateCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(8);
  let out = PREFIX;
  for (const b of bytes) out += CODE_ALPHABET[b & 31];
  return out;
}

export function normaliseCode(input: string): string | null {
  let s = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.startsWith(PREFIX)) s = s.slice(PREFIX.length);
  if (s.length !== 8) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return PREFIX + s;
}

export function formatCode(n: string): string {
  return `${n.slice(0, 3)}-${n.slice(3, 7)}-${n.slice(7, 11)}`;
}

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "***";
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

export type RedemptionCheck = { ok: true } | { ok: false; error: string };

export function checkRedemption(input: {
  attemptsLastHour: number;
  code: { appPlayerId: number } | null;
  accountLinkedPlayerId: number | null;
  playerLinkedToOtherAccount: boolean;
}): RedemptionCheck {
  if (input.attemptsLastHour >= 10) return { ok: false, error: "Too many tries. Wait an hour and try again." };
  if (!input.code) return { ok: false, error: "That access code is not valid." };
  if (input.accountLinkedPlayerId !== null && input.accountLinkedPlayerId !== input.code.appPlayerId)
    return { ok: false, error: "This DST Online account is already connected to another player. Each player needs their own account." };
  if (input.playerLinkedToOtherAccount)
    return { ok: false, error: "This player is already connected to another DST Online account. Ask your coach to unlink it." };
  return { ok: true };
}
```
```ts
// lib/partner-auth.ts
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
export function partnerAuthError(header: string | null, secret: string | undefined): Response | null {
  if (!secret) return new Response("Partner API is not configured.", { status: 503 });
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !safeEqual(token, secret)) return new Response("Unauthorized", { status: 401 });
  return null;
}
```
- [ ] **Step 4:** run the two test files → PASS; `npm test` → all pass.
- [ ] **Step 5:** Commit `Access codes and partner auth helpers (tested)`.

### Task 2: Migration 0019

**Files:** Create `migrations/0019_app_access_codes.sql` with exactly the SQL in the spec's "Migration" section (tables `dst_access_codes`, `dst_app_links`, `dst_code_attempts` and their indexes). Follow the header-comment style of `migrations/0018_lesson_progress.sql`; check `scripts/migrate.mjs` for how files run.

- [ ] **Step 1:** Write the file.
- [ ] **Step 2:** STOP. Ask the controller (who asks David) which database DST Online's `.env` points at and whether to run `npm run migrate` there. Only run it after a yes. Then verify the three tables exist with a read-only query.
- [ ] **Step 3:** Commit `Migration 0019: app access codes and links`.

### Task 3: Code/link data layer + course unlock

**Files:**
- Create: `lib/app-links.ts`
- Modify: `app/app/courses/[slug]/actions.ts` (`unlockProgramCourse`), and the copy in `app/ui/CourseActionPanel.tsx`, `app/app/settings/page.tsx`, `app/ui/SignupForm.tsx`, `app/ui/CompletePlayerCurriculum.tsx`, `app/app/courses/[slug]/page.tsx`, `app/app/courses/[slug]/lessons/[week]/page.tsx`, `app/app/page.tsx`, `app/page.tsx` where they describe where the code comes from.

**Interfaces (Produces, `lib/app-links.ts`, server-only):**
```ts
export async function programCourseId(): Promise<string | null>;
export async function ensureOpenCode(appPlayerId: number, courseId: string): Promise<{ linked: true } | { linked: false; code: string }>; // code formatted
export async function redeemCode(userId: string, courseId: string, rawCode: string): Promise<{ ok: true } | { ok: false; error: string }>;
export type PartnerPlayerState = {
  link: { email: string; linkedAt: string } | null;
  code: string | null;
  course: { title: string; url: string; totalLessons: number };
  lessons: { number: number; title: string; completedAt: string }[];
  nextLesson: { number: number; title: string } | null;
  certificate: { serial: string; issuedAt: string; url: string } | null;
};
export async function playerState(appPlayerId: number, courseId: string, origin: string): Promise<PartnerPlayerState>;
export async function unlinkPlayer(appPlayerId: number, courseId: string): Promise<void>;
```

- [ ] **Step 1: `ensureOpenCode`.** If an active link exists → `{ linked: true }`. Else select the open code; if none, insert `generateCode()` (on unique-violation of either index, retry up to 3 times, re-selecting the open code first). Return `formatCode(code)`.
- [ ] **Step 2: `redeemCode`.**
  - `const n = normaliseCode(rawCode)`; record the attempt first (`INSERT INTO dst_code_attempts (user_id) VALUES (...)`), then count attempts in the last hour.
  - If `n` is null, treat as `code: null`.
  - Load the open code (`code = n AND course_id AND redeemed_at IS NULL AND revoked_at IS NULL`), the account's active link for the course, and whether the code's player has an active link to another user.
  - `checkRedemption(...)`; on error return it.
  - Then one `sql.transaction([...])` (see `lib/enrollments.ts:140-160` for the house pattern; take `pg_advisory_xact_lock(hashtext('dst-link-' || app_player_id))` first): mark the code redeemed (`WHERE id AND redeemed_at IS NULL AND revoked_at IS NULL`), insert the link (skip if this account already has the same player linked), then the existing enrollment upsert (copy `unlockProgramCourse` SQL from `lib/enrollments.ts:223` into the transaction). If the code UPDATE affected 0 rows (lost a race), return "That access code is not valid."
- [ ] **Step 3: `playerState`.** Active link → join `dst_users` for email (mask with `maskEmail`); open code (formatted); completed lessons from `dst_lesson_progress` for the linked user (`completed_at` ISO), titles from `COMPLETE_PLAYER_CURRICULUM` (week number = lesson number); `nextLesson` = lowest of 1..12 not completed (null when all 12 done or no link); certificate = newest `dst_certificates` row for that user + course → `{ serial, issuedAt, url: origin + "/verify/" + serial }`. Course `url` = `origin + "/app/courses/complete-player-program"`, `totalLessons: 12`, title from `dst_courses`.
- [ ] **Step 4: `unlinkPlayer`.** `UPDATE dst_app_links SET unlinked_at = now() WHERE app_player_id AND course_id AND unlinked_at IS NULL`; `UPDATE dst_access_codes SET revoked_at = now() WHERE ... open`. Enrollment untouched.
- [ ] **Step 5: Course action.** In `unlockProgramCourse` (actions.ts), replace the env comparison (`COMPLETE_PLAYER_PROGRAM_ACCESS_CODE` / `"test"`) and the `saveProgramAccess` call with `const r = await redeemCode(userId, course.id, accessCode); if (!r.ok) return r;`. Keep the revalidatePath calls. Remove the now-unused import. Update user-facing copy: the code comes from the "DST Online" page in the DST app (app.davidssoccertraining.com), one code per player, each player needs their own DST Online account.
- [ ] **Step 6:** `npx tsc --noEmit`, `npm test`, `npm run build` (DST Online). Commit `Redeem one-time app codes on the course page`.

### Task 4: Partner API routes

**Files:** Create `app/api/partner/players/[appPlayerId]/route.ts` (GET), `app/api/partner/players/[appPlayerId]/code/route.ts` (POST), `app/api/partner/players/[appPlayerId]/link/route.ts` (DELETE). Add `DST_PARTNER_SECRET=` to `env.example`.

Each handler:
```ts
const err = partnerAuthError(req.headers.get("authorization"), process.env.DST_PARTNER_SECRET);
if (err) return err;
const { appPlayerId } = await ctx.params;
const id = Number(appPlayerId);
if (!Number.isInteger(id) || id <= 0) return new Response("Bad player id", { status: 400 });
const courseId = await programCourseId();
if (!courseId) return new Response("Course not found", { status: 404 });
```
- GET → `Response.json(await playerState(id, courseId, new URL(req.url).origin))` with `cache-control: no-store`.
- POST → `Response.json(await ensureOpenCode(id, courseId))`.
- DELETE → `await unlinkPlayer(id, courseId); return new Response(null, { status: 204 })`.
- Set `export const dynamic = "force-dynamic"`. Confirm `proxy.ts`'s matcher (`/app/:path*`) doesn't cover `/api/partner`.
- [ ] **Step 1:** Write routes. **Step 2:** tsc + build. **Step 3:** Commit `Partner API for the DST app`.

---

## Part B — Training app (`/Users/davidfales/davids-private-training-app`)

### Task 5: DST Online client + snapshot + calendar kind

**Files:**
- Create: `lib/dstOnline.ts` (server-only fetchers), `lib/dstOnlineParse.ts` (pure), `lib/dstOnlineParse.test.ts`
- Modify: `lib/program/data.ts` (snapshot gains `dst`), `lib/program/rules.ts` (`EventKind` + `buildCalendar`), `lib/program/rules.test.ts`, `app/ui/program/bits.tsx` (`KIND_TONE.online = "teal"`), `app/ui/program/Calendar.tsx` (legend + filter "DST Online" `#0f8b8d`), `app/ui/program/program.css` (`.dst .event.teal`, `.dst .pill.teal`, `.dst .teal-bg` + `html.dark` variants)

**Interfaces (Produces):**
```ts
// lib/dstOnlineParse.ts
export type DstState = {
  link: { email: string; linkedAt: string } | null;
  code: string | null;
  course: { title: string; url: string; totalLessons: number };
  lessons: { number: number; title: string; completedAt: string }[];
  nextLesson: { number: number; title: string } | null;
  certificate: { serial: string; issuedAt: string; url: string } | null;
};
export function parseDstState(json: unknown): DstState | null; // strict shape check; URLs must be https or http://localhost
// lib/dstOnline.ts
export async function getDstState(crmPlayerId: number): Promise<DstState | null>;
export async function ensureDstCode(crmPlayerId: number): Promise<void>;
export async function unlinkDst(crmPlayerId: number): Promise<boolean>;
// ProgramSnapshot gains:
dst: { status: "not_eligible" } | { status: "unreachable" } | { status: "ok"; state: DstState };
// rules.ts
export type EventKind = "session" | "test" | "report" | "film" | "online";
// CalendarInput gains: online: { number: number; title: string; date: string }[]   (date = Arizona YYYY-MM-DD)
```

- [ ] **Step 1: Failing tests.** `lib/dstOnlineParse.test.ts`: a full valid payload parses; missing `course`, a lesson with non-integer number, a `javascript:` certificate url, and a non-object all return `null`; `link: null` + `code: "CPP-7KQ4-M9XA"` parses. In `lib/program/rules.test.ts` add: `buildCalendar` with `online: [{ number: 3, title: "Weak foot", date: "2026-12-18" }]` yields an event `{ kind: "online", title: "DST Online · Lesson 3", fullTitle: "DST Online · Lesson 3: Weak foot", status: "Completed", date: "2026-12-18", time: null }` and it sorts after film on the same day (`KIND_ORDER.online = 4`).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
  - `parseDstState`: hand-written checks (no new dependency).
  - `lib/dstOnline.ts`:
    ```ts
    import "server-only";
    const base = () => process.env.DST_ONLINE_URL?.replace(/\/$/, "");
    async function call(path: string, init: RequestInit & { next?: { revalidate?: number; tags?: string[] } }) {
      const url = base(), secret = process.env.DST_PARTNER_SECRET;
      if (!url || !secret) return null;
      try {
        return await fetch(`${url}/api/partner${path}`, { ...init, headers: { authorization: `Bearer ${secret}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(4000) });
      } catch (e) { console.error("DST Online call failed", path, e); return null; }
    }
    export async function getDstState(id: number) {
      const res = await call(`/players/${id}`, { next: { revalidate: 60, tags: [`dst-${id}`] } });
      if (!res?.ok) return null;
      return parseDstState(await res.json().catch(() => null));
    }
    export async function ensureDstCode(id: number) { await call(`/players/${id}/code`, { method: "POST", cache: "no-store" }); }
    export async function unlinkDst(id: number) {
      const res = await call(`/players/${id}/link`, { method: "DELETE", cache: "no-store" });
      revalidateTag(`dst-${id}`); // from next/cache; check this Next version's signature
      return !!res?.ok;
    }
    ```
  - `loadProgram`: after `pkg` is known, if `pkg?.packageType !== "complete_player_program"` → `dst = { status: "not_eligible" }`. Else `let s = await getDstState(id)`; if `s && !s.link && !s.code` → `await ensureDstCode(id)`, `revalidateTag`, refetch once. `dst = s ? { status: "ok", state: s } : { status: "unreachable" }`. Pass `online` lessons to `buildCalendar` with `date` = Arizona date of `completedAt` (format with `Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" })`).
  - `buildCalendar`: emit the `online` events as in the test.
  - UI kit: teal tone in bits, Calendar legend + filter entry, CSS (`.dst .event.teal{background:#dcf3f3;color:#0b6f71}` and dark `#0f2a2b`/`#7fd6d8`; `.dst .pill.teal` likewise; `--teal:#0f8b8d;--teal-bg:#e3f5f5` vars with dark values).
- [ ] **Step 4:** `npm test` → PASS; `npx tsc --noEmit`.
- [ ] **Step 5:** Add `DST_ONLINE_URL` and `DST_PARTNER_SECRET` to the app's env example/README if one exists. Commit `DST Online client, snapshot and calendar lessons`.

### Task 6: Player DST Online page, sidebar button, dashboard + settings

**Files:**
- Create: `app/player/[playerId]/online/page.tsx`, `app/player/[playerId]/online/ui/CodeCard.tsx` (client: copy button, "Check connection" → `router.refresh()`)
- Modify: `app/player/[playerId]/ui/PlayerSidebar.tsx` (DST Online → internal button-style link to `/online`, active state like other items; remove `ONLINE_URL` external links in desktop + drawer), `app/player/[playerId]/page.tsx` (DST card), `app/player/[playerId]/settings/page.tsx` (DST row → internal link)

- [ ] **Step 1: Page** (server; `requirePlayerPage` + `loadProgramFor`), `PageTop("DST Online", "Your at-home course for The Complete Player Program.")`, then by `snap.dst`:
  - `not_eligible`: card "The DST Online course comes with The Complete Player Program." + external link to `${DST_ONLINE_URL}` ("Visit DST Online", `target=_blank rel="noopener noreferrer"`).
  - `unreachable`: card "Couldn't reach DST Online right now. Try again in a minute." + Check connection.
  - `ok`, not linked: `CodeCard` with the code (large monospace, Copy), steps:
    1. "Sign in to DST Online" → `${url}/login?callbackUrl=${encodeURIComponent("/app/courses/complete-player-program")}` and "Create a DST Online account" → `${url}/signup?callbackUrl=…` (both `target=_blank rel="noopener noreferrer"`), note "Each player needs their own DST Online account."
    2. "Enter the code on the course page, then come back and press Check connection."
  - `ok`, linked: "Connected to {email} · since {date}", a 12-tile grid (reuse `.credits`/`.credit` classes: done = check + date tooltip, next = `next`, rest numbered), "Next: Lesson n — title" or "All 12 lessons done", certificate card when present ("View certificate" → `certificate.url`, new tab), "Open course" → `course.url`.
  - Base URL for links comes from `process.env.DST_ONLINE_URL` (server), passed as a prop.
- [ ] **Step 2: Sidebar** — the DST Online item becomes `<Link href={`${base}/online`}>` styled as a button (filled outline, distinct from the nav list: e.g. emerald border + `GraduationCap` icon), active when on `/online`. Same in the mobile drawer. Remove the `ONLINE_URL` constant.
- [ ] **Step 3: Dashboard card** — linked: "Lesson {done} of 12" + next lesson + "Open DST Online" (internal `/online`); not linked + eligible: "Get your DST Online code" → `/online`; not eligible: keep the current short copy but link internally to `/online`; unreachable: short error line.
- [ ] **Step 4: Settings** — the DST Online row's button links to `/player/{id}/online`.
- [ ] **Step 5:** `npx tsc --noEmit && npm test && npm run build`; eslint on changed files. Commit `Player DST Online page with code and course progress`.

### Task 7: Coach view + unlink

**Files:**
- Create: `app/api/admin/players/[playerId]/dst-link/route.ts` (DELETE → `assertAdmin`, `parseCrmPlayerId`, `loadPlayer` 404, `unlinkDst(id)`; 204 or 502 "DST Online didn't respond")
- Modify: `app/admin/player/[playerId]/ui/OverviewTab.tsx` (DST Online card)

- [ ] **Step 1: Route** as above (`export const dynamic = "force-dynamic"`).
- [ ] **Step 2: Overview card** from `snapshot.dst`: not eligible → "Not on The Complete Player Program."; unreachable → error line; ok + code → "Code: CPP-…" with Copy; ok + linked → email, linked date, "Lesson n of 12", last activity, certificate link, and an "Unlink" button (`window.confirm("Unlink this DST Online account? The course stays unlocked on it, and a new code appears for this player.")` → `adminFetch(DELETE)` → `router.refresh()`; inline error on failure).
- [ ] **Step 3:** tsc + tests + build. Commit `Coach view of DST Online progress, with unlink`.

### Task 8: End-to-end check (local)

- [ ] **Step 1:** Set `DST_PARTNER_SECRET` to the same random value in both local `.env` files (generate with `openssl rand -hex 32`; never print it in chat), `DST_ONLINE_URL=http://localhost:3001` in the app. Ask David first; restart both dev servers (app :3000 via preview "Next.js Dev"; DST Online :3001).
- [ ] **Step 2 (read-only):** `curl` the partner GET without/with a wrong secret → 401; app page for a non-program player → "comes with The Complete Player Program".
- [ ] **Step 3 (writes on DST Online's DB only, after David's yes):** pick a program player (or ask David for a test player with a `complete_player_program` package; none may exist yet — then test the code path by temporarily calling the partner API directly with a test player id, and delete the test rows by id afterwards). Get a code in the app, sign up on DST Online with a test account (David signs in/creates it), redeem, complete lesson 1, press Check connection → lesson 1 on the page, dashboard, calendar and admin Overview. Unlink from admin → new code appears. Record created ids and clean them up.
- [ ] **Step 4:** Report results; ask before pushing/deploying (both apps need `DST_PARTNER_SECRET` and the app needs `DST_ONLINE_URL` in Vercel, and DST Online's migration 0019 on its production DB).
