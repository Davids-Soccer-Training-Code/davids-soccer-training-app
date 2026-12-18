# DST Online: connect any player, show all courses

Date: 2026-12-17
Builds on: `2026-12-17-dst-online-connection-design.md` (codes, partner API, Complete Player progress).

## Goal

Any player in the app, with or without a package, can connect their app profile to a DST Online account
whenever they like. Once connected, the app shows every course they are enrolled in (with progress where
DST Online tracks it) and the other published courses they could take. Players on The Complete Player
Program get that course unlocked automatically, at connect time or later when they join the program.

## Decisions (from the user)

- Connect with a **button**, not a typed code.
- **One flow for everyone.** Codes stop appearing in the app. Codes already handed out keep working on
  DST Online.
- Unchanged rules: one DST account per app player, only the coach unlinks (from admin), course access is
  kept forever.
- Buying and enrolling in courses stay on DST Online. The app only links there.

## What DST Online looks like today (facts this design relies on)

- A DST account (`dst_users`) is a parent login and can list several kids (`dst_players`). Enrollments
  (`dst_enrollments`) and lesson progress (`dst_lesson_progress`) belong to the account, not a kid.
- `dst_app_links` ties one app player to one DST account and carries a `course_id` (NOT NULL), because a
  link is only made today by redeeming a `CPP-` code.
- Only one course is published today: `complete-player-program`. The design works for any number.
- Only the Complete Player course records per-lesson progress. Other courses have enrollment status only
  (`in_progress` / `completed`).
- `LoginForm` and `SignupForm` honour a same-origin `callbackUrl`.
- App, CRM and DST Online share one live Postgres database.

## 1. Connecting

### Flow

1. On `/player/[id]/online`, a player with no link sees **Connect DST Online**. It submits a server action.
2. The server action (after `requirePlayerPage`) calls a new partner endpoint
   `POST /api/partner/players/{appPlayerId}/connect` with body
   `{ firstName: string, program: boolean }`, where `program` is true when the player's package type is
   `complete_player_program`.
3. DST Online creates a connect token: 32 random bytes, base64url. Only its SHA-256 hash is stored, in
   `dst_connect_tokens`, with the app player id, first name, program flag, `expires_at = now() + 30 min`
   and `used_at`. Creating a new token for a player deletes that player's unused tokens. It returns
   `{ url: "<site>/connect/<token>" }`. If the player is already linked it returns 409 and no token.
4. The app redirects the browser to that URL.
5. `GET /connect/[token]` on DST Online:
   - Unknown, used or expired token: a plain page saying the link expired and to press Connect in the app
     again, with a link back to the app.
   - Not signed in: a page explaining what is happening ("Connect {firstName} in the DST app") with
     **Sign in** and **Create account** buttons, both carrying `callbackUrl=/connect/<token>`.
   - Signed in: a confirm card, "Connect {firstName} in the DST app to this account ({masked email})?",
     with a **Connect** button (form POST to a server action) and a "Use a different account" sign-out
     link.
6. The Connect server action, in one transaction:
   - re-checks the token (exists, unused, unexpired) and locks it (`FOR UPDATE`);
   - refuses if this DST account already links to a different app player ("This DST account is already
     connected to another player"), or if the app player is already linked;
   - inserts `dst_app_links (app_player_id, user_id, code_id NULL, course_id NULL)`;
   - if the token's program flag is true, grants the Complete Player enrollment
     (`access_type = 'program'`, `ON CONFLICT DO NOTHING`);
   - marks the token used.
   Then it redirects to `APP_BASE_URL + /player/{appPlayerId}/online`. `APP_BASE_URL` is a DST Online
   environment variable (`https://app.davidssoccertraining.com` in production, `http://localhost:3000`
   locally). The return address is never read from the request.
7. The app page loads fresh (no-store) state and shows the player as connected.

### Joining the program later

When the app loads DST state for a player on `complete_player_program` whose state is linked but has no
Complete Player enrollment, it calls `POST /api/partner/players/{appPlayerId}/program` (new). That grants
the enrollment if the player is linked (idempotent, 200 with fresh state) and returns 404 when not linked.
The app uses the returned state for that render. It is memoised per player for 60 s like today's code
call, so a failing call does not repeat on every render.

### Codes

- The app stops calling `POST .../code` and stops showing `CodeCard`. `ensureDstCode`,
  `forgetDstCodeAttempt` and the code UI are removed from the app.
- DST Online keeps the code endpoint, `redeemCode` and the course-page code box so codes already handed
  out still work. A code redemption keeps setting `course_id` on its link as today.

### Database (shared live DB: migration `0020_connect_tokens.sql`, run only after the user says yes)

```sql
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
CREATE INDEX IF NOT EXISTS dst_connect_tokens_player_idx ON dst_connect_tokens (app_player_id);

-- A link is now per player, not per course.
ALTER TABLE dst_app_links ALTER COLUMN course_id DROP NOT NULL;
DROP INDEX IF EXISTS dst_app_links_player_uidx;
DROP INDEX IF EXISTS dst_app_links_user_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS dst_app_links_player_active_uidx
  ON dst_app_links (app_player_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dst_app_links_user_active_uidx
  ON dst_app_links (user_id) WHERE unlinked_at IS NULL;
```

No existing rows change. The old unique indexes were per (player, course) and (account, course); with
`course_id` now optional they would not stop duplicates, so they become per player and per account.
On 2026-12-17 there is one active link in total, so the new indexes cannot conflict. Every query on
`dst_app_links` stops filtering by `course_id`.

## 2. What the app shows

### Partner API state (`GET /api/partner/players/{id}`)

Keeps every current field (`link`, `course`, `lessons`, `nextLesson`, `certificate`, `outline`, `code`)
so nothing breaks mid-deploy, and adds:

```ts
courses: Array<{
  slug: string;
  title: string;
  summary: string;
  category: string;
  lessonCount: number;
  isFree: boolean;
  priceCents: number;
  url: string;                       // absolute course URL on DST Online
  status: "active" | "completed" | "available";
  lessonsDone: number | null;        // null when the course does not track lessons
  lastActivity: string | null;       // ISO, latest lesson completion
}>
```

All published courses, enrolled ones first (active, then completed), then available ones in catalogue
order. When not linked, every course is `available`. `link.courseId` is no longer assumed.

The app parser (`lib/dstOnlineParse.ts`) reads `courses` leniently like `outline`: bad entries are
skipped, unsafe URLs drop the entry, a missing array is `[]`.

### `/player/[id]/online`

- **Not connected:** a short pitch (at-home lessons and drills from David's Soccer Training, open to
  everyone), the **Connect DST Online** button, the course list with Free / price labels, and for program
  players a line saying The Complete Player Program unlocks automatically once they connect. The
  "What's inside" Complete Player outline stays for program players.
- **Connected:**
  - header card: connected email (masked), connected since;
  - **Your courses:** a card per enrolled course, Active or Completed. Courses with `lessonsDone` show a
    bar and "n of N lessons"; others show the status only. Each links to the course on DST Online;
  - if enrolled in the Complete Player course: the existing detailed view (up next, modules, certificate);
  - **More on DST Online:** available courses with Free or price and a link. Hidden when empty.
- **Unreachable:** unchanged (message and retry button).
- `not_eligible` goes away: every player can connect.

### Elsewhere

- Dashboard DST card: not connected → "Connect DST Online" link to the page; connected → "Connected ·
  n active courses", plus the Complete Player line ("Lesson n of 12 · Next: …") when enrolled.
- Calendar: unchanged source (Complete Player lesson completions), now shown for any linked player.
- Admin Overview card: connected email, the course list with status/progress, Unlink. The unlink confirm
  text drops the "new code appears" sentence.
- Sidebar DST Online link: unchanged.

## Error handling

- Partner calls keep the 4 s timeout and 30 s failure memo; unreachable → existing message.
- `connect` returning 409 (already linked): the app reloads the page, which shows the connected state.
- Any other connect failure: the page shows "Couldn't start the connection. Try again."
- DST connect page: expired / used / unknown token, already-linked account and already-linked player each
  get a plain message and a link back to the app. No stack traces or ids shown.

## Security

- Tokens: 256-bit random, single use, 30 minute expiry, stored only as SHA-256 hashes, bound to one app
  player. The connect POST runs as a server action with the DST session (same-origin, NextAuth cookie).
- The partner endpoints keep the shared bearer secret and constant-time compare.
- The app only offers Connect on pages the viewer may already see (`requirePlayerPage`).
- The redirect back to the app uses `APP_BASE_URL` from DST Online's config only.
- The confirm screen shows the kid's first name and a masked email, nothing else.

## Testing

- DST Online (vitest): token creation (hash stored, old unused tokens removed, 409 when linked);
  token check (unknown, used, expired, valid); connect (links, grants course only when program, refuses
  an account linked to another player, marks used, idempotent under a second POST); program grant
  endpoint; `courses` ordering and `lessonsDone` for tracked vs untracked courses.
- App (node:test): parser for `courses` (valid, bad entries skipped, unsafe URL dropped, missing → `[]`).
- End to end on localhost (app :3000, DST Online :3001) against the shared DB, with snapshot-before and
  delete-by-id cleanup: connect a player with no package, confirm no course is granted; connect a program
  player, confirm the course unlocks; unlink from admin; reconnect.

## Out of scope

- Buying or enrolling in courses from the app.
- Per-lesson tracking for courses other than The Complete Player Program.
- Several app kids sharing one DST account.
