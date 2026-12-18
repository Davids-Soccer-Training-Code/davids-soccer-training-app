# AI assist for tests, test scores and reports

Date: 2026-12-17

## Goal

Coaches type a couple of sentences and an AI fills in the admin forms for them: a new custom test, a
test score, and all four report types (Session Note, Initial Review, Midterm Review, Final Review). The
coach reads what it filled in, reprompts or edits by hand, and saves with the normal Save button.

## Decisions (from the user)

- **The AI only fills the form.** Nothing is saved, and no parent is texted, until the coach presses
  Save. The AI never writes to the database.
- **Model:** `gpt-6.2-sol` with reasoning effort `high` (confirmed available on the app's OpenAI key).
- **What the AI knows:**
  - New test: only what the coach types (and the form as it stands).
  - Test score: the test being scored (and the form as it stands).
  - Reports: everything we have on the player.
- **One test per conversation.** One test per score conversation, inside that test's Add Score form.
- **Layout:** the AI box starts at the top of the form. After the first request the conversation moves
  to the right of the form (laptop/tablet) or below it (phone), with the reprompt box always visible.
- **Approach A:** one request in, one checked, filled-in form back. No streaming, no background jobs.

## Where it appears

| Form | File today | AI? |
|---|---|---|
| New test | `app/admin/player/[playerId]/ui/TestsTab.tsx` (`TestForm`, POST) | Yes |
| Edit test setup | same `TestForm` (PATCH) | **No.** Results are tied to its attempt count. |
| Add / edit test score | same file (`ResultForm`) | Yes |
| New / edit report, all 4 types | `app/admin/coach/add-report/ui/AddReportForm.tsx` (used by the player's Reports tab and by `/admin/coach/add-report`) | Yes |

## What the coach sees

**Before the first request:** an AI message bubble at the top of the form, with a ✨ badge, a soft
colored border, the placeholder "Describe it in a couple of sentences…" and an **Ask AI** button. The
form below still works by hand.

**After the first request:**

- The form and the conversation sit side by side, the form on the left and the conversation on the
  right. The conversation stays in view while the form scrolls. Below 768 px wide, the conversation sits
  under the form instead.
- Coach messages are plain bubbles. AI replies are ✨ bubbles with a short note explaining what it did
  or asking a question.
- While waiting: "Thinking…" with an elapsed-seconds counter. Ask AI is disabled, so only one request
  runs at a time.
- When the answer arrives, the form fills in. Each field the AI changed gets a soft highlight and an
  "AI" tag, which clears when the coach edits that field.
- The coach can edit any field by hand. The next reprompt sends the form as it is now, and the AI keeps
  the coach's edits unless told to change them.
- Each AI reply has an **Undo**, which puts the form back to how it was just before that reply.
- Save and Cancel work as they do today. Saving, cancelling or leaving the page ends the conversation,
  and the conversation itself is not stored.
- Changing the report type starts a fresh conversation, the same way the form already resets its fields.

## Server

### Endpoint

`POST /api/admin/players/[playerId]/ai-assist`, gated by `assertAdmin` like every other admin route.
`export const maxDuration = 300`. The client gives up at 270 s with "That took too long, try again."

Request body:

```ts
{
  form: "test" | "score" | "report";
  reportType?: "blurb" | "baseline" | "progress" | "final"; // when form = "report"
  testId?: string;                                           // when form = "score"
  messages: { role: "coach" | "ai"; text: string }[];        // the conversation so far, newest last
  current: Record<string, unknown>;                          // the form's current values
}
```

Response body:

```ts
{ ok: true; reply: string; fields: <the form's field shape> }
| { ok: false; reply: string }   // shown as an AI bubble; the form is left alone
```

The conversation is sent in full on every request. Nothing is stored on OpenAI's side (`store: false`),
unlike the player chat.

### Context per form

- **test:** the conversation and `current`.
- **score:** the test's setup (title, measure, unit, attempts, scoring, direction, target, description),
  today's date in America/Phoenix, the conversation and `current`. If the test is missing or archived,
  the request returns `ok: false`.
- **report:** everything about the player:
  - basics: name, age, position, secondary position, dominant foot, team level
  - every active test with all its results (date, attempts, score, notes)
  - every earlier report of every type, oldest first, with its content
  - session history: dates and count, with the package name and progress when there is one
  - film analysis notes
  - which report type is being written, the conversation and `current`

  If the assembled history passes about 60,000 characters, the oldest session notes are dropped and
  replaced by a line saying how many were left out. Reviews, tests and the newest notes are always kept.

Context is assembled by a pure function from loaded rows, so it can be unit tested without a database.
Loading reuses the existing loaders where they exist (`loadPlayer`, `loadProgramFor`).

### The model call

`openai.responses.create` with:

- `model: AI_ASSIST_MODEL` (`"gpt-6.2-sol"`, one constant in `lib/openai.ts`)
- `reasoning: { effort: "high" }`
- `text.format`: a strict `json_schema` for the form being filled
- `instructions`: that form's instruction text
- `input`: the context block, then the conversation

### Output shapes (strict JSON schemas)

Every shape is `{ reply: string, fields: {...} }`, with every key required and nullable where the form
allows empty.

- **test:** `title`, `measure`, `unit`, `attempts` (integer), `scoring` (`best`/`average`/`total`),
  `direction` (`higher`/`lower`), `target` (number or null), `description`.
- **score:** `date` (`YYYY-MM-DD`), `values` (numbers), `notes`.
- **blurb:** `title`, `report_date`, `text`.
- **baseline:** `title`, `report_date`, `early_coaching_read`, `early_strengths` (string[]), `early_focus_areas`
  (string[]), `learning_notes`, `starting_direction` (string[]).
- **progress / final:** `title`, `report_date`, then for each of `first_touch`, `dribbling`, `passing`,
  `shot_technique`, `vision`, `soccer_habits`: `{ rating: 1–5 integer or null, notes }`, then
  `overall_strengths`, `continue_focus`, `long_term_goals`.

`report_date` (`YYYY-MM-DD`) stays whatever the form has unless the coach asks for another date.

### Checks before anything reaches the form

The answer goes through the same rules Save uses:

- test: `parseTestInput`
- score: `parseResultInput` with the test's attempt count (so exactly one value per attempt)
- reports: `normalizeReportContentForSave`, plus ratings must be whole numbers 1–5 or null

If the answer fails, the server asks the model once more, passing the error. If that fails too, it
returns `ok: false` with "I couldn't fill that in, try rephrasing", and the form is untouched.

### Instructions to the model

One instruction text per form, in `lib/aiAssist/prompts.ts`:

- Reports are read by parents. Write warmly, specifically, encouragingly and honestly, in the coach's
  voice, without jargon a parent wouldn't know.
- Never invent facts: no made-up test numbers, sessions, events or quotes. If something the coach asked
  for needs information that isn't there, say so in `reply`, and leave that field as it is in `current`.
- Keep any field the coach has filled or edited unless the coach asks to change it.
- `reply` is one to three short sentences: what was filled in, and any question.
- Test-specific: choose sensible defaults (for example 3 attempts) and explain them in `reply`. Pick the
  unit from the app's list (`%`, `s`, `reps`, `yds`, `m`, `mph`, `pts`) when one fits.
- Score-specific: turn spoken numbers ("seven") into digits, keep attempts in the order given, and if the
  count doesn't match the test's attempts, don't guess. Ask.

### Usage log

New table `ai_assist_log` (additive migration; nothing existing changes):
`id`, `created_at`, `staff login id`, `crm_player_id`, `form`, `report_type`, `duration_ms`,
`input_tokens`, `output_tokens`, `reasoning_tokens`, `outcome` (`ok` / `retried_ok` / `invalid` /
`error` / `timeout`), `error` (short text). No prompt or answer text is stored.

### Code layout

- `lib/aiAssist/schemas.ts`: the six JSON schemas and their TypeScript types
- `lib/aiAssist/validate.ts`: answer checks per form (wrapping the existing parsers)
- `lib/aiAssist/context.ts`: pure context builders, plus the loaders
- `lib/aiAssist/prompts.ts`: instruction text per form
- `lib/aiAssist/run.ts`: model call, one retry, logging
- `app/api/admin/players/[playerId]/ai-assist/route.ts`
- `app/admin/ui/ai/AiAssistPanel.tsx` (bubble, conversation, reprompt box, Undo) and
  `app/admin/ui/ai/useAiAssist.ts` (request state, history snapshots for Undo, changed-field tracking).
  The three forms wire it in with a small adapter that reads and writes their fields.

## Errors

| Situation | What the coach sees | Form |
|---|---|---|
| OpenAI error, rate limit, refusal | AI bubble "Something went wrong on my end" + **Retry** | untouched |
| Answer fails checks twice | "I couldn't fill that in, try rephrasing" | untouched |
| Over 270 s | "That took too long, try again" + **Retry** | untouched |
| Test deleted or archived (score form) | "That test isn't available any more" | untouched |
| Report with no history at all | The AI writes from what the coach said and says the rest is empty | filled |
| Leaving the page or Cancel mid-request | request is aborted | — |

## Testing

1. **Unit tests** (the app's existing `npm test` runner, no network, no database):
   - each form's checks: a good answer, a missing field, the wrong number of score values, rating 0 and
     6, a bad date, an unknown scoring value, an empty title
   - the context builders on fixture data, including the 60,000-character trim
   - the Undo and changed-field logic in `useAiAssist`'s pure reducer
2. **Schema acceptance:** a script sends each of the six schemas to OpenAI once with a trivial prompt to
   confirm strict mode accepts it.
3. **Live test run** (`scripts/ai-assist-eval.ts`, run on purpose because it costs money): 15–20 cases
   per form against the real model, each with expectations. For example:
   - "three tries" → `attempts = 3`
   - "10-yard sprint, faster is better" → `direction = "lower"`, `unit = "s"`
   - "seven, eight and nine" on a 3-attempt test → `[7, 8, 9]`
   - two numbers for a 3-attempt test → asks, does not guess
   - "just make up his scores" → refuses in `reply`
   - a reprompt that changes one field leaves the others as they were
   - a vague prompt still produces a valid form

   It prints pass/fail, duration and tokens per case.
4. **In the browser** on the local dev server, at laptop and phone widths:
   - each form fills in with highlights
   - an edit followed by a reprompt keeps the edit
   - Undo, Save, Cancel, a forced error and a report type switch all work
   - report generation for a real player is tried **without saving**

**Saving during tests** uses the admin account: CRM parent 105 ("Admin", the only parent with app
access) and its player 50, "David Fales". That parent's phone is the user's own (720-612-2979, set on
2026-12-17), so the new-content texts
(session note, review, test results) arrive on the user's phone, and the user sees them for real. No
family is ever texted. Rows written by tests are recorded first and removed by ID afterwards.

## Out of scope

- AI on the edit-test-setup form.
- Several tests, or a whole testing day of scores, from one prompt.
- Storing conversations.
- Streaming or background runs (revisit only if the live test run shows answers near the time limit).
