# DST Online General Connect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any app player can connect to a DST Online account with a button, and the app then lists every course they have (with progress where tracked) plus the other published courses.

**Architecture:** DST Online gains one-time connect tokens (hashed, 30 min, single use) created over the private partner API, a public `/connect/[token]` page where the signed-in family confirms, and a course list in the partner state. Links stop belonging to a course. The app drops codes, adds a Connect button that redirects to the token URL, asks DST Online to unlock the program course for program players, and renders the course list.

**Tech Stack:** Next.js 16 app router (both repos; read `node_modules/next/dist/docs/` before using an API you are unsure of), React 19, TypeScript, Neon serverless Postgres (`sql` tagged templates, `sql.transaction([...])`), NextAuth v4 on DST Online, vitest (DST Online), node:test via `tsx --test` (app).

Spec: `docs/superpowers/specs/2026-12-17-dst-online-general-connect-design.md` (app repo).

## Global Constraints

- Two repos: DST Online at `/Users/davidfales/dst-online` (branch `main`), app at `/Users/davidfales/davids-private-training-app` (branch `crm-cutover`). Each task names its repo; run commands from that repo's root.
- **Both repos use the LIVE production database.** Never run a migration (`npm run migrate`) and never write rows from tests or scripts. DST Online unit tests mock `@/lib/app-links`/use pure modules only. The migration in Task 1 is only written, not run.
- Never print `DST_PARTNER_SECRET` or any `.env*` value.
- Connect tokens: 32 random bytes as base64url (43 chars), stored only as SHA-256 hex, expire 30 minutes after creation, single use, bound to one app player.
- One active link per app player and one per DST account (any course). Only the coach unlinks. Course access is kept forever.
- The redirect back to the app uses DST Online's `APP_BASE_URL` env var only (default `https://app.davidssoccertraining.com`), never a value from the request.
- The app only redirects a browser to a connect URL whose origin equals the configured `DST_ONLINE_URL` origin.
- Existing partner state fields (`link`, `code`, `course`, `lessons`, `nextLesson`, `certificate`, `outline`) stay in the response unchanged in shape.
- Course status mapping: enrollment `in_progress` → `active`, `completed` → `completed`, `dropped` or none → `available`. Only the Complete Player course (`slug === "complete-player-program"`) tracks lessons; every other course has `lessonsDone: null`.
- Copy: no em dashes in user-facing text. Plain words.
- Commit trailer on every commit: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests: DST Online `npx vitest run`; app `npm test` (prints `ℹ pass N` / `ℹ fail N`). Typecheck `npx tsc --noEmit` and lint the touched files with `npx eslint <files>` in each repo.

---

### Task 1 (DST Online): migration file and token helpers

**Files:**
- Create: `migrations/0020_connect_tokens.sql`
- Create: `lib/connect-tokens.ts`
- Test: `tests/connect-tokens.test.ts`

**Interfaces:**
- Produces: `generateConnectToken(): string`, `hashConnectToken(token: string): string`, `looksLikeConnectToken(raw: string): boolean`, `tokenProblem(row: { expiresAt: Date; usedAt: Date | null } | null, now: Date): "missing" | "used" | "expired" | null`, `CONNECT_TOKEN_TTL_MINUTES = 30`.

- [ ] **Step 1: Write the migration file (do not run it)**

```sql
-- 0020: connect any app player to a DST Online account with a one-time link.
-- A link is now per player, not per course.

CREATE TABLE IF NOT EXISTS dst_connect_tokens (
  token_hash      TEXT PRIMARY KEY,
  app_player_id   INTEGER NOT NULL,
  first_name      TEXT NOT NULL DEFAULT '',
  program         BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  used_by_user_id UUID REFERENCES dst_users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dst_connect_tokens_player_idx
  ON dst_connect_tokens (app_player_id);

ALTER TABLE dst_app_links ALTER COLUMN course_id DROP NOT NULL;

DROP INDEX IF EXISTS dst_app_links_player_uidx;
DROP INDEX IF EXISTS dst_app_links_user_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS dst_app_links_player_active_uidx
  ON dst_app_links (app_player_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dst_app_links_user_active_uidx
  ON dst_app_links (user_id) WHERE unlinked_at IS NULL;
```

- [ ] **Step 2: Write the failing test** `tests/connect-tokens.test.ts`

```ts
import { describe, expect, it } from "vitest";

import {
  CONNECT_TOKEN_TTL_MINUTES,
  generateConnectToken,
  hashConnectToken,
  looksLikeConnectToken,
  tokenProblem,
} from "@/lib/connect-tokens";

describe("connect tokens", () => {
  it("generates 43-char base64url tokens that differ", () => {
    const a = generateConnectToken();
    const b = generateConnectToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(looksLikeConnectToken(a)).toBe(true);
  });
  it("rejects malformed tokens", () => {
    for (const bad of ["", "abc", "a".repeat(44), "a".repeat(42) + "!"]) {
      expect(looksLikeConnectToken(bad)).toBe(false);
    }
  });
  it("hashes to stable sha256 hex, never the token itself", () => {
    const t = generateConnectToken();
    expect(hashConnectToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashConnectToken(t)).toBe(hashConnectToken(t));
    expect(hashConnectToken(t)).not.toContain(t);
  });
  it("ttl is 30 minutes", () => {
    expect(CONNECT_TOKEN_TTL_MINUTES).toBe(30);
  });
  it("tokenProblem covers missing, used, expired and valid", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const later = new Date("2026-12-17T12:10:00Z");
    const earlier = new Date("2026-12-17T11:59:59Z");
    expect(tokenProblem(null, now)).toBe("missing");
    expect(tokenProblem({ expiresAt: later, usedAt: earlier }, now)).toBe("used");
    expect(tokenProblem({ expiresAt: earlier, usedAt: null }, now)).toBe("expired");
    expect(tokenProblem({ expiresAt: now, usedAt: null }, now)).toBe("expired");
    expect(tokenProblem({ expiresAt: later, usedAt: null }, now)).toBe(null);
  });
});
```

- [ ] **Step 3: Run it and see it fail**

Run: `npx vitest run tests/connect-tokens.test.ts` → FAIL, cannot resolve `@/lib/connect-tokens`.

- [ ] **Step 4: Implement** `lib/connect-tokens.ts`

```ts
import { createHash, randomBytes } from "node:crypto";

/** How long a connect link from the app stays usable. */
export const CONNECT_TOKEN_TTL_MINUTES = 30;

/** 256 random bits, URL-safe. Only its hash is ever stored. */
export function generateConnectToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashConnectToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cheap shape check before touching the database. */
export function looksLikeConnectToken(raw: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(raw);
}

export type TokenProblem = "missing" | "used" | "expired" | null;

export function tokenProblem(
  row: { expiresAt: Date; usedAt: Date | null } | null,
  now: Date
): TokenProblem {
  if (!row) return "missing";
  if (row.usedAt) return "used";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  return null;
}
```

- [ ] **Step 5: Run the tests, typecheck, commit**

Run: `npx vitest run tests/connect-tokens.test.ts` → PASS. `npx tsc --noEmit` → clean.

```bash
git add migrations/0020_connect_tokens.sql lib/connect-tokens.ts tests/connect-tokens.test.ts
git commit -m "Connect tokens: migration file and token helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2 (DST Online): per-player links and the course list

**Files:**
- Create: `lib/partner-courses.ts`
- Test: `tests/partner-courses.test.ts`
- Modify: `lib/app-links.ts` (every `dst_app_links` query; `playerState`; `hasActiveLink`; `unlinkPlayer`)
- Modify: `app/app/courses/[slug]/page.tsx:56` (`hasActiveLink` call)

**Interfaces:**
- Produces: `type PartnerCourse = { slug: string; title: string; summary: string; category: string; lessonCount: number; isFree: boolean; priceCents: number; url: string; status: "active" | "completed" | "available"; lessonsDone: number | null; lastActivity: string | null }`; `buildCourseList(catalog: CatalogRow[], enrollments: EnrollmentRow[], progress: ProgressRow[], base: string): PartnerCourse[]`; `PartnerPlayerState.courses: PartnerCourse[]`; `hasActiveLink(userId: string): Promise<boolean>` (course argument removed); `unlinkPlayer(appPlayerId: number, courseId: string)` (same signature; link update no longer filters by course).

- [ ] **Step 1: Write the failing test** `tests/partner-courses.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { buildCourseList, type CatalogRow } from "@/lib/partner-courses";

const cat = (slug: string, extra: Partial<CatalogRow> = {}): CatalogRow => ({
  id: `id-${slug}`, slug, title: slug.toUpperCase(), summary: `${slug} summary`, category: "technical",
  lessonCount: 12, isFree: false, priceCents: 2000, ...extra,
});

describe("buildCourseList", () => {
  const catalog = [cat("a"), cat("complete-player-program", { priceCents: 0 }), cat("b", { isFree: true, priceCents: 0 }), cat("c")];

  it("all available when there is no enrollment", () => {
    const list = buildCourseList(catalog, [], [], "https://x.test/");
    expect(list.map((c) => [c.slug, c.status])).toEqual([
      ["a", "available"], ["complete-player-program", "available"], ["b", "available"], ["c", "available"],
    ]);
    expect(list[0].url).toBe("https://x.test/app/courses/a");
    expect(list[1].lessonsDone).toBe(0);
    expect(list[0].lessonsDone).toBe(null);
  });

  it("orders active, then completed, then available, keeping catalogue order inside each", () => {
    const list = buildCourseList(
      catalog,
      [
        { courseId: "id-c", status: "completed" },
        { courseId: "id-complete-player-program", status: "in_progress" },
        { courseId: "id-a", status: "dropped" },
      ],
      [{ courseId: "id-complete-player-program", done: 3, last: "2026-12-10T18:00:00Z" }],
      "https://x.test"
    );
    expect(list.map((c) => [c.slug, c.status])).toEqual([
      ["complete-player-program", "active"], ["c", "completed"], ["a", "available"], ["b", "available"],
    ]);
    expect(list[0].lessonsDone).toBe(3);
    expect(list[0].lastActivity).toBe("2026-12-10T18:00:00Z");
    expect(list[1].lessonsDone).toBe(null);
    expect(list[1].lastActivity).toBe(null);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/partner-courses.test.ts` → FAIL, cannot resolve module.

- [ ] **Step 3: Implement** `lib/partner-courses.ts`

```ts
import { COMPLETE_PLAYER_PROGRAM_SLUG } from "@/lib/complete-player-program";

export type CatalogRow = {
  id: string; slug: string; title: string; summary: string; category: string;
  lessonCount: number; isFree: boolean; priceCents: number;
};
export type EnrollmentRow = { courseId: string; status: string };
export type ProgressRow = { courseId: string; done: number; last: string | null };

export type PartnerCourse = {
  slug: string; title: string; summary: string; category: string; lessonCount: number;
  isFree: boolean; priceCents: number; url: string;
  status: "active" | "completed" | "available";
  /** null when the course does not track lessons (only the Complete Player course does). */
  lessonsDone: number | null;
  lastActivity: string | null;
};

const RANK = { active: 0, completed: 1, available: 2 } as const;

/** Published catalogue (in catalogue order) merged with one account's enrollments and lesson progress. */
export function buildCourseList(
  catalog: CatalogRow[],
  enrollments: EnrollmentRow[],
  progress: ProgressRow[],
  base: string
): PartnerCourse[] {
  const root = base.replace(/\/+$/, "");
  const statusBy = new Map(enrollments.map((e) => [e.courseId, e.status]));
  const progressBy = new Map(progress.map((p) => [p.courseId, p]));
  const list = catalog.map((c, i) => {
    const s = statusBy.get(c.id);
    const status: PartnerCourse["status"] =
      s === "in_progress" ? "active" : s === "completed" ? "completed" : "available";
    const tracked = c.slug === COMPLETE_PLAYER_PROGRAM_SLUG;
    const p = progressBy.get(c.id);
    return {
      i,
      course: {
        slug: c.slug, title: c.title, summary: c.summary, category: c.category,
        lessonCount: c.lessonCount, isFree: c.isFree, priceCents: c.priceCents,
        url: `${root}/app/courses/${c.slug}`,
        status,
        lessonsDone: tracked ? (p?.done ?? 0) : null,
        lastActivity: tracked ? (p?.last ?? null) : null,
      } satisfies PartnerCourse,
    };
  });
  list.sort((a, b) => RANK[a.course.status] - RANK[b.course.status] || a.i - b.i);
  return list.map((x) => x.course);
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `npx vitest run tests/partner-courses.test.ts` → PASS.

- [ ] **Step 5: Make links per player in `lib/app-links.ts`**

In every query on `dst_app_links`, delete the `AND course_id = ${courseId}` / `AND l.course_id = ${courseId}` condition. Concretely:
- `ensureOpenCode`: the first `SELECT 1 FROM dst_app_links ...`, the `NOT EXISTS (SELECT 1 FROM dst_app_links ...)` inside the insert, and the `nowLinked` select.
- `redeemCode`: `accountRows`, the `other` select, the `NOT EXISTS (SELECT 1 FROM dst_app_links ...)` in the link insert, the `already` select, and the `again` select in the catch. The link INSERT itself still writes `course_id = ${courseId}`.
- `playerState`: the `linkRows` query.
- `unlinkPlayer`: the `UPDATE dst_app_links` in the `ended` CTE (the `dst_access_codes` revoke keeps its `course_id` filter).
- `hasActiveLink`: change to

```ts
/** True when this account has a live app link (any course). */
export async function hasActiveLink(userId: string): Promise<boolean> {
  const rows = (await sql`
    SELECT 1 FROM dst_app_links WHERE user_id = ${userId} AND unlinked_at IS NULL LIMIT 1
  `) as unknown as unknown[];
  return rows.length > 0;
}
```

and in `app/app/courses/[slug]/page.tsx` change `hasActiveLink(userId, course.id)` to `hasActiveLink(userId)`.

- [ ] **Step 6: Add `courses` to `playerState`**

Add imports at the top of `lib/app-links.ts`:

```ts
import { buildCourseList, type PartnerCourse } from "@/lib/partner-courses";
```

Add to `PartnerPlayerState`: `courses: PartnerCourse[];`

Add this helper above `playerState`:

```ts
async function courseList(userId: string | null, base: string): Promise<PartnerCourse[]> {
  const catalog = (await sql`
    SELECT id, slug, title, summary, category, lesson_count, is_free, price_cents
    FROM dst_courses WHERE is_published ORDER BY sort_order, title
  `) as unknown as Array<{
    id: string; slug: string; title: string; summary: string; category: string;
    lesson_count: number; is_free: boolean; price_cents: number;
  }>;
  const rows = catalog.map((c) => ({
    id: c.id, slug: c.slug, title: c.title, summary: c.summary, category: c.category,
    lessonCount: c.lesson_count, isFree: c.is_free, priceCents: c.price_cents,
  }));
  if (!userId) return buildCourseList(rows, [], [], base);
  const enrollments = (await sql`
    SELECT course_id, status FROM dst_enrollments WHERE user_id = ${userId}
  `) as unknown as Array<{ course_id: string; status: string }>;
  const progress = (await sql`
    SELECT course_id, count(*)::int AS done,
           to_char(max(completed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last
    FROM dst_lesson_progress WHERE user_id = ${userId} GROUP BY course_id
  `) as unknown as Array<{ course_id: string; done: number; last: string | null }>;
  return buildCourseList(
    rows,
    enrollments.map((e) => ({ courseId: e.course_id, status: e.status })),
    progress.map((p) => ({ courseId: p.course_id, done: p.done, last: p.last })),
    base
  );
}
```

In `playerState`, the not-linked return gets `courses: await courseList(null, base),` and the linked return gets `courses: await courseList(link.user_id, base),`.

- [ ] **Step 7: Fix the route test mock and run everything**

In `tests/partner-routes.test.ts` nothing changes yet (the mock returns a stub state). Run: `npx vitest run` → all PASS. `npx tsc --noEmit` → clean. `npx eslint lib app/app/courses tests` → clean.

- [ ] **Step 8: Commit**

```bash
git add lib/partner-courses.ts tests/partner-courses.test.ts lib/app-links.ts "app/app/courses/[slug]/page.tsx"
git commit -m "Partner state: per-player links and the full course list

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3 (DST Online): partner endpoints `connect` and `program`

**Files:**
- Modify: `lib/app-links.ts` (add `createConnectToken`, `grantProgram`)
- Modify: `lib/partner-route.ts` (export `publicBase`)
- Modify: `app/api/partner/players/[appPlayerId]/route.ts` (use shared `publicBase`)
- Create: `app/api/partner/players/[appPlayerId]/connect/route.ts`
- Create: `app/api/partner/players/[appPlayerId]/program/route.ts`
- Test: `tests/partner-routes.test.ts` (extend)

**Interfaces:**
- Consumes: `generateConnectToken`, `hashConnectToken`, `CONNECT_TOKEN_TTL_MINUTES` (Task 1); `playerState` (Task 2).
- Produces: `createConnectToken(appPlayerId: number, firstName: string, program: boolean): Promise<{ linked: true } | { linked: false; token: string }>`; `grantProgram(appPlayerId: number, courseId: string): Promise<boolean>`; `publicBase(req: Request): string`; HTTP `POST /api/partner/players/{id}/connect` body `{ firstName: string; program: boolean }` → 200 `{ url }` | 409 | 400; HTTP `POST /api/partner/players/{id}/program` → 200 partner state | 404.

- [ ] **Step 1: Write the failing route tests** — append to `tests/partner-routes.test.ts`, and extend the `vi.mock("@/lib/app-links", ...)` object at the top with `createConnectToken: vi.fn(), grantProgram: vi.fn(),`. Add imports:

```ts
import { POST as CONNECT } from "@/app/api/partner/players/[appPlayerId]/connect/route";
import { POST as PROGRAM } from "@/app/api/partner/players/[appPlayerId]/program/route";
```

Tests:

```ts
const post = (body: unknown, auth = "Bearer s3cret") =>
  new Request("http://x.test/api/partner/players/1/connect", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("partner POST connect route", () => {
  beforeEach(() => {
    process.env.DST_PARTNER_SECRET = "s3cret";
    vi.clearAllMocks();
  });
  it("401 without the secret", async () => {
    expect((await CONNECT(post({ firstName: "A", program: false }, ""), ctx("1"))).status).toBe(401);
  });
  it("400 for a bad body", async () => {
    expect((await CONNECT(post("not json"), ctx("1"))).status).toBe(400);
    expect((await CONNECT(post({ firstName: 3, program: false }), ctx("1"))).status).toBe(400);
    expect((await CONNECT(post({ firstName: "A", program: "yes" }), ctx("1"))).status).toBe(400);
  });
  it("returns the connect url on the configured site", async () => {
    vi.mocked(links.createConnectToken).mockResolvedValueOnce({ linked: false, token: "tok" });
    process.env.NEXT_PUBLIC_SITE_URL = "https://online.example.com/";
    try {
      const res = await CONNECT(post({ firstName: "  Bryelle  ", program: true }), ctx("7"));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ url: "https://online.example.com/connect/tok" });
      expect(links.createConnectToken).toHaveBeenCalledWith(7, "Bryelle", true);
    } finally {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    }
  });
  it("trims long names to 60 characters", async () => {
    vi.mocked(links.createConnectToken).mockResolvedValueOnce({ linked: false, token: "tok" });
    await CONNECT(post({ firstName: "x".repeat(80), program: false }), ctx("7"));
    expect(links.createConnectToken).toHaveBeenCalledWith(7, "x".repeat(60), false);
  });
  it("409 when already linked", async () => {
    vi.mocked(links.createConnectToken).mockResolvedValueOnce({ linked: true });
    expect((await CONNECT(post({ firstName: "A", program: false }), ctx("7"))).status).toBe(409);
  });
});

describe("partner POST program route", () => {
  beforeEach(() => {
    process.env.DST_PARTNER_SECRET = "s3cret";
    vi.clearAllMocks();
  });
  it("404 when the player is not linked", async () => {
    vi.mocked(links.grantProgram).mockResolvedValueOnce(false);
    const res = await PROGRAM(req("Bearer s3cret"), ctx("7"));
    expect(res.status).toBe(404);
    expect(links.grantProgram).toHaveBeenCalledWith(7, "course-1");
  });
  it("200 with fresh state when granted", async () => {
    vi.mocked(links.grantProgram).mockResolvedValueOnce(true);
    const res = await PROGRAM(req("Bearer s3cret"), ctx("7"));
    expect(res.status).toBe(200);
    expect(links.playerState).toHaveBeenCalledWith(7, "course-1", "http://x.test");
  });
});
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run tests/partner-routes.test.ts` → FAIL (routes missing).

- [ ] **Step 3: Export `publicBase` from `lib/partner-route.ts`** (move it out of the GET route file, delete the local copy there and import it):

```ts
/** Public URLs come from the configured site, not whatever Host the request carried. */
export function publicBase(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return (configured || new URL(req.url).origin).replace(/\/+$/, "");
}
```

- [ ] **Step 4: Add the lib functions to `lib/app-links.ts`**

```ts
import {
  CONNECT_TOKEN_TTL_MINUTES,
  generateConnectToken,
  hashConnectToken,
} from "@/lib/connect-tokens";

/** A one-time connect link for this player, replacing any unused one. linked: true if already connected. */
export async function createConnectToken(
  appPlayerId: number,
  firstName: string,
  program: boolean
): Promise<{ linked: true } | { linked: false; token: string }> {
  const token = generateConnectToken();
  const hash = hashConnectToken(token);
  const results = await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext('dst-link-' || ${appPlayerId}::text))`,
    sql`SELECT 1 AS linked FROM dst_app_links WHERE app_player_id = ${appPlayerId} AND unlinked_at IS NULL LIMIT 1`,
    sql`
      DELETE FROM dst_connect_tokens
      WHERE app_player_id = ${appPlayerId} AND used_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM dst_app_links WHERE app_player_id = ${appPlayerId} AND unlinked_at IS NULL)
    `,
    sql`
      INSERT INTO dst_connect_tokens (token_hash, app_player_id, first_name, program, expires_at)
      SELECT ${hash}, ${appPlayerId}, ${firstName}, ${program},
             now() + make_interval(mins => ${CONNECT_TOKEN_TTL_MINUTES})
      WHERE NOT EXISTS (SELECT 1 FROM dst_app_links WHERE app_player_id = ${appPlayerId} AND unlinked_at IS NULL)
    `,
  ]);
  const linked = results[1] as unknown as unknown[];
  if (linked.length > 0) return { linked: true };
  return { linked: false, token };
}

/** Unlocks the program course for the linked account. false when the player is not linked. */
export async function grantProgram(appPlayerId: number, courseId: string): Promise<boolean> {
  const rows = (await sql`
    WITH l AS (
      SELECT user_id FROM dst_app_links WHERE app_player_id = ${appPlayerId} AND unlinked_at IS NULL LIMIT 1
    ), ins AS (
      INSERT INTO dst_enrollments (user_id, course_id, access_type)
      SELECT user_id, ${courseId}, 'program' FROM l
      ON CONFLICT (user_id, course_id) DO UPDATE SET
        access_type = CASE WHEN dst_enrollments.status = 'dropped' THEN 'program' ELSE dst_enrollments.access_type END,
        status = CASE WHEN dst_enrollments.status = 'dropped' THEN 'in_progress' ELSE dst_enrollments.status END,
        dropped_at = NULL
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM l)::int AS linked
  `) as unknown as Array<{ linked: number }>;
  return (rows[0]?.linked ?? 0) > 0;
}
```

- [ ] **Step 5: Create the routes**

`app/api/partner/players/[appPlayerId]/connect/route.ts`:

```ts
import { createConnectToken } from "@/lib/app-links";
import { publicBase, withPartnerPlayer } from "@/lib/partner-route";

export const dynamic = "force-dynamic";

type Body = { firstName: string; program: boolean };

function parseBody(v: unknown): Body | null {
  if (typeof v !== "object" || v === null) return null;
  const { firstName, program } = v as Record<string, unknown>;
  if (typeof firstName !== "string" || typeof program !== "boolean") return null;
  return { firstName: firstName.trim().slice(0, 60), program };
}

export function POST(req: Request, ctx: { params: Promise<{ appPlayerId: string }> }) {
  return withPartnerPlayer(req, ctx, async (id) => {
    const body = parseBody(await req.json().catch(() => null));
    if (!body) return new Response("Bad request", { status: 400 });
    const r = await createConnectToken(id, body.firstName, body.program);
    if (r.linked) return new Response("Already connected", { status: 409 });
    return Response.json(
      { url: `${publicBase(req)}/connect/${r.token}` },
      { headers: { "cache-control": "no-store" } }
    );
  });
}
```

`app/api/partner/players/[appPlayerId]/program/route.ts`:

```ts
import { grantProgram, playerState } from "@/lib/app-links";
import { publicBase, withPartnerPlayer } from "@/lib/partner-route";

export const dynamic = "force-dynamic";

export function POST(req: Request, ctx: { params: Promise<{ appPlayerId: string }> }) {
  return withPartnerPlayer(req, ctx, async (id, courseId) => {
    if (!(await grantProgram(id, courseId))) return new Response("Not connected", { status: 404 });
    return Response.json(await playerState(id, courseId, publicBase(req)), {
      headers: { "cache-control": "no-store" },
    });
  });
}
```

- [ ] **Step 6: Run tests, typecheck, lint, commit**

Run: `npx vitest run` → PASS. `npx tsc --noEmit`, `npx eslint lib app/api tests` → clean.

```bash
git add lib/app-links.ts lib/partner-route.ts app/api/partner tests/partner-routes.test.ts
git commit -m "Partner API: connect links and program unlock

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4 (DST Online): the `/connect/[token]` page

**Files:**
- Modify: `lib/app-links.ts` (add `previewConnectToken`, `connectWithToken`)
- Create: `lib/app-base.ts`
- Create: `app/connect/[token]/page.tsx`
- Create: `app/connect/[token]/actions.ts`
- Create: `app/connect/[token]/ConnectConfirm.tsx`
- Modify: `.env.example` (add `APP_BASE_URL`)
- Modify: `.env.local` (add `APP_BASE_URL=http://localhost:3000`; never print the file)
- Test: `tests/app-base.test.ts`

**Interfaces:**
- Consumes: `hashConnectToken`, `looksLikeConnectToken`, `tokenProblem` (Task 1); `programCourseId`, `maskEmail` (existing).
- Produces: `appBaseUrl(): string`; `previewConnectToken(token: string): Promise<{ problem: TokenProblem; firstName: string }>`; `connectWithToken(userId: string, token: string): Promise<{ ok: true; appPlayerId: number } | { ok: false; error: string }>`; server action `confirmConnect(token: string, _prev: { error: string } | null): Promise<{ error: string } | null>` (redirects on success).

- [ ] **Step 1: Write the failing test** `tests/app-base.test.ts`

```ts
import { afterEach, describe, expect, it } from "vitest";

import { appBaseUrl } from "@/lib/app-base";

describe("appBaseUrl", () => {
  afterEach(() => {
    delete process.env.APP_BASE_URL;
  });
  it("defaults to the production app", () => {
    expect(appBaseUrl()).toBe("https://app.davidssoccertraining.com");
  });
  it("uses APP_BASE_URL without a trailing slash", () => {
    process.env.APP_BASE_URL = " http://localhost:3000/ ";
    expect(appBaseUrl()).toBe("http://localhost:3000");
  });
});
```

Run `npx vitest run tests/app-base.test.ts` → FAIL.

- [ ] **Step 2: Implement** `lib/app-base.ts`

```ts
/** Where the DST app lives. From config only: never from a request. */
export function appBaseUrl(): string {
  const v = process.env.APP_BASE_URL?.trim();
  return (v || "https://app.davidssoccertraining.com").replace(/\/+$/, "");
}
```

Run the test → PASS. Add to `.env.example`:

```
# Where families return after connecting their DST app profile.
APP_BASE_URL=https://app.davidssoccertraining.com
```

Append `APP_BASE_URL=http://localhost:3000` to `.env.local` with `printf '\nAPP_BASE_URL=http://localhost:3000\n' >> .env.local` (only if `grep -q '^APP_BASE_URL=' .env.local` fails).

- [ ] **Step 3: Add the lib functions to `lib/app-links.ts`**

```ts
import { looksLikeConnectToken, tokenProblem, type TokenProblem } from "@/lib/connect-tokens";

const ACCOUNT_TAKEN =
  "This DST Online account is already connected to another player. Each player needs their own account.";
const PLAYER_TAKEN = "This player is already connected to a DST Online account.";
const LINK_GONE = "This connect link has expired. Go back to the DST app and press Connect again.";

async function tokenRow(token: string) {
  if (!looksLikeConnectToken(token)) return null;
  const rows = (await sql`
    SELECT app_player_id, first_name, program, expires_at, used_at, used_by_user_id
    FROM dst_connect_tokens WHERE token_hash = ${hashConnectToken(token)} LIMIT 1
  `) as unknown as Array<{
    app_player_id: number; first_name: string; program: boolean;
    expires_at: string | Date; used_at: string | Date | null; used_by_user_id: string | null;
  }>;
  return rows[0] ?? null;
}

export async function previewConnectToken(
  token: string
): Promise<{ problem: TokenProblem; firstName: string }> {
  const row = await tokenRow(token);
  const problem = tokenProblem(
    row ? { expiresAt: new Date(row.expires_at), usedAt: row.used_at ? new Date(row.used_at) : null } : null,
    new Date()
  );
  return { problem, firstName: row?.first_name ?? "" };
}

export async function connectWithToken(
  userId: string,
  token: string
): Promise<{ ok: true; appPlayerId: number } | { ok: false; error: string }> {
  const row = await tokenRow(token);
  if (!row) return { ok: false, error: LINK_GONE };
  const playerId = row.app_player_id;

  // Same user pressing Connect twice: the first press already linked them.
  if (row.used_at && row.used_by_user_id === userId) {
    const mine = (await sql`
      SELECT 1 FROM dst_app_links
      WHERE user_id = ${userId} AND app_player_id = ${playerId} AND unlinked_at IS NULL LIMIT 1
    `) as unknown as unknown[];
    if (mine.length > 0) return { ok: true, appPlayerId: playerId };
  }
  if (tokenProblem({ expiresAt: new Date(row.expires_at), usedAt: row.used_at ? new Date(row.used_at) : null }, new Date())) {
    return { ok: false, error: LINK_GONE };
  }

  const account = (await sql`
    SELECT app_player_id FROM dst_app_links WHERE user_id = ${userId} AND unlinked_at IS NULL LIMIT 1
  `) as unknown as Array<{ app_player_id: number }>;
  if (account[0] && account[0].app_player_id !== playerId) return { ok: false, error: ACCOUNT_TAKEN };
  const player = (await sql`
    SELECT user_id FROM dst_app_links WHERE app_player_id = ${playerId} AND unlinked_at IS NULL LIMIT 1
  `) as unknown as Array<{ user_id: string }>;
  if (player[0] && player[0].user_id !== userId) return { ok: false, error: PLAYER_TAKEN };

  const courseId = row.program ? await programCourseId() : null;
  const hash = hashConnectToken(token);
  try {
    const results = await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext('dst-link-' || ${playerId}::text))`,
      sql`
        UPDATE dst_connect_tokens SET used_at = now(), used_by_user_id = ${userId}
        WHERE token_hash = ${hash} AND used_at IS NULL AND expires_at > now()
        RETURNING app_player_id
      `,
      // now() is the transaction start, so used_at = now() means "claimed by this transaction".
      sql`
        INSERT INTO dst_app_links (app_player_id, user_id)
        SELECT app_player_id, ${userId} FROM dst_connect_tokens
        WHERE token_hash = ${hash} AND used_by_user_id = ${userId} AND used_at = now()
          AND NOT EXISTS (
            SELECT 1 FROM dst_app_links WHERE app_player_id = ${playerId} AND unlinked_at IS NULL
          )
      `,
      sql`
        INSERT INTO dst_enrollments (user_id, course_id, access_type)
        SELECT ${userId}, c.id, 'program' FROM dst_courses c
        WHERE ${courseId}::uuid IS NOT NULL AND c.id = ${courseId}::uuid
          AND EXISTS (
            SELECT 1 FROM dst_connect_tokens
            WHERE token_hash = ${hash} AND used_by_user_id = ${userId} AND used_at = now()
          )
        ON CONFLICT (user_id, course_id) DO UPDATE SET
          access_type = CASE WHEN dst_enrollments.status = 'dropped' THEN 'program' ELSE dst_enrollments.access_type END,
          status = CASE WHEN dst_enrollments.status = 'dropped' THEN 'in_progress' ELSE dst_enrollments.status END,
          dropped_at = NULL
      `,
    ]);
    const claimed = results[1] as unknown as unknown[];
    if (claimed.length === 0) return { ok: false, error: LINK_GONE };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: ACCOUNT_TAKEN };
    throw err;
  }

  const linked = (await sql`
    SELECT 1 FROM dst_app_links
    WHERE user_id = ${userId} AND app_player_id = ${playerId} AND unlinked_at IS NULL LIMIT 1
  `) as unknown as unknown[];
  return linked.length > 0 ? { ok: true, appPlayerId: playerId } : { ok: false, error: PLAYER_TAKEN };
}
```

- [ ] **Step 4: The server action** `app/connect/[token]/actions.ts`

```ts
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { appBaseUrl } from "@/lib/app-base";
import { connectWithToken } from "@/lib/app-links";
import { currentUserId } from "@/lib/auth";

export async function confirmConnect(
  token: string,
  _prev: { error: string } | null
): Promise<{ error: string } | null> {
  const userId = await currentUserId();
  if (!userId) return { error: "Please sign in again." };
  const r = await connectWithToken(userId, token);
  if (!r.ok) return { error: r.error };
  revalidatePath("/app");
  redirect(`${appBaseUrl()}/player/${r.appPlayerId}/online`);
}
```

- [ ] **Step 5: The confirm form** `app/connect/[token]/ConnectConfirm.tsx`

```tsx
"use client";

import { useActionState } from "react";
import { signOut } from "next-auth/react";

import { confirmConnect } from "./actions";

export function ConnectConfirm({ token, firstName, email }: { token: string; firstName: string; email: string }) {
  const [state, action, pending] = useActionState(confirmConnect.bind(null, token), null);
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-slate-600">
        Connect <strong>{firstName || "your player"}</strong> in the DST app to this account ({email})?
        Their DST Online courses and progress will show in the app.
      </p>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-brand px-4 py-2.5 font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Connecting…" : "Connect"}
      </button>
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: `/login?callbackUrl=${encodeURIComponent(`/connect/${token}`)}` })}
        className="w-full text-sm font-semibold text-brand-dark hover:underline"
      >
        Use a different account
      </button>
    </form>
  );
}
```

Before writing it, open `app/ui/LoginForm.tsx` and reuse its exact button and error class names so the page matches the site (replace the class names above with those).

- [ ] **Step 6: The page** `app/connect/[token]/page.tsx`

```tsx
import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/app/ui/AuthShell";
import { appBaseUrl } from "@/lib/app-base";
import { maskEmail } from "@/lib/access-codes";
import { previewConnectToken } from "@/lib/app-links";
import { getSession } from "@/lib/auth";
import { ConnectConfirm } from "./ConnectConfirm";

export const metadata: Metadata = { title: "Connect to the DST app" };
export const dynamic = "force-dynamic";

export default async function ConnectPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const { problem, firstName } = await previewConnectToken(token);
  const back = (
    <a href={appBaseUrl()} className="font-semibold text-brand-dark hover:underline">
      Back to the DST app
    </a>
  );

  if (problem) {
    return (
      <AuthShell title="This link has expired" subtitle="Connect links work once, for 30 minutes." footer={back}>
        <p className="text-sm text-slate-600">Go back to the DST app and press Connect DST Online again.</p>
      </AuthShell>
    );
  }

  const session = await getSession();
  const here = encodeURIComponent(`/connect/${token}`);
  if (!session?.user?.id) {
    return (
      <AuthShell
        title={`Connect ${firstName || "your player"} to DST Online`}
        subtitle="Sign in or create a DST Online account, then confirm."
        footer={back}
      >
        <div className="space-y-3">
          <Link href={`/login?callbackUrl=${here}`} className="block w-full rounded-lg bg-brand px-4 py-2.5 text-center font-semibold text-white">
            Sign in
          </Link>
          <Link href={`/signup?callbackUrl=${here}`} className="block w-full rounded-lg border px-4 py-2.5 text-center font-semibold">
            Create account
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Connect to the DST app" subtitle="One DST Online account per player." footer={back}>
      <ConnectConfirm token={token} firstName={firstName} email={maskEmail(session.user.email ?? "")} />
    </AuthShell>
  );
}
```

Check `AuthShell`'s props in `app/ui/AuthShell.tsx` (title, subtitle, footer, children) and the session user's email field in `lib/auth.ts`; adjust names to match. Use the same link/button class names as `LoginForm`.

- [ ] **Step 7: Typecheck, lint, test, build, commit**

Run: `npx tsc --noEmit`, `npx eslint lib app/connect tests`, `npx vitest run`, `npm run build` → all clean.

```bash
git add lib/app-base.ts lib/app-links.ts app/connect tests/app-base.test.ts .env.example
git commit -m "Connect page: families confirm the link to their DST app profile

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5 (app): parser, client and loader

**Files:**
- Modify: `lib/dstOnlineParse.ts`
- Modify: `lib/dstOnlineParse.test.ts`
- Modify: `lib/dstOnline.ts`
- Modify: `lib/program/dst.ts`
- Modify: `app/player/[playerId]/online/actions.ts`

**Interfaces:**
- Produces: `type DstCourse = { slug: string; title: string; summary: string; category: string; lessonCount: number; isFree: boolean; priceCents: number; url: string; status: "active" | "completed" | "available"; lessonsDone: number | null; lastActivity: string | null }`; `DstState.courses: DstCourse[]`; `type DstSnapshot = { status: "unreachable" } | { status: "ok"; state: DstState }`; `resolveDst(state: DstState | null): DstSnapshot`; `PROGRAM_SLUG = "complete-player-program"`; `hasProgramCourse(state: DstState): boolean`; `priceLabel(c: DstCourse): string`; `startDstConnect(crmPlayerId: number, firstName: string, program: boolean): Promise<{ url: string } | { linked: true } | null>`; `grantDstProgram(crmPlayerId: number): Promise<DstState | null>`; server action `connectDstOnline(playerIdParam: string): Promise<{ error: string } | null>`.
- Removed: `ensureDstCode`, `forgetDstCodeAttempt`, `DstCodeResult`, `{ status: "not_eligible" }`.

- [ ] **Step 1: Write the failing parser tests** — in `lib/dstOnlineParse.test.ts`:
  - change the existing full-payload expectation to `{ ...valid(), outline: [], courses: [] }` (add `courses: []` wherever a full parsed state is compared);
  - replace any `resolveDst("complete_player_program", s, code)` calls with the new one-argument form, and delete tests for code patching / `not_eligible`;
  - add:

```ts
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
```

  Use the file's existing raw-payload helper in place of `validJson()` (read the test file first; if it only has a parsed-state helper, add `validJson()` returning the raw JSON object that helper is built from). Import `hasProgramCourse`, `priceLabel`, `resolveDst`.

Run `npm test` → the new tests FAIL.

- [ ] **Step 2: Implement in `lib/dstOnlineParse.ts`**

Add to `DstState`: `/** Every published course with this player's status. Older DST Online versions omit it: then []. */ courses: DstCourse[];` and the `DstCourse` type from the Interfaces block. In `parseDstState`'s return add `courses: parseCourses(json.courses),`. Add:

```ts
export const PROGRAM_SLUG = "complete-player-program";
const COURSE_STATUS = new Set(["active", "completed", "available"]);

/** Lenient like the outline: a bad entry or unsafe URL drops that course only. */
function parseCourses(v: unknown): DstCourse[] {
  if (!Array.isArray(v)) return [];
  const out: DstCourse[] = [];
  for (const x of v) {
    if (
      !isObj(x) || !isStr(x.slug) || !isStr(x.title) || !isStr(x.summary) || !isStr(x.category) ||
      !isInt(x.lessonCount) || typeof x.isFree !== "boolean" || !isInt(x.priceCents) || !safeUrl(x.url) ||
      !isStr(x.status) || !COURSE_STATUS.has(x.status) ||
      !(x.lessonsDone === null || isInt(x.lessonsDone)) ||
      !(x.lastActivity === null || isStr(x.lastActivity))
    ) continue;
    out.push({
      slug: x.slug, title: x.title, summary: x.summary, category: x.category, lessonCount: x.lessonCount,
      isFree: x.isFree, priceCents: x.priceCents, url: x.url, status: x.status as DstCourse["status"],
      lessonsDone: x.lessonsDone as number | null, lastActivity: x.lastActivity as string | null,
    });
  }
  return out;
}

/** True when the linked account already has The Complete Player Program (active or completed). */
export function hasProgramCourse(state: DstState): boolean {
  return state.courses.some((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
}

export function priceLabel(c: DstCourse): string {
  if (c.isFree) return "Free";
  if (c.priceCents <= 0) return "Included with a program";
  const d = c.priceCents / 100;
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`;
}
```

Replace `DstSnapshot` and `resolveDst`:

```ts
export type DstSnapshot = { status: "unreachable" } | { status: "ok"; state: DstState };

export function resolveDst(state: DstState | null): DstSnapshot {
  return state ? { status: "ok", state } : { status: "unreachable" };
}
```

Run `npm test` → PASS.

- [ ] **Step 3: Replace the code functions in `lib/dstOnline.ts`**

Delete `CODE_TTL_MS`, `CodeAttempt`, `codeAttempts`, `DstCodeResult`, `ensureDstCode`, `forgetDstCodeAttempt`. In `unlinkDst` replace `forgetDstCodeAttempt(crmPlayerId)` with `grantAttempts.delete(crmPlayerId); stateFailures.delete(crmPlayerId);`. Add:

```ts
/**
 * Asks DST Online for a one-time connect link. Returns the URL (only if it is on the configured
 * DST Online origin), linked: true if the player is already connected, or null on failure.
 */
export async function startDstConnect(
  crmPlayerId: number,
  firstName: string,
  program: boolean,
): Promise<{ url: string } | { linked: true } | null> {
  const res = await call(`/players/${crmPlayerId}/connect`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ firstName, program }),
  });
  if (!res) return null;
  if (res.status === 409) return { linked: true };
  if (!res.ok) return null;
  const j: unknown = await res.json().catch(() => null);
  const url = typeof j === "object" && j !== null ? (j as { url?: unknown }).url : undefined;
  const allowed = base();
  if (typeof url !== "string" || !allowed) return null;
  try {
    return new URL(url).origin === new URL(allowed).origin ? { url } : null;
  } catch {
    return null;
  }
}

const GRANT_TTL_MS = 60_000;
const grantAttempts = new Map<number, { state: DstState | null; at: number }>();

/**
 * Unlocks The Complete Player Program for a linked player. At most one call per player per minute;
 * the result (fresh state, or null) is remembered for that minute.
 */
export async function grantDstProgram(crmPlayerId: number): Promise<DstState | null> {
  const now = Date.now();
  const prev = grantAttempts.get(crmPlayerId);
  if (prev && now - prev.at < GRANT_TTL_MS) return prev.state;
  const res = await call(`/players/${crmPlayerId}/program`, { method: "POST", cache: "no-store" }, 2000);
  const state = res?.ok ? parseDstState(await res.json().catch(() => null)) : null;
  for (const [k, v] of grantAttempts) if (now - v.at >= GRANT_TTL_MS) grantAttempts.delete(k);
  grantAttempts.set(crmPlayerId, { state, at: now });
  return state;
}
```

Also export `forgetDstGrant(crmPlayerId: number): void { grantAttempts.delete(crmPlayerId); stateFailures.delete(crmPlayerId); }` for the retry button.

- [ ] **Step 4: Rewrite the loader `lib/program/dst.ts`**

```ts
import "server-only";
import { cache } from "react";

import { getDstState, grantDstProgram } from "@/lib/dstOnline";
import { hasProgramCourse, onlineLessonDates, resolveDst, type DstSnapshot } from "@/lib/dstOnlineParse";
import { onlineCalendarEvents, sortCalendar, type CalendarEvent } from "./rules";

// Request-scoped so a page and its children share one lookup. Only call this where DST Online data is
// shown (dashboard card, calendar, /online, admin overview): it can wait on the network.
const loadDstCached = cache(async (playerId: number, packageType: string | undefined): Promise<DstSnapshot> => {
  let state = await getDstState(playerId);
  // A connected program player without the course yet (joined the program after connecting).
  if (state?.link && packageType === "complete_player_program" && !hasProgramCourse(state)) {
    const fresh = await grantDstProgram(playerId);
    if (fresh) state = fresh;
  }
  return resolveDst(state);
});

export function loadDstFor(player: { id: number }, packageType: string | undefined): Promise<DstSnapshot> {
  return loadDstCached(player.id, packageType);
}

/** Adds DST Online lesson completions to a snapshot's events (which are built without them). */
export function withOnlineEvents(events: CalendarEvent[], dst: DstSnapshot): CalendarEvent[] {
  const online = onlineCalendarEvents(onlineLessonDates(dst));
  return online.length ? sortCalendar([...events, ...online]) : events;
}
```

- [ ] **Step 5: Server actions** `app/player/[playerId]/online/actions.ts`

```ts
"use server";

import { redirect } from "next/navigation";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { expireDstState, forgetDstGrant, startDstConnect } from "@/lib/dstOnline";

/** "Try again" after DST Online was unreachable: drop the failure memo so the next render is fresh. */
export async function refreshDstConnection(playerIdParam: string): Promise<void> {
  const { player } = await requirePlayerPage(playerIdParam);
  forgetDstGrant(player.id);
  expireDstState(player.id);
}

/** Starts a DST Online connection and sends the browser to DST Online to confirm it. */
export async function connectDstOnline(playerIdParam: string): Promise<{ error: string } | null> {
  const { player } = await requirePlayerPage(playerIdParam);
  const snap = await loadProgramFor(player);
  const firstName = player.name.trim().split(/\s+/)[0] ?? "";
  const r = await startDstConnect(player.id, firstName, snap.pkg?.packageType === "complete_player_program");
  if (!r) return { error: "Couldn't start the connection. Try again." };
  if ("linked" in r) {
    expireDstState(player.id);
    redirect(`/player/${player.id}/online`);
  }
  redirect(r.url);
}
```

- [ ] **Step 6: Keep the app compiling** — removing `not_eligible` breaks two comparisons. Delete them, nothing else:
  - `app/player/[playerId]/online/page.tsx`: delete the whole `{dst.status === "not_eligible" && (...)}` block and make `sub` the plain string `"At-home lessons and drills from David’s Soccer Training."`. (`CodeCard` keeps working until Task 6 replaces the page.)
  - `app/admin/player/[playerId]/ui/OverviewTab.tsx` `DstCard`: delete the `if (dst.status === "not_eligible") {...}` branch (turn the following `else if` into `if`).
  - Search: `grep -rn "not_eligible\|ensureDstCode\|forgetDstCodeAttempt" app lib` → nothing.

- [ ] **Step 7: Checks and commit** — `npm test` → `ℹ fail 0`; `npx tsc --noEmit` clean; `npx eslint lib/dstOnline.ts lib/dstOnlineParse.ts lib/dstOnlineParse.test.ts lib/program/dst.ts "app/player/[playerId]/online" "app/admin/player/[playerId]/ui/OverviewTab.tsx"` clean.

```bash
git add lib/dstOnlineParse.ts lib/dstOnlineParse.test.ts lib/dstOnline.ts lib/program/dst.ts "app/player/[playerId]/online/actions.ts" "app/player/[playerId]/online/page.tsx" "app/admin/player/[playerId]/ui/OverviewTab.tsx"
git commit -m "DST Online client: connect links, program unlock and course list

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6 (app): the DST Online page

**Files:**
- Modify: `app/player/[playerId]/online/page.tsx`
- Create: `app/player/[playerId]/online/ui/ConnectButton.tsx`
- Create: `app/player/[playerId]/online/ui/Courses.tsx`
- Delete: `app/player/[playerId]/online/ui/CodeCard.tsx` (move `CheckConnectionButton` into `ConnectButton.tsx` first, renamed label "Try again")
- Modify: `app/ui/program/program.css` (append course styles)

**Interfaces:**
- Consumes: `connectDstOnline`, `refreshDstConnection` (Task 5), `DstCourse`, `priceLabel`, `PROGRAM_SLUG` (Task 5), `CourseProgress`, `ModuleList` (existing `ui/CourseProgress.tsx`).
- Produces: `ConnectButton({ playerId }: { playerId: string })`, `RetryButton({ playerId }: { playerId: string })`, `YourCourses({ courses }: { courses: DstCourse[] })`, `MoreCourses({ courses, connected }: { courses: DstCourse[]; connected: boolean })`.

- [ ] **Step 1: `ui/ConnectButton.tsx`**

```tsx
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/app/ui/program/Icon";
import { connectDstOnline, refreshDstConnection } from "../actions";

export function ConnectButton({ playerId }: { playerId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        className="btn primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await connectDstOnline(playerId);
            if (r?.error) setError(r.error);
          })
        }
      >
        {pending ? "Opening DST Online…" : "Connect DST Online"} <Icon name="Link" size={14} />
      </button>
      {error && <p className="subtle" role="alert" style={{ marginTop: 8 }}>{error}</p>}
    </div>
  );
}

export function RetryButton({ playerId }: { playerId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await refreshDstConnection(playerId);
          } finally {
            router.refresh();
          }
        })
      }
    >
      {pending ? "Checking…" : "Try again"}
    </button>
  );
}
```

- [ ] **Step 2: `ui/Courses.tsx`**

```tsx
import type { DstCourse } from "@/lib/dstOnlineParse";
import { priceLabel } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";

function CourseCard({ c }: { c: DstCourse }) {
  const pct = c.lessonsDone !== null && c.lessonCount > 0 ? Math.round((c.lessonsDone / c.lessonCount) * 100) : null;
  return (
    <a className={`card course-card ${c.status}`} href={c.url} target="_blank" rel="noopener noreferrer">
      <div className="row spread">
        <span className="course-cat">{c.category}</span>
        {c.status === "active" && <span className="pill teal"><span className="dot" /> Active</span>}
        {c.status === "completed" && <span className="pill green"><Icon name="Check" size={11} /> Completed</span>}
        {c.status === "available" && <span className="pill gray">{priceLabel(c)}</span>}
      </div>
      <h3>{c.title}</h3>
      {c.summary && <p>{c.summary}</p>}
      {pct !== null && c.status !== "available" && (
        <div className="course-progress">
          <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
          <span className="subtle">{c.lessonsDone} of {c.lessonCount} lessons</span>
        </div>
      )}
      <span className="course-open">
        {c.status === "available" ? "View on DST Online" : "Open course"} <Icon name="ArrowUpRight" size={13} />
      </span>
    </a>
  );
}

export function YourCourses({ courses }: { courses: DstCourse[] }) {
  const mine = courses.filter((c) => c.status !== "available");
  return (
    <>
      <div className="section-intro">
        <h2>Your courses</h2>
        <p className="subtle">
          {mine.length === 0 ? "No courses started yet. Pick one below on DST Online." : "Courses on this DST Online account."}
        </p>
      </div>
      {mine.length > 0 && <div className="course-grid">{mine.map((c) => <CourseCard key={c.slug} c={c} />)}</div>}
    </>
  );
}

export function MoreCourses({ courses, connected }: { courses: DstCourse[]; connected: boolean }) {
  const more = courses.filter((c) => c.status === "available");
  if (more.length === 0) return null;
  return (
    <>
      <div className="section-intro">
        <h2>{connected ? "More on DST Online" : "Courses on DST Online"}</h2>
        <p className="subtle">Enroll on DST Online. Your progress shows here once you start.</p>
      </div>
      <div className="course-grid">{more.map((c) => <CourseCard key={c.slug} c={c} />)}</div>
    </>
  );
}
```

- [ ] **Step 3: Rewrite `page.tsx`**

```tsx
import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { loadDstFor } from "@/lib/program/dst";
import { arizonaDate, PROGRAM_SLUG } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, shortDate } from "@/app/ui/program/bits";
import { ConnectButton, RetryButton } from "./ui/ConnectButton";
import { CourseProgress, ModuleList } from "./ui/CourseProgress";
import { MoreCourses, YourCourses } from "./ui/Courses";

function dateLabel(iso: string): string {
  const az = arizonaDate(iso);
  if (!az) return "";
  const { mon, day } = shortDate(az);
  return `${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${day}`;
}

export default async function PlayerOnlinePage(props: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const onProgram = snap.pkg?.packageType === "complete_player_program";
  const dst = await loadDstFor(player, snap.pkg?.packageType);

  return (
    <div>
      <PageTop title="DST Online" sub="At-home lessons and drills from David’s Soccer Training." />

      {dst.status === "unreachable" && (
        <section className="card">
          <p>Couldn&apos;t reach DST Online right now. Try again in a minute.</p>
          <RetryButton playerId={playerId} />
        </section>
      )}

      {dst.status === "ok" && !dst.state.link && (
        <>
          <section className="card hero online-hero">
            <div>
              <div className="program-label"><Icon name="GraduationCap" size={14} /> DST ONLINE</div>
              <h2>Connect your DST Online account</h2>
              <p>
                DST Online is open to every player. Connect an account (or make one) and your courses and
                progress show up here.
              </p>
              {onProgram && (
                <p style={{ marginTop: 8 }}>
                  The Complete Player Program course unlocks automatically when you connect.
                </p>
              )}
              <div className="row online-actions"><ConnectButton playerId={playerId} /></div>
            </div>
          </section>
          {onProgram && dst.state.outline.length > 0 && (
            <>
              <div className="section-intro">
                <h2>What&apos;s inside The Complete Player Program</h2>
                <p className="subtle">12 weekly lessons in 4 modules. Each one unlocks after the one before it.</p>
              </div>
              <ModuleList outline={dst.state.outline} doneDates={new Map()} nextNumber={null} preview />
            </>
          )}
          <MoreCourses courses={dst.state.courses} connected={false} />
        </>
      )}

      {dst.status === "ok" && dst.state.link && (() => {
        const s = dst.state;
        const link = s.link!;
        const enrolledInProgram = s.courses.some((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
        const last = s.lessons.reduce<string | null>((m, l) => (!m || l.completedAt > m ? l.completedAt : m), null);
        return (
          <>
            <section className="card online-connected">
              <span className="cert-icon"><Icon name="Link" size={18} /></span>
              <div>
                <h3>Connected to DST Online</h3>
                <p className="subtle">{link.email}{dateLabel(link.linkedAt) ? ` · since ${dateLabel(link.linkedAt)}` : ""}</p>
              </div>
            </section>
            <YourCourses courses={s.courses} />
            {enrolledInProgram && (
              <>
                <div className="section-intro"><h2>The Complete Player Program</h2></div>
                <CourseProgress
                  state={{ ...s, link }}
                  since={dateLabel(link.linkedAt)}
                  lastActivity={last ? dateLabel(last) : null}
                  doneDates={new Map(s.lessons.map((l) => [l.number, dateLabel(l.completedAt)]))}
                />
              </>
            )}
            <MoreCourses courses={s.courses} connected />
          </>
        );
      })()}
    </div>
  );
}
```

`PageTop`'s `sub` is a plain string attribute: keep the curly apostrophe `’` typed directly.

- [ ] **Step 4: CSS** — append to `app/ui/program/program.css`:

```css
/* DST Online courses */
.dst .online-connected{display:flex;align-items:center;gap:13px;padding:15px 18px;margin-bottom:6px}
.dst .online-connected h3{font-size:14.5px;margin:0 0 2px}
.dst .online-connected p{margin:0;font-size:12.5px}
.dst .course-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:11px;margin-bottom:15px}
.dst .course-card{display:flex;flex-direction:column;gap:6px;padding:15px 16px;transition:border-color .15s,box-shadow .15s}
.dst .course-card:hover{border-color:#9fd3bb;box-shadow:0 2px 10px #0f3a2614}
.dst .course-card:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.dst .course-card h3{font-size:15px;margin:4px 0 0;letter-spacing:-.25px}
.dst .course-card p{margin:0;font-size:12.5px;color:var(--muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.dst .course-cat{font-size:10.5px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--muted)}
.dst .course-progress{display:grid;gap:5px;margin-top:4px;font-size:11.5px}
.dst .course-open{margin-top:auto;padding-top:6px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:650;color:var(--green)}
html.dark .dst .course-card:hover{border-color:#2f6b55;box-shadow:none}
html.dark .dst .course-card h3,html.dark .dst .online-connected h3{color:var(--ink)}
html.dark .dst .course-open{color:#4fd1a0}
```

- [ ] **Step 5: Delete `ui/CodeCard.tsx`, check, commit** — `npx tsc --noEmit` clean, `npm test` → `ℹ fail 0`, `npx eslint "app/player/[playerId]/online"` clean, `grep -rn "CodeCard" app` → nothing.

```bash
git add -A "app/player/[playerId]/online" app/ui/program/program.css
git commit -m "DST Online page: connect button, your courses and more courses

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7 (app): dashboard card and admin card

**Files:**
- Modify: `app/player/[playerId]/page.tsx` (DST Online card in the right column)
- Modify: `app/admin/player/[playerId]/ui/OverviewTab.tsx` (`DstCard`)

**Interfaces:**
- Consumes: `DstSnapshot` (`unreachable` | `ok`), `DstState.courses`, `PROGRAM_SLUG` (Task 5).

- [ ] **Step 1: Dashboard card** — replace the body of `<section className="card online-card">` with:

```tsx
<SectionHead title="DST Online" sub="At-home lessons and drills" />
{dst.status === "unreachable" ? (
  <p className="subtle">Couldn&apos;t reach DST Online right now.</p>
) : dst.state.link ? (
  <>
    <p className="subtle" style={{ marginBottom: 9 }}>
      {(() => {
        const active = dst.state.courses.filter((c) => c.status === "active").length;
        const program = dst.state.courses.find((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
        const parts = [`Connected · ${active} active ${active === 1 ? "course" : "courses"}`];
        if (program)
          parts.push(
            `Complete Player: lesson ${dst.state.lessons.length} of ${dst.state.course.totalLessons}` +
              (dst.state.nextLesson ? ` · Next: ${dst.state.nextLesson.title}` : " · All lessons done"),
          );
        return parts.join(" · ");
      })()}
    </p>
    <Link className="btn ghost" href={`${base}/online`}>Open DST Online <Icon name="ArrowUpRight" size={14} /></Link>
  </>
) : (
  <Link className="btn ghost" href={`${base}/online`}>Connect DST Online <Icon name="ArrowUpRight" size={14} /></Link>
)}
```

Import `PROGRAM_SLUG` from `@/lib/dstOnlineParse`.

- [ ] **Step 2: Admin `DstCard`** — read the current component (`OverviewTab.tsx` from `function DstCard`), then:
  - delete the `not_eligible` branch and the code display/Copy button;
  - not linked → "Not connected yet. The family connects from the DST Online page in the app.";
  - linked → keep email, linked date and Unlink; add a list of `dst.state.courses.filter((c) => c.status !== "available")` as rows `title · Active|Completed` plus ` · n of N lessons` when `lessonsDone !== null`; when the list is empty show "No courses started.";
  - change the confirm text to `"Unlink this DST Online account? Course access stays on it, and the family can connect again from the app."`

- [ ] **Step 3: Full checks** — `npm test` (pass, fail 0), `npx tsc --noEmit` clean, `npx eslint "app/player/[playerId]" "app/admin/player/[playerId]" lib` (only the pre-existing `PlayerSidebar.tsx` set-state-in-effect error and ChatModal warnings are allowed), `npm run build` succeeds. `grep -rn "not_eligible\|ensureDstCode\|CodeCard" app lib` → nothing.

- [ ] **Step 4: Commit**

```bash
git add "app/player/[playerId]/page.tsx" "app/admin/player/[playerId]/ui/OverviewTab.tsx"
git commit -m "Dashboard and admin DST cards show courses; no more codes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### After the tasks (controller, not a subagent)

1. Ask the user before running `npm run migrate` in DST Online (shared live DB). Snapshot `dst_app_links` first.
2. Restart the DST Online dev server on :3001 so it picks up `APP_BASE_URL`; app on :3000.
3. End to end on localhost with the user signed in: connect a player with no package (no course granted), connect kid 50 flow already linked (shows courses), unlink from admin and reconnect. Snapshot rows before, delete only test rows by id after.
4. Add `APP_BASE_URL=https://app.davidssoccertraining.com` to the `dst-online` Vercel production env, push DST Online main (auto-deploys), then push app main and deploy the app with the Vercel CLI from a clean worktree.
