# Player program dashboard: design

Date: 2026-12-16. Status: approved in chat, waiting on spec review.

Follows the teardown in `docs/superpowers/plans/2026-12-16-app-revamp-teardown.md`.
Visual reference: the prototype HTML David supplied on 2026-12-16 ("Complete Player
Program | DST"). Its CSS tokens, card styles, calendar, charts and film cards are
the target look. The existing player header in `app/player/[playerId]/layout.tsx`
stays as it is.

## Goals

1. A player in a 6-week, 12-week or Complete Player Program package sees a program
   dashboard built from their real CRM package and sessions.
2. Everything that happens in the program lands on one calendar: sessions, test
   days, reports and film reviews.
3. Coaches create up to 3 custom tests per player, record results, and players see
   progress against their baseline.
4. Players upload film (30 s clips up to 100-minute games, or a link). Coaches watch
   or download it and respond with an uploaded video or a YouTube link.
5. The admin player page is rebuilt in the same style so tests, reports and film
   are easy to manage.

Out of scope: DST Online integration (a hard-coded link only), SMS/email
notifications for the new features, dropping old tables.

## 1. Program rules (`lib/program/`)

Read-only from the CRM tables in the shared database (`crm_packages`,
`crm_sessions`, `crm_session_attendees`, `crm_players`).

- **Package for a player:** packages belong to the parent (`crm_packages.parent_id`).
  The player's package is the `is_active` package of their parent that has the most
  recent non-cancelled session with this player as attendee. If the parent has
  exactly one active package and the player has no sessions on any package yet, use
  that one. Otherwise, no package.
- **Program packages** (hard-coded config, one place, `lib/program/config.ts`):

  | `package_type`            | Program name                  | Sessions | Film reviews |
  |---------------------------|-------------------------------|----------|--------------|
  | `6_week_1x`, `6_week_2x`  | 6-Week Program                | from row | 0            |
  | `12_week_1x`, `12_week_2x`| 12-Week Program               | from row | 1            |
  | `complete_player_program` | The Complete Player Program   | 12       | 2            |

  Any other type (`3_week`, `4_sessions`, custom) is a package but not a program:
  pages render without the program banner and film reviews are unavailable.
- **Session counts are package-wide.** Siblings share packages and use credits from
  the same pool, so "5 of 12" counts every non-cancelled session on the package,
  past and scheduled, whoever attended. `total_sessions` comes from the package row.
- **Session status:** `cancelled = true` is skipped. Otherwise a session whose
  `session_date <= now()` is *Completed* and a later one is *Scheduled*. The CRM
  `status` column is not used (`accepted` and `completed` both occur for past
  sessions).
- **This player's sessions** (for the calendar and the Private Training table) are
  sessions where they are an attendee (`crm_session_attendees`). Package sessions
  are numbered in date order within the package ("Session 5"). A first (trial)
  session is shown as "First session" and is not counted against the package.
- **Coach name:** from the package's `coach_id`; fall back to "Coach David".
- **CRM change (CRM repo):** add `complete_player_program` /
  "The Complete Player Program (12 sessions)" / 12 / 1 per week to
  `BUILTIN_PACKAGE_TYPES` in `app/api/package-types/route.ts`, so it is seeded and
  selectable when creating a package.

## 2. Data (new migration `0062_player_program.sql`)

All keyed by `crm_player_id integer REFERENCES crm_players(id)`. Nothing existing is
dropped.

```sql
CREATE TABLE player_custom_tests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crm_player_id integer NOT NULL REFERENCES crm_players(id) ON DELETE CASCADE,
  title         text NOT NULL,          -- "Weak-foot passing"
  description   text,                   -- how to run it
  measure       text NOT NULL,          -- what is collected: "Passes through target gates"
  unit          text NOT NULL,          -- "%", "s", "reps", "yds", ...
  attempts      integer NOT NULL CHECK (attempts BETWEEN 1 AND 20),
  scoring       text NOT NULL CHECK (scoring IN ('best','average','total')),
  direction     text NOT NULL CHECK (direction IN ('higher','lower')),
  target        numeric,                -- optional goal value
  sort_order    integer NOT NULL DEFAULT 0,
  archived_at   timestamptz,            -- retired tests keep their history
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE player_custom_test_results (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id     uuid NOT NULL REFERENCES player_custom_tests(id) ON DELETE CASCADE,
  result_date date NOT NULL,
  attempt_values numeric[] NOT NULL,    -- one per attempt, length = attempts at save time
  score       numeric NOT NULL,         -- best/average/total of attempt_values, computed on save
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE player_film_submissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crm_player_id   integer NOT NULL REFERENCES crm_players(id) ON DELETE CASCADE,
  crm_package_id  integer,              -- package it counts against (null if none)
  title           text NOT NULL,
  notes           text,                 -- what the player wants reviewed
  source          text NOT NULL CHECK (source IN ('upload','link')),
  video_url       text NOT NULL,        -- blob URL or the pasted link
  file_name       text,
  size_bytes      bigint,
  duration_seconds integer,
  status          text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','reviewed')),
  response_kind   text CHECK (response_kind IN ('upload','youtube')),
  response_url    text,
  response_notes  text,
  reviewed_at     timestamptz,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE player_program_focus (
  crm_player_id integer PRIMARY KEY REFERENCES crm_players(id) ON DELETE CASCADE,
  focus         text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Reports: add the Final type.
ALTER TABLE player_coaching_reports DROP CONSTRAINT IF EXISTS player_coaching_reports_type_check;
ALTER TABLE player_coaching_reports ADD CONSTRAINT player_coaching_reports_type_check
  CHECK (type IN ('baseline','progress','final','blurb'));
```

The exact name of the existing check constraint is confirmed against the live DB
before the migration runs. Every statement is additive. It is applied to the shared
production DB only after David approves.

**Rules enforced in the API:**
- At most 3 non-archived tests per player.
- A result's `attempt_values` length must equal the test's `attempts`. Each value must be a
  finite number.
- `score` = max/min for `best` (min when `direction = 'lower'`), mean for `average`,
  sum for `total`.
- Film uploads are allowed only while `submitted + reviewed` for the current package
  is below the package's film allowance. A link submission counts the same as an
  upload.
- Coach responses: `upload` must be a blob URL from our store. `youtube` must parse
  as a youtube.com/youtu.be video URL.

## 3. Reports

The `player_coaching_reports` table and `lib/coachingReports.ts` schemas stay. Labels
shown everywhere:

| type       | Label         | Form                           |
|------------|---------------|--------------------------------|
| `baseline` | Initial Review | existing baseline fields      |
| `progress` | Midterm Review | existing progress fields      |
| `final`    | Final Review   | same fields as progress       |
| `blurb`    | Session Note   | existing blurb field          |

Reports appear on the calendar only once written, on their `report_date`. No
scheduled placeholders. The Development Reviews page shows the three milestones in
order: written ones with content, unwritten ones as "Not written yet" with no date.
Session notes are listed separately, and the latest one feeds "Latest session
feedback" on Private Training.

Reminder links (`RemindersClient`) for report kinds point at the new admin page
Reports tab. `data_collection` points at the Tests tab.

## 4. Calendar (`lib/program/calendar.ts`)

One function, `getPlayerCalendar(crmPlayerId)`, returns typed events:

| Source                     | Colour | Title example             | Status                 |
|----------------------------|--------|---------------------------|------------------------|
| This player's CRM sessions | green  | "Session 5"               | Completed / Scheduled  |
| Test days (distinct `result_date`) | blue | "Test results"     | Completed              |
| Written reports            | purple | "Midterm review"          | Published              |
| Film submitted             | orange | "Film submitted"          | Submitted              |
| Film reviewed              | orange | "Film review 1"           | Reviewed               |

Dates are Arizona calendar days (`America/Phoenix`), the same convention the
reminders use. The month grid, filters, legend, agenda and event dialog follow the
prototype. Navigating months is client-side over the full event list.

## 5. Player pages

Server pages under `app/player/[playerId]/`, each calling `requirePlayerPage` and
the shared loaders. Small client components handle interaction (calendar
navigation, dialogs, film upload).

- **Sidebar** (`PlayerSidebar`): Dashboard, Calendar, Private Training, Testing &
  Progress, Development Reviews, Film Analysis, Settings, then a DST Online external
  link (`https://online.davidssoccertraining.com/`). Footer shows the program name and
  session count when there is one.
- **Dashboard** (`/`):
  - "Hey, {first}!" header and program hero with a progress ring (`used/total`) and
    remaining count.
  - Four stat cards: Private training, Performance tests, Development reviews (x/3),
    Film analysis (used/allowance; hidden when the allowance is 0).
  - Mini calendar, test overview cards (latest score, change from baseline, target
    bar), and "Coming up next" (scheduled events).
  - Current development focus, latest coach activity (last 3 events), and a
    DST Online card holding only a link. No fake progress figures.
  - Profile-incomplete banner kept.
- **Calendar** (`/calendar`): large calendar, filters, agenda for the selected day
  or upcoming items, recent history.
- **Private Training** (`/training`):
  - Completed / Remaining / Next session metric cards.
  - Session credit grid (package-wide; done / scheduled / open).
  - This player's session table and the latest session note.
- **Testing & Progress** (`/progress`):
  - One chart card per active test: an SVG line of scores over time, latest score,
    and change from baseline worded by direction ("18.3% faster" / "+62.5%").
  - Summary table with Baseline, Latest, Improvement and Target. Archived tests are
    not shown.
- **Development Reviews** (`/reviews`): milestone bar (x of 3 written), timeline of
  Initial / Midterm / Final, then session notes.
- **Film Analysis** (`/film`):
  - Upload panel showing the allowance ("1 of 2 film reviews used"), with
    `Upload video` and `Paste video link`.
  - Submission cards with status and the coach response (YouTube embed or video
    player plus notes).
  - Hidden with an explanation when the allowance is 0 or there is no program.
- **Settings** (`/settings`): new Program details card (program, coach, sessions,
  DST Online link) above the existing `PlayerEditor`.

Players with no program package get every page. The dashboard says "No active
program" instead of the hero, and the film page explains that film reviews come with
12-week programs.

## 6. Film upload

- **Upload method:** client uploads with `@vercel/blob/client` `upload()` (multipart),
  token route `app/api/players/[playerId]/film/upload/route.ts` using `handleUpload`.
- **Token checks:** `onBeforeGenerateToken` checks `assertPlayerAccess` and the film
  allowance. It also limits `allowedContentTypes` to `video/*` and
  `maximumSizeInBytes` to 20 GB, and adds a random suffix under
  `film/{crmPlayerId}/`.
- **Save step:** the browser reads `duration` from a hidden `<video>` element before
  uploading, then POSTs the blob URL, file name, size and duration to
  `app/api/players/[playerId]/film/route.ts` to create the row. The upload shows a
  progress bar (`onUploadProgress`).
- **Links:** link submissions are any `https` URL and render as an "Open link"
  button.
- **Coach response video:** uses the same mechanism through an admin token route
  `app/api/admin/players/[playerId]/film/upload/route.ts` (`assertAdmin`), path
  `film-responses/{crmPlayerId}/`.
- **Access:** blobs are public but unguessable, the same as existing photos. Download
  uses the blob URL with `?download=1`.

## 7. Admin player page (`/admin/player/[playerId]`)

Replaces `AdminPlayerClient.tsx` (about 2,000 lines) with a tabbed page in the
prototype's style, split into one client component per tab under
`app/admin/player/[playerId]/ui/`:

- **Overview:** program card (package, used/total, film allowance), development
  focus editor, upcoming events.
- **Tests:** list of active tests with an Edit / Retire menu, and a "New test" form
  (title, description, what is measured, unit, attempts, scoring, direction,
  target). The form is disabled at 3. Each test has "Record result" (date plus one
  input per attempt, with a live computed score) and its result history (edit or
  delete).
- **Reports:** Initial / Midterm / Final / Session note. Each opens the matching
  form from `lib/coachingReports.ts`. Existing reports are listed and can be
  edited.
- **Film:**
  - Submissions newest first, each with an inline `<video>` for uploads or an
    open-link button, a Download button, and the notes.
  - Respond panel: upload a response video or paste a YouTube link, plus notes.
    Saving sets the status to reviewed.
- **Profile:** the current editable fields (position, foot, shirt size, location,
  photo, in-privates) and the CRM link.

The admin APIs follow the existing pattern (`assertAdmin`, the `x-security-code`
header), under `app/api/admin/players/[playerId]/custom-tests/**`, `film/**` and
`focus`. The old `tests` / `profiles` admin routes and `/admin/coach/add-tests` are
removed. Rows in `player_tests` and `player_profiles` stay in the DB.
`lib/testDefinitions.ts` and `lib/computePlayerProfile.ts` are removed once nothing
imports them. The custom tests replace the catalog, so the "keep the framework"
decision from the teardown is superseded by this design.

## 8. Testing

- `node --test` unit tests (existing `npm test` pattern, `lib/*.test.ts`) for the
  pure logic:
  - package selection from session rows
  - session status and numbering
  - film allowance
  - score computation (best / average / total × higher / lower)
  - change-from-baseline wording
  - calendar event assembly
  - YouTube URL validation
- `tsc`, lint and `next build` before each commit.
- Browser check of every player tab and admin tab against the dev server. Signed-in
  views need David to sign in in the preview pane. Test writes to the shared DB
  follow the snapshot-first rule.

## 9. Build order

1. CRM: add the package type.
2. Migration (after approval) and the `lib/program/` loaders with unit tests.
3. Player pages: dashboard, calendar, training, progress, reviews, film, settings.
4. Film upload routes.
5. Admin page rebuild with its APIs, and removal of the old admin test routes.
6. Verify, then David decides on push/deploy.
