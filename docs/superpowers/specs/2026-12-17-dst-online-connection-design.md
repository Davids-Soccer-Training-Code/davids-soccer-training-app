# DST Online connection — design

Date: 2026-12-17. Repos: training app (`davids-private-training-app`, live at app.davidssoccertraining.com) and DST Online (`dst-online`, live at online.davidssoccertraining.com). Locally: app on :3000, DST Online on :3001.

## Goal

A Complete Player Program family gets a one-time code inside the app, uses it on DST Online (signed in or after creating an account) to unlock The Complete Player Program course, and from then on the app shows that player's course progress — lessons, dates, certificate — to the family and the coach. Lesson content stays on DST Online.

## Decisions (from the brainstorm)

- **Who gets codes:** automatic for players whose active package is `complete_player_program`. No coach step.
- **Siblings:** one DST Online account per kid. One account links to one app player for this course, and one app player links to one account.
- **What the app shows:** lesson progress, coach view, each completed lesson on the calendar, certificate. Content stays in DST Online.
- **Access lifetime:** once unlocked, the course stays unlocked forever on that DST account. The coach can unlink (wrong account); a fresh code then appears.
- **Shape:** one direction only. The app calls a private DST Online partner API with a shared secret. DST Online stores the codes and links and is the single source of course data. Browsers never call the partner API.

## Why the apps talk over HTTP

The two apps use different databases. DST Online already has its own family accounts (`dst_users`), player profiles (`dst_players`), enrollments with `access_type = 'program'`, per-account lesson progress (`dst_lesson_progress`, lessons 1–12), and certificates. Today the course unlock compares the typed code with `COMPLETE_PLAYER_PROGRAM_ACCESS_CODE`, which defaults to `"test"`, so anyone with the shared code gets in.

## DST Online changes

### Migration `0019_app_access_codes.sql`

```sql
CREATE TABLE dst_access_codes (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                TEXT NOT NULL UNIQUE,          -- normalised, e.g. CPP7KQ4M9XA
  app_player_id       INTEGER NOT NULL,              -- crm_players.id in the app
  course_id           UUID NOT NULL REFERENCES dst_courses(id) ON DELETE CASCADE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  redeemed_at         TIMESTAMPTZ,
  redeemed_by_user_id UUID REFERENCES dst_users(id) ON DELETE SET NULL,
  revoked_at          TIMESTAMPTZ
);
-- at most one open (unused, unrevoked) code per player and course
CREATE UNIQUE INDEX dst_access_codes_open_uidx
  ON dst_access_codes (app_player_id, course_id)
  WHERE redeemed_at IS NULL AND revoked_at IS NULL;

CREATE TABLE dst_app_links (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_player_id INTEGER NOT NULL,
  user_id       UUID NOT NULL REFERENCES dst_users(id) ON DELETE CASCADE,
  course_id     UUID NOT NULL REFERENCES dst_courses(id) ON DELETE CASCADE,
  code_id       UUID REFERENCES dst_access_codes(id) ON DELETE SET NULL,
  linked_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlinked_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX dst_app_links_player_uidx ON dst_app_links (app_player_id, course_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX dst_app_links_user_uidx   ON dst_app_links (user_id, course_id)       WHERE unlinked_at IS NULL;

CREATE TABLE dst_code_attempts (
  user_id      UUID NOT NULL REFERENCES dst_users(id) ON DELETE CASCADE,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX dst_code_attempts_user_idx ON dst_code_attempts (user_id, attempted_at DESC);
```

Additive only. Existing `program` enrollments keep their access.

### Codes (`lib/access-codes.ts`, pure parts unit tested)

- Format shown to people: `CPP-XXXX-XXXX`. Eight characters from Crockford base32 without confusable letters (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`), from `crypto.getRandomValues` — 40 bits.
- Normalise before storing and comparing: uppercase, drop spaces and dashes, map `O→0`, `I/L→1`, strip a leading `CPP`.
- Redeeming on the course page, in one transaction:
  1. Rate limit: refuse when the account has 10 or more attempts in the last hour ("Too many tries. Wait an hour and try again."). Record the attempt.
  2. Find an open code for this course. None → "That access code is not valid."
  3. If this account already has an active link for the course to a different player → "This DST Online account is already connected to another player. Each player needs their own account."
  4. If the player already has an active link to a different account → "This player is already connected to another DST Online account. Ask your coach to unlink it."
  5. Mark the code redeemed, insert the link, `unlockProgramCourse(userId, courseId)` (existing), revalidate the course paths.
- Remove the `COMPLETE_PLAYER_PROGRAM_ACCESS_CODE` env comparison and its `"test"` default from `app/app/courses/[slug]/actions.ts`. Update the code-box copy to say the code comes from the DST app's "DST Online" page.

### Partner API (`app/api/partner/…`)

Every route checks `Authorization: Bearer <DST_PARTNER_SECRET>` with a constant-time compare and returns 401 otherwise; 503 when the secret is not configured. Route handlers only; not under the `/app` auth matcher. The course is always The Complete Player Program (looked up by `COMPLETE_PLAYER_PROGRAM_SLUG`). `{appPlayerId}` must be a positive integer.

- `POST /api/partner/players/{appPlayerId}/code` — if the player has an active link, return `{ linked: true }`. Otherwise return the open code, creating one if none (retry on the unique index). Response `{ linked: false, code: "CPP-7KQ4-M9XA" }`.
- `GET /api/partner/players/{appPlayerId}` — the player's state:
  ```json
  {
    "link": { "email": "pa***@gmail.com", "linkedAt": "2026-12-17T18:02:11Z" } | null,
    "code": "CPP-7KQ4-M9XA" | null,
    "course": { "title": "The Complete Player Program", "url": "https://online.davidssoccertraining.com/app/courses/complete-player-program", "totalLessons": 12 },
    "lessons": [ { "number": 1, "title": "Know Yourself as a Player", "completedAt": "2026-12-18T01:15:00Z" } ],
    "nextLesson": { "number": 2, "title": "…" } | null,
    "certificate": { "serial": "…", "issuedAt": "…", "url": "https://online.davidssoccertraining.com/verify/…" } | null
  }
  ```
  `lessons` lists completed lessons only (from `dst_lesson_progress` for the linked account); titles from `COMPLETE_PLAYER_CURRICULUM`. The email is masked (first two characters, or just the first when the local part is two or fewer, then `***`, then the domain).
- `DELETE /api/partner/players/{appPlayerId}/link` — set `unlinked_at` on the active link and revoke any open code. The account keeps its enrollment. 204.

## App changes

### Settings

`DST_ONLINE_URL` (`http://localhost:3001` locally, `https://online.davidssoccertraining.com` in production) and `DST_PARTNER_SECRET` (same value in both apps). The hard-coded DST Online URL constants switch to `DST_ONLINE_URL`.

### Client `lib/dstOnline.ts` (server-only)

- `getDstState(crmPlayerId): Promise<DstState | null>` — `GET` the player, 4-second timeout, cached for 60 seconds per player (`fetch` with `next: { revalidate: 60, tags: ["dst-" + id] }`). Returns `null` when DST Online can't be reached or answers badly; callers show "Couldn't reach DST Online right now."
- `ensureDstCode(crmPlayerId)` — `POST …/code`, only called for players on `complete_player_program`.
- `unlinkDst(crmPlayerId)` — `DELETE …/link`, then `revalidateTag`.
- Response parsing is a pure function with unit tests (bad shapes → `null`).

### Player sidebar

The last item, "DST Online", becomes a button-style internal link to `/player/[id]/online` (no longer an external link). It keeps its icon.

### Page `/player/[id]/online`

- **No Complete Player Program package:** "The DST Online course comes with The Complete Player Program." plus a link to the public DST Online site.
- **Program, not linked:** a card with the code in large type and a Copy button, then two steps:
  1. "Sign in to DST Online" (`{DST_ONLINE_URL}/login?callbackUrl=/app/courses/complete-player-program`) or "Create a DST Online account" (`/signup?callbackUrl=…`). Note: "Each player needs their own DST Online account."
  2. "Enter your code on the course page." Then a "Check connection" button that refreshes the page.
- **Linked:** "Connected to pa***@gmail.com", 12 lesson tiles (done with date, next, locked), last activity, certificate link when earned, "Open course" button.
- **DST Online unreachable:** the error line; the rest of the app page renders.

### Elsewhere

The DST lookup lives in its own cached loader (`lib/program/dst.ts`, `loadDstFor`), not in `loadProgram`, and is used only by the dashboard, the calendar page, the `/online` page and the admin Overview tab. The player layout, film API and other pages never wait on DST Online. Failed GETs are remembered in-process for 30s per player; "Check connection" clears that memory.

- **Dashboard:** the DST Online card shows "Lesson n of 12" and the next lesson when linked; otherwise "Get your code" linking to the new page.
- **Calendar:** each completed lesson becomes an event, kind `online`, colour teal (new legend entry "DST Online"), title "DST Online · Lesson n", detail = lesson title. `rules.ts` `EventKind` and `buildCalendar` gain the kind; date = the Arizona date of `completedAt`.
- **Admin Overview tab:** a "DST Online" card with the same state (code, link, progress, certificate) and an "Unlink" button (confirm "Unlink this DST Online account? The course stays unlocked on it, and a new code appears for this player.").
- **Settings program card:** the DST Online row links to the new page.

## Security

- The secret only lives on both servers; the partner API is server-to-server.
- Codes are single use, 40 bits, with 10 tries per account per hour.
- The partner API exposes only the masked email and course progress, nothing else about the DST account.
- App-side: only staff or the player's own family reach pages that call DST Online (existing `requirePlayerPage` / `requireStaffPage`).

## Testing

- DST Online (vitest): code generation and normalisation, redemption rules (invalid, used, revoked, sibling refusal, already-linked player, rate limit) against the logic layer; partner auth (missing/wrong/right secret).
- App (`tsx --test`): DST state parsing, calendar events for lessons.
- Local end to end with both apps running (app :3000, DST Online :3001), using DST Online's own database: request a code in the app, sign up on DST Online, redeem, complete a lesson, see it in the app; unlink and see a new code. DST Online's database is separate from the shared production DB; confirm which database its local `.env` points at before any write.

## Out of scope

Other DST Online courses; pushing data from DST Online to the app; per-kid progress inside one DST account.
