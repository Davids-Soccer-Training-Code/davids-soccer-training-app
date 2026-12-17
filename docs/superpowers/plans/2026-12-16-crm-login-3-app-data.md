# CRM-owned login, plan 3: app data on CRM ids

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every parent page, player page, API, admin tool and shared library reads and writes kids and parents by CRM id (`crm_players.id`, `crm_parents.id`). Nothing reads the old `players` / `parents` tables anymore, so plans 2 and 3 can ship together at cutover.

**Architecture:**
- One identity module, `lib/playerIdentity.ts`, loads a CRM player with its `player_details` row and its CRM parent. One rules module, `lib/playerIdentityRules.ts`, holds the pure parts: id parsing, birthday fallback and the access rule.
- Access goes through two helpers: `assertPlayerAccess` (`lib/playerAccess.ts`) for route handlers and `requirePlayerPage` for server pages. Both are built on the plan 2 viewer and session.
- Training tables are read and written only through their `crm_player_id` column. Old rows, where `crm_player_id IS NULL`, become invisible. That is the agreed "start fresh".

**Tech stack:** Next.js 16 (app router), next-auth 4.24.15 (JWT), `@neondatabase/serverless` tagged-template `sql`, `tsx --test` for unit tests. The CRM repo uses Next.js 16, MUI and `pg`.

**Spec:** `docs/superpowers/specs/2026-12-16-crm-owned-login-design.md`, sections 3 (Kid data), 5 (Phases) and Testing. This plan also takes in "Plan 3" from the plan 1 carry-forward (`2026-12-16-crm-login-1-archive-schema-crm-button.md`, end of file) and "Notes for plan 3" in `2026-12-16-crm-login-2-app-login.md`.

## Global Constraints

- **Branches.**
  - Training app: branch `crm-cutover`. It starts at `f2272a1` and already holds plan 2.
  - CRM repo (`/Users/davidfales/davids-soccer-training-crm`): create branch `crm-cutover` from `main` in Task 10.
  - Never push either branch, never merge into `main`, never deploy. Plans 2 and 3 ship together at cutover.
- **The local `.env` `DATABASE_URL` is the live production database.**
  - The only schema write is migration `0059`, and it runs only after the user says yes in chat (Task 1).
  - No other database writes, except the live-test fixture. Fixture rows are created with recorded ids and deleted by those ids. Before writing, snapshot any row the fixture changes.
  - Read-only queries are fine. Never print `DATABASE_URL` or any secret.
- **Ids.** A kid's id is `crm_players.id`, an integer. The route folders keep their name `[playerId]`; the value inside is now the CRM integer. A param that is not a positive int4 (old UUID URLs included) returns 404.
- **Training rows.**
  - New code reads and writes training tables only by `crm_player_id`, and never writes the old `player_id` / `parent_id` columns.
  - Parent references use `crm_parent_id`. Staff references use the `*_staff_id` columns.
- **Old tables are off limits.** After Task 9, this must print nothing:
  ```bash
  grep -rnE "(FROM|JOIN|INTO|UPDATE)[[:space:]]+(players|parents)\b" app lib middleware.ts
  ```
  `legacy.*`, `crm_players` and `crm_parents` do not match, because the pattern requires a word boundary right after `players` or `parents`.
- **API response shapes stay the same**, so client components keep working. Where a response had `player_id`, return `crm_player_id::text AS player_id`. Where a response had a parent's UUID, return `crm_parent_id::text`.
- **Kid fields.** The CRM owns name, birthday, age, team and gender. `player_details` owns everything else.
  - Displayed birthday: `coalesce(crm_players.birthday, player_details.birthdate)`.
  - Development notes: `player_details.notes`, the column the coach roster already writes. `player_details.long_term_development_notes` is never read or written.
  - Where old code showed `team_level`, show `crm_players.team`. Where it showed `primary_position`, show `player_details.position`. Where it showed `profile_photo_url`, show `player_details.photo_url`.
- **`ON CONFLICT` arbiters** use the CRM unique indexes:
  - `challenge_submissions (challenge_id, crm_player_id)`
  - `video_engagement (crm_player_id, video_id)`
  - `coach_video_pins (crm_player_id, video_id)`
  - `player_conversations (crm_player_id)`
  - `player_details (crm_player_id)`
- **Session counts** go through the `crm_session_attendees` view (columns: `source` `'regular'|'first'`, `session_id`, `player_id`), joined to `crm_sessions` or `crm_first_sessions`. Count a session when `cancelled = false AND session_date <= now()`.
- **Not carried.** These go away in Task 4, and their old rows stay archived in `legacy.*`:
  - `player_feedback`
  - `player_sessions` (published session write-ups)
  - `player_group_scores`
  - the points/shop system (`points_*`, `/admin/orders`)
  - the six skill ratings and the auto-notes columns on `players`
- **Checks before every commit:**
  - `npm test` passes.
  - `npx tsc --noEmit` shows no errors outside `.next/`.
  - `npx eslint <changed files>` exits 0.
- **Commits:**
  - Stage by file name; never `git add -A` or `git add .`.
  - In the CRM repo, never stage `staff-sessions-other-coaches.csv`.
  - Every commit message ends with exactly: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Decisions made while writing this plan

- **Group-session checkout no longer makes app logins** (user, 2026-12-16: "CRM contact only"). It keeps creating or updating the CRM parent and player and recording the signup, but drops the password field and the app `parents` / `players` writes. Coach David invites the family from the CRM when he wants them on the app.
- **The Sessions tab on a kid's page** lists the kid's CRM sessions: date, title, location, and whether it was a first session. The published write-ups from `player_sessions` were last written 2026-03-27 and are not carried.
- **Dropped, all dormant:**
  - the feedback section (`player_feedback`, last written 2026-04-22)
  - the six skill ratings on the admin player page (last edited 2026-06-18, on 23 of 84 old players)
  - auto-notes (never run)
  - points/shop (0 purchases)
- **Session count rule:** non-cancelled sessions that have already happened. The old count also included future bookings, which inflated the rank session gate.
- **Training-history foreign keys** on `crm_player_id` change from `ON DELETE CASCADE` to `ON DELETE SET NULL`. Deleting a contact in the CRM no longer wipes the kid's tests, reports, goals, videos and chats.
  - The rows stay in the database but are no longer linked to a kid.
  - `coach_reminders` keeps CASCADE, because reminders are work items, not history.

## File map

| Area | Files | Task |
|---|---|---|
| Schema | `migrations/0059_crm_history_fks.sql` | 1 |
| Identity | `lib/playerIdentityRules.ts` (+ test), `lib/playerIdentity.ts` | 2 |
| Access | `lib/playerAccess.ts`, `lib/requirePlayer.ts` | 3 |
| Removals | admin parents/aprent/private-sessions/orders, points, feedback, admin sessions, auto-notes | 4 |
| Shared libs | `lib/playerRankData.ts`, `getPlayerRank.ts`, `chat-context.ts`, `openai-chat.ts`, `coachReminders.ts`, `playerPrintSheet.ts`, `adminSms.ts`, `computePlayerProfile.ts` callers | 5 |
| Parent pages | `app/players/**`, `app/player/[playerId]/**` | 6 |
| Parent APIs | `app/api/players/[playerId]/**`, `app/api/signed-documents`, `app/private-training-waiver/*`, `app/api/cron/birthday-text`, `app/ui/VideoCard.tsx` | 7 |
| Admin | `app/admin/player/**`, `app/admin/players`, `app/admin/coach/add-*`, `app/admin/challenges`, `app/admin/video-reports`, `app/admin/ui/*`, `app/admin/reminders`, `app/admin/coach-*`, `app/admin/group-training`, `app/api/admin/players/**`, `app/api/admin/{challenges,videos,video-reports}` | 8 |
| Booking and sweep | `lib/groupSessions.ts`, `app/group-sessions/[id]/*`, `app/api/group-sessions/checkout`, `types/next-auth.d.ts`, `lib/auth.ts` | 9 |
| CRM repo | `app/api/logic/route.ts`, `app/api/email-blast/route.ts`, `app/api/cron/send-reminders/route.ts` | 10 |
| Cutover | `scripts/archive-legacy-identity.mjs` (`--refresh`), this doc's checklist | 11 |

---

### Task 1: Migration 0059, history survives a CRM delete

**Files:**
- Create: `migrations/0059_crm_history_fks.sql`

**Interfaces:**
- Produces:
  - `videos.recommended_by_crm_parent_id INTEGER REFERENCES crm_parents(id) ON DELETE SET NULL`
  - FK `player_details_crm_player_id_fkey`
  - SET NULL delete rules on the training-history FKs

- [ ] **Step 1: Write the migration**

```sql
-- 0059: training history keeps its rows when a CRM contact is deleted, and
-- player_details gets the FK it was missing. Additive for the live app: the
-- crm_player_id columns are still empty and nothing in production reads them.

-- 1. Training-history FKs on crm_player_id: CASCADE -> SET NULL.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname, cl.relname AS tbl, att.attname AS col
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = 'public'
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f'
      AND con.confdeltype = 'c'
      AND (
        (con.confrelid = 'public.crm_players'::regclass AND att.attname = 'crm_player_id'
          AND cl.relname = ANY (ARRAY[
            'challenge_submissions','coach_video_pins','player_call_requests',
            'player_coaching_reports','player_conversations','player_goals',
            'player_missions','player_period_goals','player_profiles','player_tests',
            'player_video_uploads','video_engagement','video_reports']))
        OR
        (con.confrelid = 'public.crm_parents'::regclass AND att.attname = 'crm_parent_id'
          AND cl.relname = 'player_call_requests')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE SET NULL',
      r.tbl, r.conname, r.col,
      CASE WHEN r.col = 'crm_parent_id' THEN 'crm_parents' ELSE 'crm_players' END
    );
  END LOOP;
END $$;

-- 2. player_details.crm_player_id -> crm_players (0 orphans on 2026-12-16).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'player_details_crm_player_id_fkey'
  ) THEN
    ALTER TABLE public.player_details
      ADD CONSTRAINT player_details_crm_player_id_fkey
      FOREIGN KEY (crm_player_id) REFERENCES public.crm_players(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 3. Parent video recommendations on CRM ids.
ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS recommended_by_crm_parent_id INTEGER
  REFERENCES public.crm_parents(id) ON DELETE SET NULL;
```

- [ ] **Step 2: Check it without applying.** Write a throwaway script, `.superpowers/sdd/check-0059.mjs`, that:
  - runs `BEGIN`, then the file's SQL, then the query below, then `ROLLBACK`, all on one connection
  - uses `Pool` from `@neondatabase/serverless`, because the tagged template can't hold a transaction across calls

  The query:

```sql
SELECT cl.relname, con.conname, con.confdeltype
FROM pg_constraint con JOIN pg_class cl ON cl.oid = con.conrelid
WHERE con.contype='f' AND con.confrelid IN ('public.crm_players'::regclass,'public.crm_parents'::regclass)
ORDER BY 1;
```

  Expected:
  - the 13 training tables, plus `player_call_requests.crm_parent_id`, show `confdeltype = 'n'`
  - `player_details_crm_player_id_fkey` is present
  - `coach_reminders` is still `'c'`

  Delete the script afterwards.

- [ ] **Step 3: Commit, don't apply**

```bash
git add migrations/0059_crm_history_fks.sql
git commit -m "Migration 0059: keep training history when a CRM contact is deleted

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 4: Apply only with the user's yes.**
  - The controller asks the user in chat: "Apply migration 0059 to production? It changes 14 foreign-key delete rules, adds one FK and adds one empty column. The live site doesn't read any of them."
  - On a yes, run `npm run migrate`, then re-run the Step 2 query without the transaction to confirm the same result.
  - Until it is applied, later tasks still build, because nothing in them depends on the delete rules. But Task 7 writes `videos.recommended_by_crm_parent_id`, so the live test (Task 11) needs 0059 applied.

---

### Task 2: Player identity (rules + store)

**Files:**
- Create: `lib/playerIdentityRules.ts`, `lib/playerIdentityRules.test.ts`, `lib/playerIdentity.ts`

**Interfaces:**
- Consumes: `Viewer` from `lib/viewer.ts`:
  ```ts
  | { kind: "parent"; crmParentId: number; loginId: number; mustFinishSetup: boolean }
  | { kind: "staff"; staffId: number; loginId: number; mustFinishSetup: boolean }
  ```
  `calculateAgeFromBirthdate(birthdate: string | null)` from `lib/playerAge.ts`.
- Produces (every later task uses these exact names):
  ```ts
  // lib/playerIdentityRules.ts (pure)
  export const MAX_INT4 = 2147483647;
  export function parseCrmPlayerId(param: string | null | undefined): number | null;
  export function effectiveBirthdate(crmBirthday: string | null, detailsBirthdate: string | null): string | null;
  export type PlayerViewer = { kind: "parent"; crmParentId: number } | { kind: "staff" };
  export function canViewPlayer(viewer: PlayerViewer, player: { parentId: number; parentAppEnabled: boolean }): boolean;

  // lib/playerIdentity.ts (server-only)
  export type PlayerIdentity = {
    id: number; parentId: number; name: string;
    birthdate: string | null; crmBirthday: string | null; age: number | null;
    team: string | null; gender: string | null;
    position: string | null; secondaryPosition: string | null; dominantFoot: string | null;
    photoUrl: string | null; strengths: string | null; focusAreas: string | null; notes: string | null;
    shirtSize: string | null; location: string | null; inPrivates: boolean;
    parent: { id: number; name: string; secondaryName: string | null; email: string | null; phone: string | null; appEnabled: boolean };
  };
  export async function loadPlayer(crmPlayerId: number): Promise<PlayerIdentity | null>;
  export async function listPlayersForParent(crmParentId: number): Promise<PlayerIdentity[]>;
  export async function listAppPlayers(search?: string | null): Promise<PlayerIdentity[]>;
  export type PlayerSessionStats = { count: number; lastSessionDate: string | null };
  export async function getPlayerSessionStats(crmPlayerId: number): Promise<PlayerSessionStats>;
  export type PlayerSessionRow = { source: "regular" | "first"; sessionId: number; date: string; title: string | null; location: string | null };
  export async function listPlayerSessions(crmPlayerId: number, limit?: number): Promise<PlayerSessionRow[]>;
  ```

- [ ] **Step 1: Write the failing tests** in `lib/playerIdentityRules.test.ts`

```ts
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
```

- [ ] **Step 2: Run it and see it fail.**
  - Run: `npm test`
  - Expected: FAIL with `Cannot find module './playerIdentityRules'`.

- [ ] **Step 3: Write `lib/playerIdentityRules.ts`**

```ts
// Pure rules for CRM-id players. No database access; unit-tested.

export const MAX_INT4 = 2147483647;

export function parseCrmPlayerId(param: string | null | undefined): number | null {
  if (typeof param !== "string" || !/^[1-9][0-9]{0,9}$/.test(param)) return null;
  const id = Number(param);
  return id <= MAX_INT4 ? id : null;
}

// The CRM owns the birthday; the app's own copy only fills a CRM blank.
export function effectiveBirthdate(
  crmBirthday: string | null,
  detailsBirthdate: string | null,
): string | null {
  return crmBirthday ?? detailsBirthdate ?? null;
}

export type PlayerViewer = { kind: "parent"; crmParentId: number } | { kind: "staff" };

export function canViewPlayer(
  viewer: PlayerViewer,
  player: { parentId: number; parentAppEnabled: boolean },
): boolean {
  if (viewer.kind === "staff") return true;
  return player.parentAppEnabled && player.parentId === viewer.crmParentId;
}
```

- [ ] **Step 4: Run the tests.** Run `npm test`. Expected: PASS, with the 24 earlier tests plus these 4.

- [ ] **Step 5: Write `lib/playerIdentity.ts`**

```ts
import "server-only";

import { sql } from "@/db";
import { calculateAgeFromBirthdate } from "@/lib/playerAge";
import { effectiveBirthdate } from "@/lib/playerIdentityRules";

export type PlayerIdentity = {
  id: number;
  parentId: number;
  name: string;
  birthdate: string | null;
  crmBirthday: string | null; // raw CRM value; settings lock the field when set
  age: number | null;
  team: string | null;
  gender: string | null;
  position: string | null;
  secondaryPosition: string | null;
  dominantFoot: string | null;
  photoUrl: string | null;
  strengths: string | null;
  focusAreas: string | null;
  notes: string | null;
  shirtSize: string | null;
  location: string | null;
  inPrivates: boolean;
  parent: {
    id: number;
    name: string;
    secondaryName: string | null;
    email: string | null;
    phone: string | null;
    appEnabled: boolean;
  };
};

type Row = {
  id: number; parent_id: number; name: string;
  crm_birthday: string | null; details_birthdate: string | null; crm_age: number | null;
  team: string | null; gender: string | null;
  position: string | null; secondary_position: string | null; dominant_foot: string | null;
  photo_url: string | null; strengths: string | null; focus_areas: string | null; notes: string | null;
  shirt_size: string | null; location: string | null; in_privates: boolean;
  parent_name: string; secondary_parent_name: string | null;
  parent_email: string | null; parent_phone: string | null; app_enabled: boolean;
};

function toIdentity(r: Row): PlayerIdentity {
  const birthdate = effectiveBirthdate(r.crm_birthday, r.details_birthdate);
  return {
    id: Number(r.id),
    parentId: Number(r.parent_id),
    name: r.name,
    birthdate,
    crmBirthday: r.crm_birthday,
    age: calculateAgeFromBirthdate(birthdate) ?? r.crm_age ?? null,
    team: r.team,
    gender: r.gender,
    position: r.position,
    secondaryPosition: r.secondary_position,
    dominantFoot: r.dominant_foot,
    photoUrl: r.photo_url,
    strengths: r.strengths,
    focusAreas: r.focus_areas,
    notes: r.notes,
    shirtSize: r.shirt_size,
    location: r.location,
    inPrivates: r.in_privates === true,
    parent: {
      id: Number(r.parent_id),
      name: r.parent_name,
      secondaryName: r.secondary_parent_name,
      email: r.parent_email,
      phone: r.parent_phone,
      appEnabled: r.app_enabled === true,
    },
  };
}

```

The neon tagged template can't nest a `sql` fragment as a WHERE clause, so each loader carries the full SELECT:

```ts
export async function loadPlayer(crmPlayerId: number): Promise<PlayerIdentity | null> {
  const rows = (await sql`
    SELECT
      pl.id, pl.parent_id, btrim(pl.name) AS name,
      pl.birthday::text AS crm_birthday, d.birthdate::text AS details_birthdate,
      pl.age AS crm_age, nullif(btrim(pl.team), '') AS team, nullif(btrim(pl.gender), '') AS gender,
      d.position, d.secondary_position, d.dominant_foot, d.photo_url,
      d.strengths, d.focus_areas, d.notes, d.shirt_size, d.location,
      coalesce(d.in_privates, false) AS in_privates,
      btrim(pa.name) AS parent_name, pa.secondary_parent_name,
      nullif(btrim(pa.email), '') AS parent_email, nullif(btrim(pa.phone), '') AS parent_phone,
      pa.app_enabled
    FROM crm_players pl
    JOIN crm_parents pa ON pa.id = pl.parent_id
    LEFT JOIN player_details d ON d.crm_player_id = pl.id
    WHERE pl.id = ${crmPlayerId}
    LIMIT 1
  `) as unknown as Row[];
  return rows[0] ? toIdentity(rows[0]) : null;
}

export async function listPlayersForParent(crmParentId: number): Promise<PlayerIdentity[]> {
  // same SELECT … FROM … LEFT JOIN as loadPlayer, then:
  //   WHERE pl.parent_id = ${crmParentId}
  //   ORDER BY btrim(pl.name), pl.id
}

// Staff list: kids whose parent has app access, or every CRM kid matching a
// name search (at least 2 characters), capped at 200.
export async function listAppPlayers(search?: string | null): Promise<PlayerIdentity[]> {
  const q = search?.trim() ?? "";
  // same SELECT … FROM … LEFT JOIN as loadPlayer, then:
  //   WHERE (${q.length >= 2} AND pl.name ILIKE ${"%" + q + "%"})
  //      OR (${q.length < 2} AND pa.app_enabled = true)
  //   ORDER BY btrim(pl.name), pl.id
  //   LIMIT 200
}
```

  In `listPlayersForParent` and `listAppPlayers`, copy `loadPlayer`'s SELECT, FROM and JOINs character for character, and change only the WHERE / ORDER BY / LIMIT shown in the comments.

```ts
export type PlayerSessionStats = { count: number; lastSessionDate: string | null };

export async function getPlayerSessionStats(crmPlayerId: number): Promise<PlayerSessionStats> {
  const rows = (await sql`
    WITH s AS (
      SELECT cs.session_date
      FROM crm_session_attendees a
      JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND cs.cancelled = false AND cs.session_date <= now()
      UNION ALL
      SELECT fs.session_date
      FROM crm_session_attendees a
      JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND fs.cancelled = false AND fs.session_date <= now()
    )
    SELECT count(*)::int AS count, max(session_date)::date::text AS last_session_date FROM s
  `) as unknown as Array<{ count: number; last_session_date: string | null }>;
  return { count: rows[0]?.count ?? 0, lastSessionDate: rows[0]?.last_session_date ?? null };
}

export type PlayerSessionRow = {
  source: "regular" | "first";
  sessionId: number;
  date: string;
  title: string | null;
  location: string | null;
};

export async function listPlayerSessions(crmPlayerId: number, limit = 100): Promise<PlayerSessionRow[]> {
  const rows = (await sql`
    SELECT * FROM (
      SELECT 'regular'::text AS source, cs.id AS session_id, cs.session_date, cs.title, cs.location
      FROM crm_session_attendees a
      JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND cs.cancelled = false
      UNION ALL
      SELECT 'first'::text, fs.id, fs.session_date, fs.title, fs.location
      FROM crm_session_attendees a
      JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
      WHERE a.player_id = ${crmPlayerId} AND fs.cancelled = false
    ) s
    ORDER BY session_date DESC
    LIMIT ${limit}
  `) as unknown as Array<{ source: "regular" | "first"; session_id: number; session_date: string; title: string | null; location: string | null }>;
  return rows.map((r) => ({
    source: r.source,
    sessionId: Number(r.session_id),
    date: new Date(r.session_date).toISOString(),
    title: r.title,
    location: r.location,
  }));
}
```

- [ ] **Step 6: Check it read-only.**
  - Write a throwaway `.superpowers/sdd/check-identity.mjs` that runs the `loadPlayer` SQL for `crm_players.id = 50`, and the stats SQL for the same id.
  - Compare the stats with this hand count:
    ```sql
    SELECT count(*) FROM crm_session_players sp JOIN crm_sessions s ON s.id = sp.session_id
      WHERE sp.player_id = 50 AND NOT s.cancelled AND s.session_date <= now()
    ```
    plus the same count over `crm_first_session_players` / `crm_first_sessions`.
  - Expected: equal, or the stats count higher only by first sessions that the view catches through `crm_first_sessions.player_id`. Note the numbers in the report.
  - Delete the script.

- [ ] **Step 7: Type-check, lint and commit**

```bash
npx tsc --noEmit 2>&1 | grep -v "^\.next/" ; npx eslint lib/playerIdentityRules.ts lib/playerIdentityRules.test.ts lib/playerIdentity.ts
git add lib/playerIdentityRules.ts lib/playerIdentityRules.test.ts lib/playerIdentity.ts
git commit -m "Player identity on CRM ids: loaders, per-kid session stats, access rule

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Access helpers

**Files:**
- Create: `lib/playerAccess.ts`, `lib/requirePlayer.ts`
- Leave `lib/assertOwnsPlayer.ts` untouched. Its callers keep compiling against it until Task 7 moves them to `assertPlayerAccess` and deletes it.

**Interfaces:**
- Consumes: `getViewerFromRequest(req): Promise<Viewer | null>` (`lib/viewer.ts`), plus Task 2's `parseCrmPlayerId`, `canViewPlayer`, `loadPlayer` and `PlayerIdentity`. Session user fields are `kind`, `crmParentId`, `staffId` and `isAdmin` (`types/next-auth.d.ts`).
- Produces:
  ```ts
  // lib/playerAccess.ts
  export type PlayerAccess =
    | { ok: true; viewer: Viewer; crmPlayerId: number; player: PlayerIdentity }
    | { ok: false; res: Response };
  export async function assertPlayerAccess(req: NextRequest, playerIdParam: string): Promise<PlayerAccess>;

  // lib/requirePlayer.ts
  export type PageViewer = { kind: "parent"; crmParentId: number } | { kind: "staff"; staffId: number };
  export async function requireViewerPage(): Promise<PageViewer>;   // redirect("/login") if none
  export async function requirePlayerPage(playerIdParam: string): Promise<{ viewer: PageViewer; player: PlayerIdentity }>; // notFound() if bad id / not visible
  ```

- [ ] **Step 1: Write `lib/playerAccess.ts`**

```ts
import "server-only";

import type { NextRequest } from "next/server";

import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";
import { canViewPlayer, parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { getViewerFromRequest, type Viewer } from "@/lib/viewer";

export type PlayerAccess =
  | { ok: true; viewer: Viewer; crmPlayerId: number; player: PlayerIdentity }
  | { ok: false; res: Response };

const notFound = (): PlayerAccess => ({ ok: false, res: new Response("Not found", { status: 404 }) });

// Route handlers under /api/players/[playerId]: staff may open any CRM kid; a
// parent only their own kids, and only while their app access is on. Anything
// else, old UUID ids included, is a 404 so ids cannot be probed.
export async function assertPlayerAccess(req: NextRequest, playerIdParam: string): Promise<PlayerAccess> {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return { ok: false, res: new Response("Unauthorized", { status: 401 }) };

  const crmPlayerId = parseCrmPlayerId(playerIdParam);
  if (crmPlayerId === null) return notFound();

  const player = await loadPlayer(crmPlayerId);
  if (!player) return notFound();

  const allowed = canViewPlayer(
    viewer.kind === "staff" ? { kind: "staff" } : { kind: "parent", crmParentId: viewer.crmParentId },
    { parentId: player.parentId, parentAppEnabled: player.parent.appEnabled },
  );
  if (!allowed) return notFound();

  return { ok: true, viewer, crmPlayerId, player };
}
```

- [ ] **Step 2: Write `lib/requirePlayer.ts`**

```ts
import "server-only";

import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";
import { canViewPlayer, parseCrmPlayerId } from "@/lib/playerIdentityRules";

export type PageViewer = { kind: "parent"; crmParentId: number } | { kind: "staff"; staffId: number };

// Server pages: who is looking. The session callback re-checks the database
// every LIVE_CHECK_MS and drops `user` when access is gone, so a revoked login
// lands on /login here within a minute.
export async function requireViewerPage(): Promise<PageViewer> {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (user?.kind === "staff" && typeof user.staffId === "number") {
    return { kind: "staff", staffId: user.staffId };
  }
  if (user?.kind === "parent" && typeof user.crmParentId === "number") {
    return { kind: "parent", crmParentId: user.crmParentId };
  }
  redirect("/login");
}

export async function requirePlayerPage(
  playerIdParam: string,
): Promise<{ viewer: PageViewer; player: PlayerIdentity }> {
  const viewer = await requireViewerPage();
  const crmPlayerId = parseCrmPlayerId(playerIdParam);
  if (crmPlayerId === null) notFound();
  const player = await loadPlayer(crmPlayerId);
  if (!player) notFound();
  const allowed = canViewPlayer(
    viewer.kind === "staff" ? { kind: "staff" } : { kind: "parent", crmParentId: viewer.crmParentId },
    { parentId: player.parentId, parentAppEnabled: player.parent.appEnabled },
  );
  if (!allowed) notFound();
  return { viewer, player };
}
```

- [ ] **Step 3:** Don't touch any caller. `lib/assertOwnsPlayer.ts` stays as it is until Task 7.
- [ ] **Step 4: Type-check, lint and commit**

```bash
npx tsc --noEmit 2>&1 | grep -v "^\.next/" ; npx eslint lib/playerAccess.ts lib/requirePlayer.ts
git add lib/playerAccess.ts lib/requirePlayer.ts
git commit -m "Access helpers on CRM ids: assertPlayerAccess, requirePlayerPage

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Remove what isn't carried

Deleting first means Tasks 5 to 9 don't port code that is going away.

**Files (delete whole directories or files):**
- `app/admin/parent/` and `app/admin/aprent/`
- `app/api/admin/parents/`
- `app/admin/private-sessions/`
- `app/api/admin/crm/parents/` (its only caller is `PrivateSessionsClient`; confirm with `grep -rn "api/admin/crm/parents" app lib` after deleting `private-sessions`)
- `app/admin/orders/`, `app/api/admin/orders/`
- `app/api/players/[playerId]/points/`, `app/api/players/[playerId]/shop/`, `app/api/admin/players/[playerId]/points/`, `app/api/admin/players/[playerId]/shop/`
- `lib/points/`
- `app/api/players/[playerId]/feedback/`, `app/api/admin/players/[playerId]/feedback/`, `app/player/[playerId]/ui/PlayerFeedbackSection.tsx`
- `app/api/admin/players/[playerId]/sessions/` (no caller; it wrote `player_sessions`)
- `app/api/admin/players/[playerId]/auto-notes/` (no caller)

**Modify (remove references only):**
- Every file that renders `<PlayerFeedbackSection` or imports it. Find them with `grep -rn "PlayerFeedbackSection" app`. Remove the import and the element.
- Admin navigation links to `/admin/orders`, `/admin/private-sessions` and `/admin/parent/` / `/admin/aprent/`. Find them with:
  ```bash
  grep -rnE "/admin/(orders|private-sessions|parent/|aprent/)" app lib
  ```
  - Remove `/admin/orders` and `/admin/private-sessions` nav entries outright.
  - Point every `/admin/parent/<id>` link that has a CRM parent id at the CRM contact page: `` `${CRM_BASE_URL}/contacts/${crmParentId}` `` with `target="_blank" rel="noreferrer"`. `CRM_BASE_URL` comes from `@/lib/crmBridge`.
  - These are in `app/admin/group-training/page.tsx`, `app/admin/coach-sessions/ui/CoachSessionsClient.tsx` and `app/admin/coach-players/ui/CoachPlayersClient.tsx`.
  - Where only an old app parent UUID is available, remove the link.
- Anything else `tsc` reports as importing a deleted module. Delete the dead branch of UI it fed. For example, a points badge on a player page: remove the badge and its fetch.

**Steps:**
- [ ] **Step 1:** Delete the files with `git rm -r` on the exact paths listed above.
- [ ] **Step 2:** Fix the references with the greps above until `npx tsc --noEmit` is clean outside `.next/`.
- [ ] **Step 3:** All three must print nothing:
  ```bash
  grep -rnE "lib/points|PlayerFeedbackSection|/api/admin/parents|/admin/aprent|/admin/private-sessions|/admin/orders" app lib middleware.ts
  ```
  ```bash
  grep -rnE "/api/(admin/)?players/\\$\{[^}]+\}/(feedback|points|shop)" app
  ```
  ```bash
  grep -rn "/api/admin/players/[^\"']*/(sessions|auto-notes)" app
  ```
- [ ] **Step 4:** Run `npm test`, `tsc` and `eslint` on the modified files, then commit by file name (`git rm` already staged the deletions): "Remove features not carried to CRM ids: app parent admin, private-sessions accounts, points/shop, feedback, session write-ups, auto-notes".

---

### Task 5: Shared libraries on CRM ids

**Files:**
- Modify: `lib/playerRankData.ts`, `lib/getPlayerRank.ts`, `lib/chat-context.ts`, `lib/openai-chat.ts` (only if it touches player ids), `lib/coachReminders.ts`, `lib/playerPrintSheet.ts`, `lib/adminSms.ts`, `app/admin/reminders/page.tsx`
- Callers of the changed signatures are fixed in Tasks 6 to 8. Here, change only the lib and keep tsc green; see the note at the end of the task.

**Interfaces (produced, exact):**
```ts
// lib/playerRankData.ts
export async function getPlayerSessionCount(crmPlayerId: number): Promise<number>; // = getPlayerSessionStats(id).count
export async function getPlayerMissionsLite(crmPlayerId: number): Promise<MissionLite[]>;
// lib/getPlayerRank.ts
export async function getPlayerRank(crmPlayerId: number): Promise<PlayerRankSummary>;
// lib/chat-context.ts
export async function preparePlayerContext(crmPlayerId: number): Promise<PlayerContextData>;
// lib/playerPrintSheet.ts
export async function getPlayerSheetData(crmPlayerId: number): Promise<PlayerSheetData | null>;
// lib/adminSms.ts
export async function getPlayerContact(crmPlayerId: number): Promise<ContactRow | null>;
// lib/coachReminders.ts
export async function closeRemindersForPlayer(crmPlayerId: number): Promise<number>;
```

**How to rewrite each query (the same recipe applies in every later task):**

| Old | New |
|---|---|
| `FROM players p WHERE p.id = ${playerId}` | `loadPlayer(crmPlayerId)` from `@/lib/playerIdentity`, or in SQL: `FROM crm_players pl LEFT JOIN player_details d ON d.crm_player_id = pl.id WHERE pl.id = ${crmPlayerId}` |
| `JOIN parents pa ON pa.id = p.parent_id` | `JOIN crm_parents pa ON pa.id = pl.parent_id` |
| `WHERE player_id = ${playerId}` on a training table | `WHERE crm_player_id = ${crmPlayerId}` |
| `p.team_level` / `p.primary_position` / `p.profile_photo_url` / `p.long_term_development_notes` | `pl.team` / `d.position` / `d.photo_url` / `d.notes` |
| `p.birthdate`, `p.birth_year`, `p.age` | `coalesce(pl.birthday, d.birthdate)`; derive year and age with `lib/playerAge.ts` |
| `LEFT JOIN players app ON app.crm_player_id = X … WHERE r.player_id = app.id` (coach reminders, reminders page) | drop the `players` join and use `WHERE r.crm_player_id = X` |
| session count via `parents.crm_parent_id` | `getPlayerSessionStats(crmPlayerId)` |

- **Specific to `lib/chat-context.ts`.** Drop the `player_sessions` read, because the table is not carried. Feed `sessions_snapshot` from `listPlayerSessions(crmPlayerId, 20)`, mapped to `{ date, title, location, source }`. Build the player block from `loadPlayer`. Keep the `PlayerContextData` field names; fill the ones that no longer exist with `null`.
- **Specific to `lib/coachReminders.ts`.** Read every block that joins `players app`. There are at least three, near lines 83, 133 and 182. Each looks for an existing coaching report or test by `r.player_id = app.id`; it becomes `r.crm_player_id = <outer>.crm_player_id`.
  - Expected effect at cutover: kids whose old baseline lives only on old rows will get a fresh "baseline" reminder. That is the agreed fresh start, so say so in the commit message.
- **tsc stays green.** The callers still pass the old string ids. In each changed lib, temporarily accept `crmPlayerId: number | string` and convert at the top with `const id = typeof crmPlayerId === "number" ? crmPlayerId : parseCrmPlayerId(crmPlayerId)`. Return the empty or null result when the id is `null`, so an old UUID can't reach SQL as an int.
  - Task 9 narrows every one back to `number`.
  - Note this in the report.

- [ ] **Step 1:** Rewrite the libs with the recipe.
- [ ] **Step 2:** Run each rewritten SELECT once read-only, for `crm_players.id = 50`, from a throwaway script, then delete the script. Expected: no SQL errors. Empty result sets are fine.
- [ ] **Step 3:** Run `npm test` and `tsc`, then `eslint` on each changed file. Commit by file name: "Shared player libraries on CRM ids (rank, chat context, print sheet, SMS, coach reminders)".

---

### Task 6: Parent pages

**Files:**
- `app/players/page.tsx`, `app/players/ui/*` (including `ParentAccountSettings.tsx`)
- `app/player/[playerId]/layout.tsx`, `page.tsx`, `goals/page.tsx`, `progress/page.tsx`, `rank/page.tsx`, `reports/page.tsx`, `settings/page.tsx`, `uploads/page.tsx`
- `app/player/[playerId]/ui/*`
- `app/welcome/page.tsx`, but only if it still reads `session.user.id`

**Rules:**
- Every server `page.tsx` and `layout.tsx` under `app/player/[playerId]` starts with `const { viewer, player } = await requirePlayerPage(playerId);`.
  - Remove its own `players` query and its redirect-on-missing logic.
  - A missing or other family's kid is now a 404, which matches the spec ("Old UUID URLs return 404").
- `isAdmin` on those pages becomes `viewer.kind === "staff"`.
- **`app/players/page.tsx`:**
  - Parent: `listPlayersForParent(viewer.crmParentId)`.
  - Staff: `listAppPlayers(searchParams.q)`, with a plain GET search form, `<input name="q">`, above the list.
  - The page uses `requireViewerPage()` and no longer queries `parents`. The parent's name, email and phone for the header and settings come from `crm_parents` by `viewer.crmParentId` (one small query in the page).
  - Links go to `/player/${player.id}`.
- **`ParentAccountSettings.tsx`:** show name, email and phone read-only, with the line "To change these, contact Coach David." Keep the change-password form, which posts to `/api/parents/me` and already works on `app_logins`. Remove the email/phone edit form and its PATCH call.
- **`PlayerSessions.tsx`:** render the `PlayerSessionRow[]` returned by the rewritten `/api/players/[playerId]/sessions` (Task 7): `{ sessions: [{ source, sessionId, date, title, location }] }`.
  - Show date (local, `America/Phoenix`), title (fall back to "Training session"), location, and a small "First session" tag when `source === "first"`.
  - No write-up text.
- **`PlayerSidebar` and the header** use `player.team`, `player.position`, `player.age` and `player.photoUrl`.
- **`settings/page.tsx`:**
  - Edits only `player_details` fields: position, secondary position, foot, photo, strengths, focus areas, shirt size and location, through `PATCH /api/players/[playerId]` (Task 7).
  - Shows the CRM fields (name, birthday, team) read-only.
  - The birthday field is editable only when the CRM has none. Use `player.crmBirthday` (from Task 2) to decide.
- **Client components** keep `playerId` as the string from the URL; it is already the CRM id. Change nothing that only passes it into fetch URLs.

- [ ] **Step 1:** Rewrite the pages and components with the rules above.
- [ ] **Step 2:** This grep must print nothing:
  ```bash
  grep -rnE "FROM (players|parents)\b|JOIN (players|parents)\b|session\.user\.id|team_level|primary_position|profile_photo_url" app/players app/player app/welcome
  ```
- [ ] **Step 3:** Run `npm test` and `tsc`, then `eslint` on the changed files. Commit by file name: "Parent pages on CRM ids; account contact details read-only; Sessions tab from the CRM".

---

### Task 7: Parent APIs

**Files:**
- `app/api/players/[playerId]/**` (every remaining `route.ts`)
- `app/api/signed-documents/route.ts`
- `app/private-training-waiver/page.tsx`, `app/private-training-waiver/WaiverSigningForm.tsx`
- `app/api/cron/birthday-text/route.ts`
- `app/ui/VideoCard.tsx`
- Delete `lib/assertOwnsPlayer.ts` once no caller imports it.

**Rules (on top of the Task 5 recipe):**
- **Every handler** starts with:
  ```ts
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId); // from @/lib/playerAccess
  if (!auth.ok) return auth.res;
  const { crmPlayerId, viewer } = auth;
  ```
  Then it uses `crmPlayerId` in SQL. `auth.parentId` is gone:
  - for a parent writer: `viewer.kind === "parent" ? viewer.crmParentId : null`
  - for staff: `viewer.staffId`
- **INSERTs into training tables** write `crm_player_id`, not `player_id`:
  - `player_call_requests` writes `crm_player_id` and `crm_parent_id`.
  - `signed_documents` writes `crm_player_id` and `crm_parent_id`.
  - `videos/recommend` writes `recommended_by_crm_parent_id`, and its "already recommended" check reads that column.
- **ON CONFLICT targets:**
  - `video_engagement` → `ON CONFLICT (crm_player_id, video_id)`
  - `challenge_submissions` → `ON CONFLICT (challenge_id, crm_player_id)`
  - `player_conversations` → `ON CONFLICT (crm_player_id)`
- **Child tables reached through a parent row** (`player_goal_steps` via `player_period_goals`, `player_chat_messages` and `player_chat_context_snapshots` via `player_conversations`): check ownership with a join on the parent row's `crm_player_id = ${crmPlayerId}`.
- **`app/api/players/[playerId]/route.ts`:**
  - GET returns the `PlayerIdentity` fields under the response's existing keys.
  - PATCH upserts `player_details` only, with `INSERT … ON CONFLICT (crm_player_id) DO UPDATE` and `updated_at = now()`. It accepts `position`, `secondary_position`, `dominant_foot`, `photo_url`, `strengths`, `focus_areas`, `shirt_size`, `location`, and `birthdate` only while `crm_players.birthday IS NULL`; otherwise 400 "Birthday is set in the CRM.".
  - It never writes `crm_players`.
- **`sessions/route.ts`:** `return Response.json({ sessions: await listPlayerSessions(crmPlayerId) })`.
- **`rank/route.ts`** and anything else that calls the Task 5 libs passes `crmPlayerId` (a number).
- **`signed-documents` and the waiver page:**
  - Look up the parent with `crm_parents` by the viewer's `crmParentId`.
  - Look up the kids with `listPlayersForParent`.
  - Store `crm_parent_id` and `crm_player_id`.
- **`cron/birthday-text`:** birthdays come from `coalesce(crm_players.birthday, player_details.birthdate)`. Contacts come from `crm_parents`, limited to parents with `app_enabled = true`, which matches who the old `parents` table held. Keep the cron's auth check as it is.

- [ ] **Step 1:** Rewrite the routes.
- [ ] **Step 2:** All three must print nothing:
  ```bash
  grep -rnE "(FROM|JOIN|INTO|UPDATE)[[:space:]]+(players|parents)\b|auth\.parentId|[^_]player_id[[:space:]]*=[[:space:]]*\\$\{" app/api/players app/api/signed-documents app/private-training-waiver app/api/cron app/ui/VideoCard.tsx
  ```
  ```bash
  grep -rn "ON CONFLICT (player_id\|ON CONFLICT (challenge_id, player_id" app lib
  ```
  ```bash
  grep -rn "assertOwnsPlayer" app lib
  ```
- [ ] **Step 3:** Run every rewritten SELECT once read-only with `crm_player_id = 50`, from a throwaway script, then delete it. Don't run INSERT, UPDATE or DELETE statements.
- [ ] **Step 4:** Run `npm test` and `tsc`, then `eslint` on the changed files. Commit by file name: "Parent APIs on CRM ids".

---

### Task 8: Admin tools

**Files:**
- `app/admin/player/[playerId]/**` (page, preview, `ui/*`), `app/admin/players/page.tsx`, `app/admin/ui/AdminClient.tsx`, `app/admin/ui/AdminVideos.tsx`
- `app/admin/coach/add-{goal,report,tests}/**`, `app/admin/challenges/**`, `app/admin/video-reports/page.tsx`, `app/admin/reminders/page.tsx` (if Task 5 left anything)
- `app/admin/coach-players/**`, `app/admin/coach-sessions/**`, `app/admin/group-training/page.tsx`
- `app/api/admin/players/[playerId]/**` (every remaining `route.ts`), `app/api/admin/challenges/**`, `app/api/admin/videos/**`, `app/api/admin/video-reports/route.ts`, `app/api/admin/coach-players/[crmPlayerId]/route.ts`

**Rules (on top of the Task 5 recipe):**
- **Admin API handlers** keep their `assertAdmin` call first. Then:
  ```ts
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });
  ```
  Staff ids come from `getAdminStaffId(req)`, as the plan 2 callers already do.
- **Admin server pages** keep `requireStaffPage()` first. Then they use `parseCrmPlayerId` and `loadPlayer`, and call `notFound()` on a miss.
- **`app/admin/players/page.tsx` and `AdminClient`'s player list** use `listAppPlayers(q)`, with the same search form as `/players`. Links: `/admin/player/${p.id}`.
- **`AdminPlayerClient`:**
  - Remove the six rating fields and their notes, plus the auto-notes button, if any is left after Task 4.
  - Its PATCH (`/api/admin/players/[playerId]`) upserts `player_details` only, with the same field list as the parent PATCH plus `notes` and `in_privates`.
  - Name, birthday, team and gender show read-only, with a link to the CRM contact (`${CRM_BASE_URL}/contacts/${player.parentId}`).
- **`coach/add-{goal,report,tests}`:** the player picker lists `listAppPlayers()` and posts the CRM id; the APIs insert `crm_player_id`.
- **Challenges:** submission lists join `crm_players` for names, and the review endpoints key on `(challenge_id, crm_player_id)`.
- **`video-reports`:** report rows show the kid from `crm_players` by `crm_player_id`; resolving writes `resolved_by_staff_id`, which plan 2 already does.
- **`AdminVideos` and `/api/admin/videos`:** expose `recommended_by_crm_parent_id` under the response key `recommended_by_parent_id`, as text.
- **`coach-players`, `coach-sessions`, `group-training`:**
  - Replace every `LEFT JOIN parents pa ON pa.crm_parent_id = p.id` (used to find "has an app account") with `p.app_enabled`.
  - Replace every link to an app player (`/player/<uuid>` or `/admin/player/<uuid>`) with the CRM id.
  - `group-training` reads `player_signups.crm_player_id`. The 28 signups with no CRM player show without a link.
- **`/api/admin/coach-players/[crmPlayerId]`:** remove its `UPDATE players` mirror block. It writes `player_details` only, and `notes` only into `player_details.notes`.

- [ ] **Step 1:** Rewrite.
- [ ] **Step 2:** Run every rewritten SELECT once read-only against `crm_players.id = 50`, then delete the script.
- [ ] **Step 3:** This must print nothing:
  ```bash
  grep -rnE "(FROM|JOIN|INTO|UPDATE)[[:space:]]+(players|parents)\b|_rating\b|auto-notes" app/admin app/api/admin
  ```
- [ ] **Step 4:** Run `npm test` and `tsc`, then `eslint` on the changed files. Commit by file name: "Admin player tools on CRM ids; skill ratings removed".

---

### Task 9: Group sessions, booking and the final sweep

**Files:**
- `lib/groupSessions.ts`, `app/api/group-sessions/checkout/route.ts`, `app/group-sessions/[id]/page.tsx`, `app/group-sessions/[id]/SessionCheckoutForm.tsx`
- `types/next-auth.d.ts`, `lib/auth.ts`, plus any file `tsc` reports once `id` is removed from the session type
- Every lib Task 5 widened to `number | string`

**Rules:**
- **`provisionParentAndPlayerForGroupSignup`:**
  - Delete every statement that reads or writes `parents` or `players`, `generatePortalPassword`, and the `portalPassword` / `existingParentId` inputs.
  - Keep the CRM upserts (`crm_parents`, `crm_players`) as they are.
  - Return `{ crmParentId: number; crmPlayerId: number }` and update `GroupSignupProvisionResult` to match.
  - `player_signups` rows store `crm_player_id`.
- **Checkout route:**
  - Remove the password requirement, the generated password, and `parent_portal_password` from Stripe metadata and from any email or SMS text.
  - A parent who is logged in (`getViewerFromRequest`, `kind === "parent"`) gets their name, email and phone from `crm_parents`, and their kids from `listPlayersForParent`.
  - "Already signed up" is checked by `player_signups.crm_player_id`.
- **`SessionCheckoutForm`:** remove the password and confirm-password fields and their validation. Remove any copy that promises an app login, such as "create your portal account". Replace it with "Coach David will send you app access after your first session."
- **Group session `[id]/page.tsx`:** pre-fill from `requireViewerPage`-style session data, but don't redirect: the page is public. Use `getServerSession`; if `user.kind === "parent"`, load `crm_parents` by `user.crmParentId` and the kids by `listPlayersForParent`.
- **Sweep:**
  1. Delete `id` from `Session["user"]` in `types/next-auth.d.ts`, and stop setting it in `lib/auth.ts`'s session callback.
  2. Fix every `tsc` error. A logged-in check becomes `session?.user?.kind`. Any database use of the old id must already be gone; if `tsc` finds one, rewrite it with the Task 5 recipe.
  3. Narrow every Task 5 `number | string` parameter back to `number` and remove the conversion shims.
- **Final gates.** All four must print nothing:
  ```bash
  grep -rnE "(FROM|JOIN|INTO|UPDATE)[[:space:]]+(players|parents)\b" app lib middleware.ts
  ```
  ```bash
  grep -rnE "session\.user\.id|token\.sub" app lib middleware.ts
  ```
  ```bash
  grep -rnE "portalPassword|generatePortalPassword|parent_portal_password" app lib
  ```
  ```bash
  grep -rn "number | string" lib/playerRankData.ts lib/getPlayerRank.ts lib/chat-context.ts lib/playerPrintSheet.ts lib/adminSms.ts lib/coachReminders.ts
  ```
- [ ] **Step 1:** Rewrite the group-session code.
- [ ] **Step 2:** Run the sweep.
- [ ] **Step 3:** Run the gates.
- [ ] **Step 4:** Run `npm test`, then `npx next build`. The build must succeed. It also regenerates `.next/types`, so stale errors for routes deleted in plan 2 and Task 4 go away. Then run `tsc` with no filter; it must be fully clean now.
- [ ] **Step 5:** Commit by file name: "Group-session checkout makes CRM contacts only; session id removed; no reads of old parents/players".

---

### Task 10: CRM repo reads app data by CRM id

**Repo:** `/Users/davidfales/davids-soccer-training-crm`.
- Run `git switch -c crm-cutover main` first.
- Leave the untracked `staff-sessions-other-coaches.csv` alone.

**Files:**
- `app/api/logic/route.ts`
- `app/api/email-blast/route.ts`
- `app/api/cron/send-reminders/route.ts`

**Changes:**
- **`app/api/logic/route.ts`:**
  - Delete the `players` lookup, `appLinksResult`.
  - The tests query becomes `SELECT t.id::text AS id, t.crm_player_id, t.crm_player_id::text AS player_id, … FROM player_tests t WHERE t.crm_player_id = ANY($1::int[])`.
  - The profiles query becomes `SELECT DISTINCT ON (pr.crm_player_id) … FROM player_profiles pr WHERE pr.crm_player_id = ANY($1::int[]) ORDER BY pr.crm_player_id, pr.computed_at DESC, pr.created_at DESC`.
  - The photo comes from `player_details.photo_url` (`SELECT crm_player_id, photo_url FROM player_details WHERE crm_player_id = ANY($1::int[])`).
  - Wherever `app_player_id` builds an app link, use the CRM player id: `` `${TRAINING_APP_URL}/admin/player/${crmPlayerId}` ``.
  - Show the link only when the kid's parent has `app_enabled`. Read `crm_parents.app_enabled` in the query that already loads the kids.
  - Update the table-status checks (`canUseAppLinks`, `has_player_tests`, `has_player_profiles`) so they look for the `crm_player_id` columns instead of `players.crm_player_id`.
- **`app/api/email-blast/route.ts`:** delete the `app_rows` CTE and its `UNION ALL`. App users are CRM parents now and are already in `crm`.
- **`app/api/cron/send-reminders/route.ts`:**
  - In `fetchAppReminderContext`, delete the `players` lookup.
  - Every later query that used `appPlayerId` against an app table (`player_id = $n`) uses `crm_player_id = $n` with `crmPlayerId`.
  - Any app URL uses the CRM id.
  - Return `null` (no app context) when the kid's parent doesn't have `app_enabled`.
  - Update `getAppTableStatus` the same way as in `logic/route.ts`.
- **Checks:**
  - Run `npx tsc --noEmit` and `npx eslint` on the three files.
  - Run the rewritten SELECTs once read-only for `crm_player_id = 50` with a throwaway script that uses the CRM's `DATABASE_URL` from its `.env`. Delete the script afterwards.
  - This must print nothing:
    ```bash
    grep -rnE "(FROM|JOIN)[[:space:]]+(players|parents)\b" app lib
    ```
- **Commit in the CRM repo** by file name: "Read training-app data by CRM player id (logic, email blast, reminders)", with the same trailer. Don't push.

---

### Task 11: Cutover prep (archive refresh and checklist)

**Files:**
- Modify: `scripts/archive-legacy-identity.mjs`
- Modify: this plan, the "Cutover checklist" section below (tick nothing; it is run at cutover)

- [ ] **Step 1: Add `--refresh` to the archive script.**
  - With `--refresh`, the script drops and re-creates every `legacy.<table>` copy in one transaction, by running `DROP TABLE IF EXISTS legacy.X; CREATE TABLE legacy.X AS SELECT * FROM public.X;` for each table in its existing list. It then re-checks row counts against `public` and commits only if every count matches. Otherwise it rolls back and exits 1.
  - Without the flag, it behaves exactly as before.
  - Use the `Pool` client from `@neondatabase/serverless`, so the transaction holds across statements.
  - Don't run it with `--refresh` now. It is a production write, and it runs at cutover.
- [ ] **Step 2: Test it without writing.** Add a `--dry-run` flag that only prints the statements and the current `public` counts. Run `node scripts/archive-legacy-identity.mjs --refresh --dry-run` and check that it lists every table and writes nothing.
- [ ] **Step 3:** Commit: "Archive script: --refresh for the cutover re-copy".

---

## Live test (the controller runs this after Task 11)

Run it on a local dev server against production, with the plan 2 fixture `.superpowers/sdd/login-fixture.mjs`, extended:
- Add `player <crmPlayerId>` to write a `player_tests` row and a `player_goals` row for that kid. Record their ids in the fixture state.
- Make `down` delete those rows by the recorded ids.

Use test contact #105 (kid 50) and staff #4. Migration 0059 must be applied first.

1. Log in as the parent and finish `/welcome`. `/players` shows exactly the CRM kids of #105.
2. On `/player/50`:
   - The header shows the CRM name, team and age.
   - The Sessions tab matches the Task 2 hand count.
   - The rank page loads.
   - The test and goal fixture rows show.
3. `/player/<a CRM kid of another family>` returns 404. `/player/<an old UUID>` returns 404. `/api/players/<other kid>/tests` returns 404.
4. Settings:
   - Change position and foot, then reload. Check that the `player_details` row changed.
   - The birthday field is locked when the CRM has a birthday.
5. As staff:
   - `/admin/players` lists app-enabled kids, and the search finds a kid whose parent is not app-enabled.
   - `/admin/player/50` loads and has no rating fields.
   - Add a test through `/admin/coach/add-tests` for kid 50. It appears for the parent, and the row has `crm_player_id = 50` and `player_id IS NULL`. Record its id for teardown.
6. Run the group-session checkout form up to the Stripe redirect only. The form has no password field. Don't pay.
7. Turn access off for #105 in the fixture. The parent's API calls return 401, and `/player/50` sends them to `/login` within 60 s.
8. Teardown: run fixture `down`, then delete the step 5 test row by its id. Check that the totals match the snapshot taken before step 1.

In the CRM, at `localhost:3001`: the logic page for kid 50 shows the fixture test, and the "open in app" link goes to `/admin/player/50`.

## Cutover checklist (plans 2 + 3 ship together)

Each step needs the user's go-ahead.

1. Read-only check: no `app_enabled` parent shares staff #4's email or phone. Keep #105 off, or change its email. Fix #130 in the CRM before inviting that family.
2. Apply migration 0059, if it isn't already applied.
3. In the CRM, send staff invites (David first) within 7 days before the deploy. `TRAINING_APP_URL` is already set in the CRM's production env (done 2026-12-16), so the button works; that is also why no real family may be invited before step 7.
3a. Tell the coaches: training history starts fresh, so for up to about 35 kids (report reminders) and 56 kids (test reminders), reminders that old reports and tests had satisfied will reappear after the deploy. Old rows on 2026-12-16: 627 tests, 83 reports, none with `crm_player_id`.
4. Run `node scripts/archive-legacy-identity.mjs --refresh` (production write). It re-copies `parents` / `players` and the history tables as they stand now.
5. Deploy a training-app preview from `crm-cutover`. Log in there as staff and open `/admin`.
6. Rotate `AUTH_SECRET` in Vercel production. This is a persistent config change, so get the user's OK. It signs everyone out.
6a. Read-only: confirm `videos.recommended_by_crm_parent_id` exists, which shows 0059 is applied. Without it, the admin video library and parent recommendations return 500.
7. Merge the app's `crm-cutover` into `main`, push, and let Vercel deploy. Merge and push the CRM's `crm-cutover` the same way.
8. Smoke test:
   - staff login, then `/admin/players`
   - a parent invite end to end on a real family the user chooses
   - the CRM logic page
9. Only then invite families from the CRM.

**Cleanup (separate change, weeks later):**
- Drop the old `player_id` / `parent_id` columns, `public.players`, `public.parents`, the `points_*` tables, `player_feedback`, `player_sessions`, `player_group_scores`, and `player_details.long_term_development_notes`.
- Run `node scripts/archive-legacy-identity.mjs --refresh` again right before the cleanup migration. The old app keeps writing rows between the cutover archive and the deploy, and the cleanup drops the columns that link them.
- Drop `legacy.parents.password_hash`.
- Delete the dead routes from the 2026-12-16 audit: `/api/admin/booking-locations` and `/api/admin/players/[playerId]/goals/[goalId]` if still uncalled.

## Outcome (2026-12-16)

The app was built on `crm-cutover` (`c531485..9b930ac`) and the CRM on `crm-cutover` (`7518332`). Neither branch is pushed. All 11 tasks passed review. The final review's verdict was "Ready with fixes", and those fixes are in `9b930ac`.

Migration 0059 is **applied** to production.

The live test passed. It used contact #105 with kid 50, and staff #4. Afterwards, every table total matched the snapshot taken before the test.

Three things were not exercised end to end:
- the CRM logic page, because it needs a CRM login
- the birthday lock, because kid 50 has no CRM birthday
- the group checkout UI, because no group session is upcoming; the code has no password field

Check all three on the preview deploy at cutover.

**Cleanup applied 2026-12-16:** app change deployed (3eb4391), `--refresh` re-run, then 0060 applied. Old tables and id columns dropped, 192 `coach_reminders.done_by` values saved to `legacy.coach_reminders_done_by`, `legacy.parents.password_hash` dropped. Untracked `scripts/add-training-session.mjs` (wrote `player_sessions`) no longer works.
