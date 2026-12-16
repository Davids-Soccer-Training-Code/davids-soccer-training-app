# CRM-owned login — one parent, one player, one login

## Purpose

Today a family exists twice. The CRM has `crm_parents` / `crm_players`; the
training app has its own `parents` / `players`, joined by optional link columns
(`parents.crm_parent_id`, `players.crm_player_id`). The two drift apart: 140
CRM parents have no app account, 4 self-signups duplicate a CRM parent and see
no kids, 15 of 76 linked kids have a different team on each side, and session
counts are per family because `crm_sessions.player_id` is never filled.

After this change the CRM record **is** the account. The app keeps no parent
or player table of its own. You turn on app access from the CRM contact page
with one button, which emails the parent a temporary password and a login
link. Staff log in through `crm_staff`.

## Decisions (agreed 2026-12-16)

| Question | Decision |
|---|---|
| How far to merge | Full merge. `crm_parents` / `crm_players` are the only parent/player records. No link columns. |
| Existing app logins | Start from zero. Nobody has access after cutover until the CRM button is clicked for them. |
| Existing kid history | Archive it, start fresh. Old tests, reports, goals etc. are preserved in an archive but not shown. |
| First login | Forced: set own password, then fill in each kid's app details, then land on the kids. |
| Staff/admin login | Through `crm_staff`, with a password on that table. |

## 1. Login

### Parent auth columns on `crm_parents` (additive)

| Column | Type | Meaning |
|---|---|---|
| `app_enabled` | `BOOLEAN NOT NULL DEFAULT false` | The "app profile" switch. Login is refused when false. |
| `password_hash` | `TEXT` | bcrypt hash. Holds the temp password until the parent replaces it. |
| `must_finish_setup` | `BOOLEAN NOT NULL DEFAULT false` | True after an invite/reset; cleared when setup is completed. |
| `temp_password_expires_at` | `TIMESTAMPTZ` | Temp password stops working after this (7 days). NULL once the parent sets their own. |
| `app_invited_at` | `TIMESTAMPTZ` | Last time the button sent an invite. |
| `last_login_at` | `TIMESTAMPTZ` | Set on every successful login. Answers "is anyone using this?" in future. |

### Staff auth columns on `crm_staff` (additive)

`password_hash TEXT`, `last_login_at TIMESTAMPTZ`. Every staff member with a
password is an admin in the app. Owner-only sections keep today's owner-code
gate (`OWNER_CODE`, `/admin/unlock`) unchanged.

Staff passwords are set from the CRM staff page with the same temp-password
flow (button → email), minus the kid-details step.

### Login flow (training app, NextAuth credentials)

1. Identifier is email or phone, as today. Phone matching reuses
   `normalizePhoneForLookup`.
2. Check `crm_staff` first (email or phone, `password_hash IS NOT NULL`). On a
   match, the token is `{ kind: "staff", staffId, isAdmin: true }`.
3. Otherwise check `crm_parents` where `app_enabled = true`. If two CRM parents
   share an email or phone, the one with `app_enabled` wins; if more than one is
   enabled, login is refused with "Contact Coach David" (never guess).
4. Reject if `temp_password_expires_at` is in the past and
   `must_finish_setup` is still true (expired invite). Message: "This temporary
   password has expired. Ask Coach David to resend it."
5. Parent token is `{ kind: "parent", crmParentId, mustFinishSetup }`.
6. Write `last_login_at`.

`session.user` exposes `kind`, the CRM id, `isAdmin` and
`mustFinishSetup`. `token.sub` is no longer used as an id.

### Forced setup

Middleware sends a parent with `mustFinishSetup` to `/welcome` for every page
except `/welcome`, its APIs and sign-out. `/welcome` has two steps:

1. **Set your password.** New password twice, minimum 8 characters, must differ
   from the temp one. Clears `temp_password_expires_at`.
2. **Your players.** One card per `crm_players` row under this parent: name and
   birthday shown from the CRM (birthday editable if blank), plus position,
   secondary position, dominant foot and photo. Written to `player_details`.
   Finishing clears `must_finish_setup` and refreshes the session.

A parent with no CRM players skips step 2 and sees "Coach David will add your
player soon" on `/players`.

### Password reset

The existing code-by-SMS/email reset (`parent_password_reset_codes`) is
repointed at `crm_parents` (new `crm_parent_id` column on the codes table; only
for `app_enabled` parents). Staff reset goes through the CRM button.

### Removed

`/signup`, `/api/parents/signup`, `/setup/[token]`, `/api/parents/setup/[token]`,
admin "create parent" and "add player to parent"
(`/api/admin/parents*`, `/admin/parent/*`, `/admin/aprent/*`), and the
`parents`-based authorize path.

## 2. The CRM button

On the CRM contact page (`app/contacts/[id]/page.tsx`), an **App access** box:

- `app_enabled = false` → **Create app account**. Disabled with a reason if
  the parent has no email (the invite is email-only).
- `app_enabled = true` → shows "Active · last login {date | never}", plus
  **Resend / reset password** and **Turn off app access**.

`POST /api/parents/[id]/app-access` in the CRM, cookie-authenticated like the
CRM's other routes:

1. Generate a 10-character temp password from an unambiguous alphabet (no
   0/O/1/l/I) with `crypto.randomInt`.
2. bcrypt-hash it (add `bcryptjs` to the CRM, cost 10 to match the app).
3. `UPDATE crm_parents SET app_enabled = true, password_hash, must_finish_setup = true, temp_password_expires_at = now() + 7 days, app_invited_at = now()`.
4. Send the email through the CRM's existing `lib/email.ts` `sendEmail`.
5. If the email fails, the row is still updated and the response returns
   `emailSent: false` with the error, and the temp password is shown once in
   the CRM so you can text it yourself. It is never stored in plain text.

`DELETE` on the same route sets `app_enabled = false` (keeps the hash, so
turning it back on and resending works).

The email:

> **Subject:** Your David's Soccer Training app account
>
> Hi {parent first name}, Coach David set up your training app account.
>
> Log in: {APP_URL}/login
> Email: {email}
> Temporary password: **{temp}** (works for 7 days)
>
> After logging in you'll pick your own password and fill in a few details
> about {player names}.

`APP_URL` is a new CRM env var (`TRAINING_APP_URL`).

Writing `crm_parents` from the CRM keeps to the existing rule: the CRM owns
`crm_*` writes. The training app only writes the auth columns it is
responsible for at login time (`password_hash` on set-password,
`must_finish_setup`, `temp_password_expires_at`, `last_login_at`).

## 3. Kid data

### Details

The CRM stays the source of truth for name, birthday, age, team and gender on
`crm_players`. App-only details move into the existing `player_details`
(keyed on `crm_player_id`, 0 rows today), which gains:

`birthdate DATE`, `secondary_position TEXT`, `dominant_foot TEXT`,
`photo_url TEXT`, `strengths TEXT`, `focus_areas TEXT`,
`long_term_development_notes TEXT`, `shirt_size TEXT`, `location TEXT`,
`in_privates BOOLEAN`.

The coach roster already edits `player_details`, so coach and parent see the
same values. `player_details.birthdate` is used only when
`crm_players.birthday` is blank.

### Training tables

Each of these gains `crm_player_id INTEGER REFERENCES crm_players(id)` and an
index on it:

`player_tests`, `player_coaching_reports`, `player_period_goals`,
`player_goal_steps` (via its goal), `player_goals`, `player_missions`,
`player_profiles`, `player_video_uploads`, `challenge_submissions`,
`video_engagement`, `coach_video_pins`, `player_call_requests`,
`signed_documents`, `player_conversations`, `player_chat_messages`
(via conversation), `player_chat_context_snapshots`, `video_reports`.

Columns that point at a parent or staff member gain a CRM equivalent:
`player_call_requests.crm_parent_id`, `signed_documents.crm_parent_id`,
`coach_reminders.done_by_staff_id`, `coach_video_pins.pinned_by_staff_id`,
`video_reports.resolved_by_staff_id`, `videos.recommended_by_staff_id`.

The old `player_id` / `parent_id` columns become nullable where they are
`NOT NULL`, so new rows can be written without them. New code reads and writes
only the CRM columns, so every old row (where `crm_player_id IS NULL`) is
invisible to it. That is the "start fresh".

Not carried: `player_feedback`, `player_sessions`, `player_group_scores`,
`points_*`. They are dead or archived (see cleanup).

### Sessions

A kid's session count and last-session date come from
`crm_session_players` → `crm_sessions` for that `crm_player_id`, plus
`crm_first_session_players` → `crm_first_sessions`. This replaces today's
per-family count. The rank session gate (`lib/rankSystem.ts`,
`lib/playerRankData.ts`) uses the per-kid count.

### Pages and access

- URLs: `/player/[crmPlayerId]` (integer). Old UUID URLs return 404.
- `/players` lists `crm_players WHERE parent_id = me`; staff see all CRM
  players that have `app_enabled` parents, plus a search over all CRM players.
- `assertOwnsPlayer` becomes: staff → allowed; parent → allowed only if
  `crm_players.parent_id = crmParentId` and that parent is `app_enabled`.
- Admin player pages (`/admin/player/[id]`) and every `/api/admin/players/[id]`
  route switch to CRM ids. The coach roster already uses CRM ids.
- `lib/chat-context.ts`, `lib/computePlayerProfile.ts`,
  `lib/getPlayerRank.ts`, `lib/playerRankData.ts`, `lib/coachReminders.ts`,
  `lib/birthdayAlerts.ts`, print sheets and booking confirmations switch to
  CRM ids.

## 4. Archive

Before any schema change:

1. `pg_dump` of the whole database to
   `~/Backups/training-app/2026-12-xx-pre-crm-login.dump`, outside the repo.
2. A `legacy` schema holding `CREATE TABLE legacy.X AS SELECT * FROM public.X`
   for `parents`, `players`, every training table listed above,
   `player_feedback`, `player_sessions`, `parent_password_reset_codes`, and the
   `points_*` tables. Row counts are checked against `public` after copying.

The `legacy` schema is kept indefinitely. Nothing in the app reads it.

## 5. Phases

1. **Archive and additive schema.** Dump, `legacy` copies, all new columns
   (`ADD COLUMN IF NOT EXISTS`, nullable or defaulted), one migration file per
   concern. The live site ignores the new columns.
2. **CRM button and email.** Ships on its own in the CRM repo. Clicking it
   before cutover only sets columns the live app does not read yet, so it can
   be used to pre-invite families. Pre-invited families get in at cutover.
3. **App login.** New authorize path, session shape, `/welcome`, middleware
   redirect, CRM-based password reset, removed signup/setup routes.
4. **App data.** Every parent/player page, API and lib on CRM ids.
5. **Cutover.** Phases 3 and 4 deploy together in one release. Old sessions are
   invalidated by rotating `AUTH_SECRET`, so everyone is signed out. Staff set
   passwords before the deploy so you are not locked out.
6. **Cleanup (later, separate change).** Delete the dead code from the
   2026-12-16 audit, the points/shop system, the old `player_id` /
   `parent_id` columns, and the `public.parents` / `public.players` tables.
   Only after a few weeks on the new setup.

Phases 3 and 4 are one release; nothing in them can go live alone.

## Risks

- **Locked out at cutover.** Staff passwords must exist before deploying
  phase 3. The cutover checklist starts with a staff login on a preview
  deploy.
- **Shared prod DB.** Every migration is additive until cleanup. Old code keeps
  working against the new schema until the cutover deploy.
- **Parents with no email.** The button is disabled for them. They need an
  email added in the CRM first.
- **Duplicate CRM parents** (same email or phone on two rows). Login refuses
  ambiguous matches rather than picking one; the CRM button warns when another
  `app_enabled` parent already uses that email or phone.
- **Temp passwords in email.** Short expiry, forced change on first login, and
  never stored in plain text.

## Testing

Against a local dev server of each app (the DB is production, so every test
row is created with a recorded id and deleted by that id afterwards):

- CRM: create a test CRM parent with one test CRM player, click **Create app
  account**, confirm the columns and that the email arrives.
- App: log in with the temp password, get forced to `/welcome`, set a password,
  fill kid details, land on `/players`, open the kid's page.
- Expired temp password is refused.
- A second test parent cannot open the first parent's kid (404).
- Staff login reaches `/admin`; owner sections still need the owner code.
- Session count on the kid page matches a hand count from
  `crm_session_players`.
