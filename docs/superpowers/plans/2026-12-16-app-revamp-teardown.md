# App revamp — teardown plan (rank-up, extra help, goals, tests, feedback UI)

Status: **done 2026-12-16** — commits d134d64, 608c6ff, ba79a5c, 8b5530c, 09fabdc on crm-cutover. Goal reminders were filtered off the Reminders page instead of written to the DB.

## Ground rules

- **Code only. No DB tables are dropped.** The local `DATABASE_URL` is the live
  production DB shared with the CRM. Tables (`player_missions`,
  `player_period_goals`, `player_goal_steps`, `player_goals`, `challenges`,
  `challenge_submissions`, `call_requests`, `player_video_uploads`, video
  engagement tables, `player_tests`, `player_coaching_reports`,
  `player_profiles`) stay in place with their data. Dropping them is a separate,
  later decision.
- One commit per area so any piece can be reverted alone.
- After each area: `npx tsc --noEmit` + `npm run lint` + `npm run build` must pass.

## 1. Rank-up system — DELETE

| File | Why |
|---|---|
| `app/player/[playerId]/rank/page.tsx` | Rank Up page |
| `app/player/[playerId]/ui/PlayerRank.tsx`, `RankBreakdown.tsx`, `RankLadder.tsx` | rank UI |
| `app/admin/player/[playerId]/ui/AdminRankMissions.tsx` | coach missions UI |
| `app/api/players/[playerId]/rank/route.ts`, `app/api/admin/players/[playerId]/rank/route.ts` | rank APIs |
| `app/api/admin/players/[playerId]/missions/**` | mission APIs |
| `lib/getPlayerRank.ts`, `lib/rankSystem.ts` | rank engine (thresholds, levels, missions) |
| `lib/playerRankData.ts` | missions-lite + session count wrapper |

**Edit (not delete):**
- `lib/computePlayerProfile.ts` — strip the `ranks` block (`evaluateTest`,
  `computeOverallRank`, missions). **Keep** metrics + `test_progressions`
  (first / previous / latest / timeline / deltas). Profile `version` bumps to 3;
  old cached rows with a `ranks` key are just ignored.
- `app/api/admin/players/[playerId]/profiles/route.ts` (+ `[profileId]`) — stop
  passing session count / missions.
- `app/players/page.tsx` — drop rank-tinted card banner (plain green).
- `app/player/[playerId]/page.tsx` — remove rank breakdown card.
- `app/admin/player/[playerId]/ui/AdminPlayerClient.tsx` — remove `<AdminRankMissions>`.
- `app/player/[playerId]/ui/PlayerInsights.tsx` — remove rank imports/badges.
- `lib/playerPrintSheet.ts` + `lib/playerSheetPdf.ts` + `/api/admin/players/[id]/print` —
  the print sheet is built around "next level" per test. **See question 3.**

## 2. Extra Help — DELETE

Player side: `uploads/page.tsx`, `ExtraHelpTabs.tsx`, `PlayerVideos.tsx`,
`PlayerUploadsRevamped.tsx`, `PlayerUploads.tsx` (already unused),
`BookACall.tsx`, `PlayerChallenges.tsx`, `PlayerContentTabs.tsx` (old, only
reachable from rank/goals code), `playerHashNavigation.ts`.

Player APIs: `api/players/[id]/videos/**`, `content/**`, `call-requests/**`,
`challenges/**`; `lib/videoRecommendations.ts`.

Admin side (**see question 2**): `admin/videos`, `admin/video-reports`,
`admin/ui/AdminVideos.tsx`, `admin/challenges/**`, `PinnedVideos.tsx`,
`ContentSubmissionsSection.tsx`, Call Requests section in `AdminPlayerClient`,
`api/admin/videos/**`, `api/admin/video-ratings`, `api/admin/video-reports`,
`api/admin/challenges/**`, `api/admin/players/[id]/content/**`,
`call-requests/**`, `pin-video`, `api/videos`, Challenges tile on `/admin`.

## 3. Goals — DELETE

Player: `goals/page.tsx`, `PlayerPeriodGoals.tsx`, `PlayerGoals.tsx`,
`DashboardGoalSteps.tsx`; APIs `api/players/[id]/goals/**`, `period-goals/**`.
Admin: `admin/coach/add-goal/**`, Period Goals section in `AdminPlayerClient`,
APIs `api/admin/players/[id]/goals/**`, `period-goals/**`.

**Edit:**
- `lib/coachReminders.ts` — remove `goal_setup` / `goal_checkin` kinds; mark any
  open goal reminders done/dismissed so they leave the Reminders list
  (**data write — will confirm first**). `period-goals` route's reminder hook goes with it.
- `app/admin/reminders/ui/RemindersClient.tsx` — drop goal links/labels.
- `lib/chat-context.ts` — drop the goals block from the AI chat prompt.

## 4. Tests — REMOVE the definitions, KEEP the machinery

**Keep:**
- `player_tests` table + rows (history untouched).
- `TestDefinition` / `TestField` types and `getTestDefinitionByName` in
  `lib/testDefinitions.ts` — "what makes a test a test".
- Progression logic in `computePlayerProfile.ts`: `pickLatestByTest`,
  `computeTestProgressions`, `delta` / `pctChange`, `mergeScoreHistory`
  (moved out of `rankSystem.ts` before it's deleted), and the generic
  `echoFields` path.
- Admin test entry form + `api/admin/players/[id]/tests/**` (they iterate
  `TEST_DEFINITIONS`, so with an empty list they render nothing until new tests
  are defined).

**Remove:** the entries in `TEST_DEFINITIONS` (**see question 1**) and the
per-test special cases in `computeMetricsForSingleTest` (Power, Distance,
5-10-5, hops, jumps) — every test falls through to the generic path.

**Front end:** delete `progress/page.tsx` + `PlayerInsights.tsx` (the 1,300-line
test charts page), dashboard "Tests" stat + "My Progress" card.

## 5. Feedback — remove the player-facing view, KEEP the forms

**Delete:** `reports/page.tsx`, `PlayerCoachingReports.tsx`, dashboard "Latest
from Coach" card + "Feedback & Reports" nav card, `api/players/[id]/coaching-reports`.
Also dead code with zero importers: `app/ui/FeedbackMarkdown.tsx`,
`lib/feedbackCleaner.ts`, `lib/feedbackTitle.ts`.

**Keep:** `lib/coachingReports.ts` (report schemas), `admin/coach/add-report/**`
(`AddReportForm`), Coaching Reports section in `AdminPlayerClient`,
`api/admin/players/[id]/coaching-reports/**`, report reminders
(initial / progress / mini-note) in `coachReminders.ts`.

`PlayerSessions.tsx` currently lives on the reports page — **see question 4**.

## 6. What's left in the player app after this

Sidebar: **Dashboard, Settings** (+ AI chat button). Dashboard keeps greeting,
profile-incomplete banner, sessions count. That's the clean slate for the revamp.

## Untouched

Login / welcome / CRM bridge, settings, chat, booking, group training, waivers,
coach sessions, coach players, reminders (minus goals), score cards, birthday
cron, Stripe.

## Decisions (2026-12-16)

1. **Tests:** remove all 11 definitions. Keep the framework and progression logic.
2. **Extra Help:** delete both the player and the admin side, APIs included.
3. **Print sheet:** delete the button, the print API, `playerPrintSheet.ts` and `playerSheetPdf.ts`.
4. **Session history list:** drop it. Delete `PlayerSessions.tsx` and `api/players/[id]/sessions`.
   `getPlayerSessionStats` in `lib/playerIdentity.ts` stays, because the dashboard count uses it.

## Execution order

1. Move `mergeScoreHistory` from `rankSystem.ts` to `computePlayerProfile.ts`.
2. Rank-up, then goals, then Extra Help, then tests, then feedback UI. Each step gets a
   typecheck, lint and build, and its own commit.
3. Trim the dashboard and sidebar to Dashboard and Settings.
4. Ask before closing open goal reminders in the prod DB.
5. Run the app and check the player view and the admin player page.
