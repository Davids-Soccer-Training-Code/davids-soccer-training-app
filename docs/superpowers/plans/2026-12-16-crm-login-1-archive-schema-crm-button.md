# CRM-owned login, plan 1 of 3: archive, schema, CRM button

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back up and archive the old app identity data, add every new column and table the CRM-owned login needs, and ship the CRM "Create app account" button that emails a temp password.

**Architecture:** Everything here is additive: the live training app keeps running on its old `parents` / `players` tables and ignores the new columns. The CRM gets a shared `appAccess` module (pure helpers + DB functions), one API route for both parents and staff, and one card component used on the contact page and the staff page. Credentials live in a new `app_logins` table, never on `crm_parents` / `crm_staff` (the CRM sends `SELECT *` rows from those tables to the browser).

**Tech Stack:** Neon Postgres 17 (shared by both apps, production), Next.js 16, training app (`@neondatabase/serverless`, `migrations/NNNN_*.sql` via `npm run migrate`), CRM (`pg`, MUI 7, `db/migrations/NNNN_*.sql` via `npm run migrate`, `tsx`), `bcryptjs` cost 10, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-crm-owned-login-design.md`

## Global Constraints

- The local `DATABASE_URL` **is production**. Every migration and script in this plan writes to the live DB. Apply nothing without David's go-ahead for that step.
- Schema changes are additive only: `ADD COLUMN IF NOT EXISTS`, `CREATE ... IF NOT EXISTS`, `DROP NOT NULL`. No drops, renames or type changes.
- Test rows are inserted with their ids recorded and deleted by those ids. Never `DELETE ... WHERE name LIKE`.
- Temp password: 10 characters from `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789`, generated with `crypto.randomInt`, valid 7 days, bcrypt cost 10, never stored or logged in plain text.
- Training app repo: `/Users/davidfales/davids-private-training-app`, branch `crm-owned-login`.
- CRM repo: `/Users/davidfales/davids-soccer-training-crm`. Create branch `crm-owned-login` there before the first CRM change. It has an untracked `staff-sessions-other-coaches.csv`; leave it alone and never `git add -A`.
- The CRM's migration runner splits files on `;` and drops lines starting with `--`. CRM migration files must be plain statements, no `DO $$` blocks, no `;` inside strings.
- Both dev servers default to port 3000. Run the CRM on 3001 when both are up.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Restore-point dump

**Files:** none in either repo. Output: `~/Backups/training-app/2026-12-16-pre-crm-login.dump`.

The server is Postgres 17 and the installed `pg_dump` is 14, which refuses to dump a newer server.

- [ ] **Step 1: Get a matching client**

```bash
brew install libpq
/opt/homebrew/opt/libpq/bin/pg_dump --version
```

Expected: `pg_dump (PostgreSQL) 17.x` or newer.

- [ ] **Step 2: Dump**

```bash
mkdir -p ~/Backups/training-app
cd /Users/davidfales/davids-private-training-app
set -a; source .env; set +a
/opt/homebrew/opt/libpq/bin/pg_dump "$DATABASE_URL" -Fc --no-owner -f ~/Backups/training-app/2026-12-16-pre-crm-login.dump
```

Expected: exits 0, no output.

- [ ] **Step 3: Verify the dump is readable and contains the identity tables**

```bash
/opt/homebrew/opt/libpq/bin/pg_restore --list ~/Backups/training-app/2026-12-16-pre-crm-login.dump | grep -E "TABLE DATA public (parents|players|player_tests|crm_parents) "
ls -lh ~/Backups/training-app/2026-12-16-pre-crm-login.dump
```

Expected: four `TABLE DATA` lines and a file of several MB. Nothing to commit.

---

### Task 2: Archive the old identity data into a `legacy` schema

**Files:**
- Create: `scripts/archive-legacy-identity.mjs` (training app)

**Interfaces:**
- Produces: schema `legacy` with one copy per table in `LEGACY_TABLES`, same name as in `public`. Nothing reads it.

- [ ] **Step 1: Write the script**

```js
#!/usr/bin/env node
// Copies the old app identity tables (and everything keyed on them) into the
// `legacy` schema before the CRM-owned login cutover. Safe to re-run: a table
// already copied is only re-verified, never overwritten.
//
// Usage: node scripts/archive-legacy-identity.mjs
import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ quiet: true });

export const LEGACY_TABLES = [
  "parents",
  "players",
  "parent_password_reset_codes",
  "player_tests",
  "player_coaching_reports",
  "player_period_goals",
  "player_goal_steps",
  "player_goals",
  "player_missions",
  "player_profiles",
  "player_video_uploads",
  "challenge_submissions",
  "video_engagement",
  "coach_video_pins",
  "player_call_requests",
  "signed_documents",
  "player_conversations",
  "player_chat_messages",
  "player_chat_context_snapshots",
  "video_reports",
  "player_feedback",
  "player_sessions",
  "player_group_scores",
  "points_activity_events",
  "points_awards",
  "points_balances",
  "points_purchase_notifications",
  "points_purchases",
  "points_rule_config",
  "points_shirt_levels",
  "points_shop_items",
  "points_tier_levels",
];

const sql = neon(process.env.DATABASE_URL);

async function count(schema, table) {
  // Identifiers come only from LEGACY_TABLES above, never from input.
  const rows = await sql.query(`SELECT count(*)::int AS n FROM "${schema}"."${table}"`);
  return rows[0].n;
}

async function legacyExists(table) {
  const rows = await sql`
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'legacy' AND table_name = ${table}
  `;
  return rows.length > 0;
}

await sql`CREATE SCHEMA IF NOT EXISTS legacy`;

let failed = false;
for (const table of LEGACY_TABLES) {
  const existed = await legacyExists(table);
  if (!existed) {
    await sql.query(`CREATE TABLE legacy."${table}" AS TABLE public."${table}"`);
  }
  const [src, dst] = await Promise.all([count("public", table), count("legacy", table)]);
  const ok = src === dst;
  if (!ok) failed = true;
  console.log(
    `${ok ? "ok  " : "DIFF"} ${table.padEnd(32)} public=${src} legacy=${dst}${existed ? " (already archived)" : ""}`
  );
}

if (failed) {
  console.error("\nRow counts differ. A table already archived has changed since; inspect before continuing.");
  process.exit(1);
}
console.log("\nAll tables archived.");
```

- [ ] **Step 2: Run it (writes to production: confirm with David first)**

```bash
cd /Users/davidfales/davids-private-training-app && node scripts/archive-legacy-identity.mjs
```

Expected: 32 lines starting `ok  `, then `All tables archived.` For example `ok   players  public=84 legacy=84`.

- [ ] **Step 3: Re-run to prove it is idempotent**

Run the same command. Expected: every line ends `(already archived)` and still says `ok`.

- [ ] **Step 4: Commit**

```bash
git add scripts/archive-legacy-identity.mjs
git commit -m "Archive old app identity tables into a legacy schema

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `app_logins` table and the `crm_parents.app_enabled` switch

**Files:**
- Create: `migrations/0056_app_logins.sql` (training app)
- Create: `/Users/davidfales/davids-soccer-training-crm/db/migrations/0007_parent_app_enabled.sql`

**Interfaces:**
- Produces: table `app_logins` (columns below) and `crm_parents.app_enabled BOOLEAN NOT NULL DEFAULT false`. Tasks 6–9 and plans 2–3 rely on these exact names.

- [ ] **Step 1: Write the CRM migration**

`db/migrations/0007_parent_app_enabled.sql`:

```sql
-- The "app profile" switch. The training app lets a parent log in only when
-- this is true and an app_logins row exists for them. Credentials are kept out
-- of this table on purpose: several CRM routes send SELECT * rows from
-- crm_parents to the browser.
ALTER TABLE crm_parents ADD COLUMN IF NOT EXISTS app_enabled BOOLEAN NOT NULL DEFAULT false
```

- [ ] **Step 2: Write the training-app migration**

`migrations/0056_app_logins.sql`:

```sql
-- One login per CRM parent or CRM staff member. Written by the CRM when it
-- invites or resets someone, and by the training app at login and setup.
CREATE TABLE IF NOT EXISTS app_logins (
  id                        SERIAL PRIMARY KEY,
  crm_parent_id             INTEGER UNIQUE REFERENCES crm_parents(id) ON DELETE CASCADE,
  crm_staff_id              INTEGER UNIQUE REFERENCES crm_staff(id) ON DELETE CASCADE,
  password_hash             TEXT NOT NULL,
  must_finish_setup         BOOLEAN NOT NULL DEFAULT true,
  temp_password_expires_at  TIMESTAMPTZ,
  invited_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at             TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT app_logins_exactly_one_owner
    CHECK ((crm_parent_id IS NULL) <> (crm_staff_id IS NULL))
);
```

- [ ] **Step 3: Apply both (production: confirm with David first)**

```bash
cd /Users/davidfales/davids-soccer-training-crm && npm run migrate
cd /Users/davidfales/davids-private-training-app && npm run migrate
```

Expected: the CRM prints `0007_parent_app_enabled` as run; the app prints `0056_app_logins.sql` as applied.

- [ ] **Step 4: Verify**

```bash
cd /Users/davidfales/davids-private-training-app && node --input-type=module -e '
import { neon } from "@neondatabase/serverless"; import dotenv from "dotenv";
dotenv.config({path:".env.local",quiet:true}); dotenv.config({quiet:true});
const sql = neon(process.env.DATABASE_URL);
console.log(await sql`select count(*) filter (where app_enabled)::int enabled, count(*)::int total from crm_parents`);
console.log(await sql`select count(*)::int from app_logins`);'
```

Expected: `enabled: 0, total: 208` (or the current total) and `count: 0`.

- [ ] **Step 5: Commit in each repo**

```bash
cd /Users/davidfales/davids-soccer-training-crm && git checkout -b crm-owned-login
git add db/migrations/0007_parent_app_enabled.sql
git commit -m "Add crm_parents.app_enabled switch for training-app access

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
cd /Users/davidfales/davids-private-training-app
git add migrations/0056_app_logins.sql
git commit -m "Add app_logins table for CRM-owned parent and staff logins

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: CRM-id columns on the training tables, and app fields on `player_details`

**Files:**
- Create: `migrations/0057_crm_identity_columns.sql` (training app)
- Create: `migrations/0058_player_details_app_fields.sql` (training app)

**Interfaces:**
- Produces (plan 3 relies on these exact names):
  - `crm_player_id INTEGER` on `player_tests`, `player_coaching_reports`, `player_period_goals`, `player_goals`, `player_missions`, `player_profiles`, `player_video_uploads`, `challenge_submissions`, `video_engagement`, `coach_video_pins`, `player_call_requests`, `signed_documents`, `player_conversations`, `video_reports`.
  - `crm_parent_id INTEGER` on `player_call_requests`, `signed_documents`, `parent_password_reset_codes`.
  - `done_by_staff_id` on `coach_reminders`, `pinned_by_staff_id` on `coach_video_pins`, `resolved_by_staff_id` on `video_reports`, `recommended_by_staff_id` on `videos`.
  - Unique indexes `(challenge_id, crm_player_id)`, `(crm_player_id, video_id)` ×2, `(crm_player_id)` on conversations, usable by `ON CONFLICT`.
  - `player_details` columns `birthdate`, `secondary_position`, `dominant_foot`, `photo_url`, `strengths`, `focus_areas`, `long_term_development_notes`, `shirt_size`, `location`, `in_privates`.

`player_goal_steps`, `player_chat_messages` and `player_chat_context_snapshots` need no column: they hang off a goal or conversation that has one.

- [ ] **Step 1: Write `0057_crm_identity_columns.sql`**

```sql
-- CRM-owned login: every training table gets the CRM ids alongside the old
-- app ids. New code reads and writes only the CRM columns; old rows keep
-- crm_player_id NULL and are therefore invisible to it (the "start fresh").
-- Old NOT NULL constraints are relaxed so new rows can omit the app ids.
-- Signed documents keep their rows if a CRM record is deleted (SET NULL);
-- everything else follows the player (CASCADE).

ALTER TABLE player_tests            ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_coaching_reports ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_period_goals     ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_goals            ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_missions         ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_profiles         ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_video_uploads    ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE challenge_submissions   ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE video_engagement        ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE coach_video_pins        ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_call_requests    ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE player_conversations    ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE video_reports           ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE CASCADE;
ALTER TABLE signed_documents        ADD COLUMN IF NOT EXISTS crm_player_id INTEGER REFERENCES crm_players(id) ON DELETE SET NULL;

ALTER TABLE player_call_requests        ADD COLUMN IF NOT EXISTS crm_parent_id INTEGER REFERENCES crm_parents(id) ON DELETE CASCADE;
ALTER TABLE parent_password_reset_codes ADD COLUMN IF NOT EXISTS crm_parent_id INTEGER REFERENCES crm_parents(id) ON DELETE CASCADE;
ALTER TABLE signed_documents            ADD COLUMN IF NOT EXISTS crm_parent_id INTEGER REFERENCES crm_parents(id) ON DELETE SET NULL;

ALTER TABLE coach_reminders  ADD COLUMN IF NOT EXISTS done_by_staff_id        INTEGER REFERENCES crm_staff(id) ON DELETE SET NULL;
ALTER TABLE coach_video_pins ADD COLUMN IF NOT EXISTS pinned_by_staff_id      INTEGER REFERENCES crm_staff(id) ON DELETE SET NULL;
ALTER TABLE video_reports    ADD COLUMN IF NOT EXISTS resolved_by_staff_id    INTEGER REFERENCES crm_staff(id) ON DELETE SET NULL;
ALTER TABLE videos           ADD COLUMN IF NOT EXISTS recommended_by_staff_id INTEGER REFERENCES crm_staff(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS player_tests_crm_player_id_idx            ON player_tests (crm_player_id);
CREATE INDEX IF NOT EXISTS player_coaching_reports_crm_player_id_idx ON player_coaching_reports (crm_player_id);
CREATE INDEX IF NOT EXISTS player_period_goals_crm_player_id_idx     ON player_period_goals (crm_player_id);
CREATE INDEX IF NOT EXISTS player_goals_crm_player_id_idx            ON player_goals (crm_player_id);
CREATE INDEX IF NOT EXISTS player_missions_crm_player_id_idx         ON player_missions (crm_player_id);
CREATE INDEX IF NOT EXISTS player_profiles_crm_player_id_idx         ON player_profiles (crm_player_id);
CREATE INDEX IF NOT EXISTS player_video_uploads_crm_player_id_idx    ON player_video_uploads (crm_player_id);
CREATE INDEX IF NOT EXISTS player_call_requests_crm_player_id_idx    ON player_call_requests (crm_player_id);
CREATE INDEX IF NOT EXISTS video_reports_crm_player_id_idx           ON video_reports (crm_player_id);
CREATE INDEX IF NOT EXISTS signed_documents_crm_player_id_idx        ON signed_documents (crm_player_id);
CREATE INDEX IF NOT EXISTS parent_password_reset_codes_crm_parent_idx ON parent_password_reset_codes (crm_parent_id);

-- Mirrors of the old uniques. NULLs never collide, so old rows are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS challenge_submissions_challenge_crm_player_key ON challenge_submissions (challenge_id, crm_player_id);
CREATE UNIQUE INDEX IF NOT EXISTS coach_video_pins_crm_player_video_key          ON coach_video_pins (crm_player_id, video_id);
CREATE UNIQUE INDEX IF NOT EXISTS video_engagement_crm_player_video_key          ON video_engagement (crm_player_id, video_id);
CREATE UNIQUE INDEX IF NOT EXISTS player_conversations_crm_player_key            ON player_conversations (crm_player_id);

ALTER TABLE player_tests                ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_coaching_reports     ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_period_goals         ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_goals                ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_missions             ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_profiles             ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_video_uploads        ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE challenge_submissions       ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE video_engagement            ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE coach_video_pins            ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE coach_video_pins            ALTER COLUMN pinned_by DROP NOT NULL;
ALTER TABLE player_call_requests        ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE player_call_requests        ALTER COLUMN parent_id DROP NOT NULL;
ALTER TABLE player_conversations        ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE video_reports               ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE parent_password_reset_codes ALTER COLUMN parent_id DROP NOT NULL;
```

- [ ] **Step 2: Write `0058_player_details_app_fields.sql`**

```sql
-- player_details becomes the one home for a kid's app-only details, keyed on
-- the CRM player. Name, birthday, age, team and gender stay on crm_players.
-- birthdate here is only used when crm_players.birthday is blank.
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS birthdate                   DATE;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS secondary_position          TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS dominant_foot               TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS photo_url                   TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS strengths                   TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS focus_areas                 TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS long_term_development_notes TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS shirt_size                  TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS location                    TEXT;
ALTER TABLE player_details ADD COLUMN IF NOT EXISTS in_privates                 BOOLEAN;
```

- [ ] **Step 3: Apply (production: confirm with David first)**

```bash
cd /Users/davidfales/davids-private-training-app && npm run migrate
```

Expected: both files reported as applied. The runner wraps each file in a transaction, so a failure leaves nothing half-applied.

- [ ] **Step 4: Verify the live site is unaffected**

```bash
node --input-type=module -e '
import { neon } from "@neondatabase/serverless"; import dotenv from "dotenv";
dotenv.config({path:".env.local",quiet:true}); dotenv.config({quiet:true});
const sql = neon(process.env.DATABASE_URL);
console.log(await sql`select table_name, column_name from information_schema.columns where column_name in (${"crm_player_id"},${"crm_parent_id"},${"done_by_staff_id"},${"pinned_by_staff_id"},${"resolved_by_staff_id"},${"recommended_by_staff_id"}) and table_schema=${"public"} order by 1,2`);
console.log(await sql`select count(*)::int n, count(crm_player_id)::int with_crm from player_tests`);'
```

Expected: the columns listed above, and `player_tests` still `n: 627` (or current) with `with_crm: 0`. Then open the deployed site's player page as admin and confirm it still loads.

- [ ] **Step 5: Commit**

```bash
git add migrations/0057_crm_identity_columns.sql migrations/0058_player_details_app_fields.sql
git commit -m "Add CRM id columns to training tables and app fields to player_details

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: CRM pure helpers: temp password and invite email

**Files:**
- Create: `/Users/davidfales/davids-soccer-training-crm/lib/appAccessCore.ts`
- Test: `/Users/davidfales/davids-soccer-training-crm/lib/appAccessCore.test.ts`

**Interfaces:**
- Produces:
  - `type AppAccessKind = 'parent' | 'staff'`
  - `parseKind(value: string): AppAccessKind | null`
  - `TEMP_PASSWORD_ALPHABET: string`, `TEMP_PASSWORD_LENGTH = 10`, `TEMP_PASSWORD_TTL_DAYS = 7`
  - `generateTempPassword(): string`
  - `formatNameList(names: string[]): string`
  - `buildInviteEmail(input: InviteEmailInput): { subject: string; text: string; html: string }` where `InviteEmailInput = { kind: AppAccessKind; name: string | null; email: string; tempPassword: string; playerNames: string[]; loginUrl: string }`

No DB import in this file, so tests run without a database.

- [ ] **Step 1: Write the failing tests**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteEmail,
  formatNameList,
  generateTempPassword,
  parseKind,
  TEMP_PASSWORD_ALPHABET,
  TEMP_PASSWORD_LENGTH,
} from './appAccessCore';

test('temp password has the right length and only unambiguous characters', () => {
  for (let i = 0; i < 200; i++) {
    const pw = generateTempPassword();
    assert.equal(pw.length, TEMP_PASSWORD_LENGTH);
    for (const ch of pw) assert.ok(TEMP_PASSWORD_ALPHABET.includes(ch), `unexpected ${ch}`);
    assert.doesNotMatch(pw, /[0O1lIio]/);
  }
});

test('temp passwords are not repeated', () => {
  const seen = new Set(Array.from({ length: 500 }, generateTempPassword));
  assert.equal(seen.size, 500);
});

test('parseKind accepts only parent and staff', () => {
  assert.equal(parseKind('parent'), 'parent');
  assert.equal(parseKind('staff'), 'staff');
  assert.equal(parseKind('admin'), null);
  assert.equal(parseKind(''), null);
});

test('formatNameList joins names in plain English', () => {
  assert.equal(formatNameList([]), '');
  assert.equal(formatNameList(['Ava']), 'Ava');
  assert.equal(formatNameList(['Ava', 'Ben']), 'Ava and Ben');
  assert.equal(formatNameList(['Ava', 'Ben', 'Cal']), 'Ava, Ben and Cal');
});

test('parent invite email carries login link, email, temp password and kids', () => {
  const mail = buildInviteEmail({
    kind: 'parent',
    name: 'Jamie Rivera',
    email: 'jamie@example.test',
    tempPassword: 'Abc234defG',
    playerNames: ['Ava', 'Ben'],
    loginUrl: 'https://app.example.test/login',
  });
  assert.equal(mail.subject, "Your David's Soccer Training app account");
  for (const part of [mail.text, mail.html]) {
    assert.match(part, /Hi Jamie,/);
    assert.match(part, /https:\/\/app\.example\.test\/login/);
    assert.match(part, /jamie@example\.test/);
    assert.match(part, /Abc234defG/);
    assert.match(part, /7 days/);
    assert.match(part, /Ava and Ben/);
  }
});

test('staff invite email skips the kids sentence', () => {
  const mail = buildInviteEmail({
    kind: 'staff',
    name: 'Coach Sam',
    email: 'sam@example.test',
    tempPassword: 'Abc234defG',
    playerNames: [],
    loginUrl: 'https://app.example.test/login',
  });
  assert.doesNotMatch(mail.text, /details about/);
  assert.match(mail.text, /coach/i);
});

test('names are HTML-escaped in the html body', () => {
  const mail = buildInviteEmail({
    kind: 'parent',
    name: '<b>Eve</b>',
    email: 'eve@example.test',
    tempPassword: 'Abc234defG',
    playerNames: ['<script>x</script>'],
    loginUrl: 'https://app.example.test/login',
  });
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /&lt;script&gt;/);
});
```

- [ ] **Step 2: Run to verify they fail**

```bash
cd /Users/davidfales/davids-soccer-training-crm && npx tsx --test lib/appAccessCore.test.ts
```

Expected: FAIL, cannot find module `./appAccessCore`.

- [ ] **Step 3: Implement**

```ts
import { randomInt } from 'node:crypto';

export type AppAccessKind = 'parent' | 'staff';

/** No 0/O, 1/l/I or i/o, so a password read off a phone can't be misread. */
export const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
export const TEMP_PASSWORD_LENGTH = 10;
export const TEMP_PASSWORD_TTL_DAYS = 7;

export function parseKind(value: string): AppAccessKind | null {
  return value === 'parent' || value === 'staff' ? value : null;
}

export function generateTempPassword(): string {
  let out = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
}

export function formatNameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function firstName(full: string | null): string {
  return (full ?? '').trim().split(/\s+/)[0] || 'there';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type InviteEmailInput = {
  kind: AppAccessKind;
  name: string | null;
  email: string;
  tempPassword: string;
  playerNames: string[];
  loginUrl: string;
};

export function buildInviteEmail(input: InviteEmailInput) {
  const hi = `Hi ${firstName(input.name)},`;
  const intro =
    input.kind === 'parent'
      ? "Coach David set up your training app account."
      : 'Coach David set up your coach login for the training app.';
  const kids = formatNameList(input.playerNames);
  const after =
    input.kind === 'parent' && kids
      ? `After logging in you'll pick your own password and fill in a few details about ${kids}.`
      : "After logging in you'll pick your own password.";

  const text = [
    hi,
    '',
    intro,
    '',
    `Log in: ${input.loginUrl}`,
    `Email: ${input.email}`,
    `Temporary password: ${input.tempPassword} (works for ${TEMP_PASSWORD_TTL_DAYS} days)`,
    '',
    after,
  ].join('\n');

  const html = `
<p>${escapeHtml(hi)}</p>
<p>${escapeHtml(intro)}</p>
<p>
  Log in: <a href="${escapeHtml(input.loginUrl)}">${escapeHtml(input.loginUrl)}</a><br>
  Email: ${escapeHtml(input.email)}<br>
  Temporary password: <strong style="font-family:monospace;font-size:16px">${escapeHtml(input.tempPassword)}</strong>
  (works for ${TEMP_PASSWORD_TTL_DAYS} days)
</p>
<p>${escapeHtml(after)}</p>`.trim();

  return { subject: "Your David's Soccer Training app account", text, html };
}
```

- [ ] **Step 4: Run to verify they pass**

```bash
npx tsx --test lib/appAccessCore.test.ts
```

Expected: `# pass 7`, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add lib/appAccessCore.ts lib/appAccessCore.test.ts
git commit -m "Add temp-password and invite-email helpers for app access

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: CRM app-access service and API route

**Files:**
- Modify: `/Users/davidfales/davids-soccer-training-crm/package.json` (add `bcryptjs`)
- Create: `/Users/davidfales/davids-soccer-training-crm/lib/appAccess.ts`
- Create: `/Users/davidfales/davids-soccer-training-crm/app/api/app-access/[kind]/[id]/route.ts`
- Modify: `/Users/davidfales/davids-soccer-training-crm/.env.local` (add `TRAINING_APP_URL`; not committed)

**Interfaces:**
- Consumes: Task 5 exports; `query`, `getClient` from `@/lib/db`; `sendEmail` from `@/lib/email`; `jsonResponse`, `errorResponse` from `@/lib/api-helpers`; tables from Task 3.
- Produces:
  - `type AppAccessStatus = { enabled: boolean; hasLogin: boolean; invitedAt: string | null; lastLoginAt: string | null; mustFinishSetup: boolean }`
  - `class AppAccessError extends Error { status: number }`
  - `getAppAccess(kind, id): Promise<AppAccessStatus>`
  - `grantAppAccess(kind, id, loginUrl): Promise<{ tempPassword: string; emailSent: boolean; emailError: string | null }>`
  - `revokeAppAccess(kind, id): Promise<void>`
  - HTTP: `GET|POST|DELETE /api/app-access/{parent|staff}/{id}`. GET and DELETE return `AppAccessStatus`. POST returns `{ status: AppAccessStatus, emailSent: boolean, emailError: string | null, tempPassword: string | null }`; `tempPassword` is non-null only when the email failed. Errors return `{ error: string }` with status 400, 404, 409 or 500.

The route sits under the CRM's cookie-gated `/api`, so only a signed-in CRM user can call it. No middleware change.

- [ ] **Step 1: Add the dependency and env var**

```bash
cd /Users/davidfales/davids-soccer-training-crm && npm install bcryptjs@^3.0.3
grep -q '^TRAINING_APP_URL=' .env.local || echo 'TRAINING_APP_URL=http://localhost:3000' >> .env.local
```

Before deploying, set `TRAINING_APP_URL` in the CRM's Vercel project to the training app's production URL. Ask David for the value.

- [ ] **Step 2: Write `lib/appAccess.ts`**

```ts
import bcrypt from 'bcryptjs';
import { getClient, query } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import {
  buildInviteEmail,
  generateTempPassword,
  TEMP_PASSWORD_TTL_DAYS,
  type AppAccessKind,
} from '@/lib/appAccessCore';

export type AppAccessStatus = {
  enabled: boolean;
  hasLogin: boolean;
  invitedAt: string | null;
  lastLoginAt: string | null;
  mustFinishSetup: boolean;
};

export class AppAccessError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

type Subject = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  appEnabled: boolean;
  playerNames: string[];
};

const LOGIN_COLUMN: Record<AppAccessKind, 'crm_parent_id' | 'crm_staff_id'> = {
  parent: 'crm_parent_id',
  staff: 'crm_staff_id',
};

async function loadSubject(kind: AppAccessKind, id: number): Promise<Subject> {
  if (kind === 'parent') {
    const r = await query(
      `SELECT p.id, p.name, p.email, p.phone, p.app_enabled,
              COALESCE(ARRAY(SELECT k.name FROM crm_players k WHERE k.parent_id = p.id ORDER BY k.created_at), '{}') AS player_names
         FROM crm_parents p WHERE p.id = $1`,
      [id]
    );
    const row = r.rows[0];
    if (!row) throw new AppAccessError('Contact not found', 404);
    return { id: row.id, name: row.name, email: row.email, phone: row.phone, appEnabled: row.app_enabled, playerNames: row.player_names };
  }
  const r = await query(`SELECT id, name, email, phone FROM crm_staff WHERE id = $1`, [id]);
  const row = r.rows[0];
  if (!row) throw new AppAccessError('Staff member not found', 404);
  return { id: row.id, name: row.name, email: row.email, phone: row.phone, appEnabled: true, playerNames: [] };
}

export async function getAppAccess(kind: AppAccessKind, id: number): Promise<AppAccessStatus> {
  const subject = await loadSubject(kind, id);
  const r = await query(
    `SELECT invited_at, last_login_at, must_finish_setup FROM app_logins WHERE ${LOGIN_COLUMN[kind]} = $1`,
    [id]
  );
  const login = r.rows[0];
  const hasLogin = Boolean(login);
  return {
    enabled: hasLogin && subject.appEnabled,
    hasLogin,
    invitedAt: login?.invited_at ? new Date(login.invited_at).toISOString() : null,
    lastLoginAt: login?.last_login_at ? new Date(login.last_login_at).toISOString() : null,
    mustFinishSetup: Boolean(login?.must_finish_setup),
  };
}

/** Two enabled logins sharing an email or phone would make login ambiguous. */
async function assertNoClash(kind: AppAccessKind, subject: Subject) {
  const email = subject.email?.trim().toLowerCase() || null;
  const phone = (subject.phone ?? '').replace(/\D/g, '').slice(-10) || null;
  const r =
    kind === 'parent'
      ? await query(
          `SELECT name FROM crm_parents
            WHERE app_enabled AND id <> $1
              AND ((lower(email) = $2) OR ($3::text IS NOT NULL AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = $3))
            LIMIT 1`,
          [subject.id, email, phone]
        )
      : await query(
          `SELECT s.name FROM crm_staff s JOIN app_logins l ON l.crm_staff_id = s.id
            WHERE s.id <> $1
              AND ((lower(s.email) = $2) OR ($3::text IS NOT NULL AND right(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g'), 10) = $3))
            LIMIT 1`,
          [subject.id, email, phone]
        );
  if (r.rows[0]) {
    throw new AppAccessError(
      `${r.rows[0].name} already has app access with this email or phone. Fix the duplicate first.`,
      409
    );
  }
}

export async function grantAppAccess(kind: AppAccessKind, id: number, loginUrl: string) {
  const subject = await loadSubject(kind, id);
  if (!subject.email) throw new AppAccessError('Add an email address first. The invite is sent by email.', 400);
  await assertNoClash(kind, subject);

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const column = LOGIN_COLUMN[kind];

  const client = await getClient();
  try {
    await client.query('BEGIN');
    if (kind === 'parent') {
      await client.query(`UPDATE crm_parents SET app_enabled = true, updated_at = now() WHERE id = $1`, [id]);
    }
    await client.query(
      `INSERT INTO app_logins (${column}, password_hash, must_finish_setup, temp_password_expires_at, invited_at)
       VALUES ($1, $2, true, now() + make_interval(days => $3), now())
       ON CONFLICT (${column}) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             must_finish_setup = true,
             temp_password_expires_at = EXCLUDED.temp_password_expires_at,
             invited_at = now(),
             updated_at = now()`,
      [id, passwordHash, TEMP_PASSWORD_TTL_DAYS]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const mail = buildInviteEmail({
    kind,
    name: subject.name,
    email: subject.email,
    tempPassword,
    playerNames: subject.playerNames,
    loginUrl,
  });
  try {
    await sendEmail({ to: subject.email, subject: mail.subject, html: mail.html, text: mail.text });
    return { tempPassword, emailSent: true, emailError: null as string | null };
  } catch (error) {
    console.error('App access invite email failed', { kind, id, message: (error as Error).message });
    return { tempPassword, emailSent: false, emailError: (error as Error).message };
  }
}

export async function revokeAppAccess(kind: AppAccessKind, id: number) {
  await loadSubject(kind, id);
  if (kind === 'parent') {
    await query(`UPDATE crm_parents SET app_enabled = false, updated_at = now() WHERE id = $1`, [id]);
  } else {
    await query(`DELETE FROM app_logins WHERE crm_staff_id = $1`, [id]);
  }
}
```

- [ ] **Step 3: Write the route `app/api/app-access/[kind]/[id]/route.ts`**

```ts
import { NextRequest } from 'next/server';
import { errorResponse, jsonResponse } from '@/lib/api-helpers';
import { parseKind, type AppAccessKind } from '@/lib/appAccessCore';
import { AppAccessError, getAppAccess, grantAppAccess, revokeAppAccess } from '@/lib/appAccess';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ kind: string; id: string }> };

async function target(ctx: Ctx): Promise<{ kind: AppAccessKind; id: number }> {
  const { kind, id } = await ctx.params;
  const parsedKind = parseKind(kind);
  const parsedId = Number(id);
  if (!parsedKind || !Number.isInteger(parsedId) || parsedId <= 0) {
    throw new AppAccessError('Not found', 404);
  }
  return { kind: parsedKind, id: parsedId };
}

function fail(error: unknown) {
  if (error instanceof AppAccessError) return errorResponse(error.message, error.status);
  console.error('app-access route error', error);
  return errorResponse('Something went wrong', 500);
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const { kind, id } = await target(ctx);
    return jsonResponse(await getAppAccess(kind, id));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(_req: NextRequest, ctx: Ctx) {
  try {
    const { kind, id } = await target(ctx);
    const base = process.env.TRAINING_APP_URL;
    if (!base) return errorResponse('TRAINING_APP_URL is not set in the CRM.', 500);
    const result = await grantAppAccess(kind, id, `${base.replace(/\/$/, '')}/login`);
    return jsonResponse({
      status: await getAppAccess(kind, id),
      emailSent: result.emailSent,
      emailError: result.emailError,
      // Shown once so it can be texted by hand; only when the email failed.
      tempPassword: result.emailSent ? null : result.tempPassword,
    });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  try {
    const { kind, id } = await target(ctx);
    await revokeAppAccess(kind, id);
    return jsonResponse(await getAppAccess(kind, id));
  } catch (error) {
    return fail(error);
  }
}
```

- [ ] **Step 4: Type-check and lint**

```bash
npx tsc --noEmit && npx eslint lib/appAccess.ts lib/appAccessCore.ts "app/api/app-access/[kind]/[id]/route.ts"
```

Expected: no output from either.

- [ ] **Step 5: Smoke-test the read path against a real contact**

```bash
npx next dev -p 3001   # leave running, in its own terminal
```

Sign in to the CRM at `http://localhost:3001` in the browser pane, then in the page run `await (await fetch('/api/app-access/parent/105')).json()`.
Expected: `{ enabled: false, hasLogin: false, invitedAt: null, lastLoginAt: null, mustFinishSetup: false }`. `/api/app-access/admin/105` returns 404; `/api/app-access/parent/999999` returns 404 `Contact not found`.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json lib/appAccess.ts "app/api/app-access/[kind]/[id]/route.ts"
git commit -m "Add app-access service and route: grant, resend, revoke training-app logins

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: App access card on the contact page and staff page

**Files:**
- Create: `/Users/davidfales/davids-soccer-training-crm/components/common/AppAccessCard.tsx`
- Modify: `/Users/davidfales/davids-soccer-training-crm/components/contacts/ContactDetail.tsx` (import; render before the `{/* Contact Info */}` card at line ~362)
- Modify: `/Users/davidfales/davids-soccer-training-crm/app/staff/page.tsx` (import; render inside each staff `<CardContent>`, after the header `<Box>` that starts at line ~294)

**Interfaces:**
- Consumes: Task 6 HTTP route and `AppAccessStatus` shape; `formatArizonaDate` from `@/lib/timezone`.
- Produces: `<AppAccessCard kind="parent" | "staff" id={number} email={string | null} compact?={boolean} />`.

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { formatArizonaDate } from '@/lib/timezone';

type Status = {
  enabled: boolean;
  hasLogin: boolean;
  invitedAt: string | null;
  lastLoginAt: string | null;
  mustFinishSetup: boolean;
};

type Props = { kind: 'parent' | 'staff'; id: number; email: string | null; compact?: boolean };

export default function AppAccessCard({ kind, id, email, compact = false }: Props) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ severity: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const url = `/api/app-access/${kind}/${id}`;

  const load = useCallback(async () => {
    const res = await fetch(url);
    if (res.ok) setStatus(await res.json());
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  async function grant() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(url, { method: 'POST' });
      const body = await res.json();
      if (!res.ok) {
        setNotice({ severity: 'error', text: body.error ?? 'Could not create the account.' });
        return;
      }
      setStatus(body.status);
      setNotice(
        body.emailSent
          ? { severity: 'success', text: `Emailed a temporary password to ${email}.` }
          : {
              severity: 'warning',
              text: `The email failed (${body.emailError}). Text them this temporary password instead. It is shown only once: ${body.tempPassword}`,
            }
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!window.confirm('Turn off app access? They will not be able to log in until you resend.')) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(url, { method: 'DELETE' });
      const body = await res.json();
      if (res.ok) setStatus(body);
      else setNotice({ severity: 'error', text: body.error ?? 'Could not turn off access.' });
    } finally {
      setBusy(false);
    }
  }

  const detail = status?.enabled
    ? [
        status.invitedAt ? `Invited ${formatArizonaDate(status.invitedAt)}` : null,
        `Last login ${status.lastLoginAt ? formatArizonaDate(status.lastLoginAt) : 'never'}`,
        status.mustFinishSetup ? 'Has not finished setup' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  const body = (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Typography variant={compact ? 'subtitle2' : 'h6'} sx={{ fontWeight: 600 }}>
          App access
        </Typography>
        {status && (
          <Chip
            size="small"
            label={status.enabled ? 'Active' : 'Off'}
            color={status.enabled ? 'success' : 'default'}
            variant={status.enabled ? 'filled' : 'outlined'}
          />
        )}
      </Box>
      {detail && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {detail}
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {status?.enabled ? (
          <>
            <Button size="small" variant="outlined" disabled={busy || !email} onClick={grant}>
              Resend / reset password
            </Button>
            <Button size="small" color="error" disabled={busy} onClick={revoke}>
              Turn off app access
            </Button>
          </>
        ) : (
          <Button size="small" variant="contained" disabled={busy || !email || !status} onClick={grant}>
            Create app account
          </Button>
        )}
      </Box>
      {!email && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Add an email address first. The invite is sent by email.
        </Typography>
      )}
      {notice && (
        <Alert severity={notice.severity} sx={{ mt: 1.5 }}>
          {notice.text}
        </Alert>
      )}
    </>
  );

  if (compact) return <Box sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}>{body}</Box>;
  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
```

- [ ] **Step 2: Put it on the contact page**

In `components/contacts/ContactDetail.tsx`, add with the other imports:

```tsx
import AppAccessCard from '@/components/common/AppAccessCard';
```

and directly above `{/* Contact Info */}`:

```tsx
      <AppAccessCard kind="parent" id={Number(parent.id)} email={parent.email ?? null} />

```

- [ ] **Step 3: Put it on the staff page**

In `app/staff/page.tsx`, add the same import, then inside `staff.map((s) => (` find the `<CardContent>` whose first child is `<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>`. Directly after that `<Box>`'s closing `</Box>` and before `</CardContent>`, add:

```tsx
                <AppAccessCard kind="staff" id={s.id} email={s.email} compact />
```

- [ ] **Step 4: Type-check and lint**

```bash
npx tsc --noEmit && npx eslint components/common/AppAccessCard.tsx components/contacts/ContactDetail.tsx app/staff/page.tsx
```

Expected: no output.

- [ ] **Step 5: Look at it**

With the CRM dev server on 3001, open a contact (`/contacts/105`) and `/staff` in the browser pane. Expected: an "App access" card above Contact Info showing `Off` and an enabled **Create app account** button. Each staff card has a compact "App access" section. A contact without an email shows the button disabled with the "Add an email address first" caption. **Do not click the button on a real contact.** Task 8 does the live test.

- [ ] **Step 6: Commit**

```bash
git add components/common/AppAccessCard.tsx components/contacts/ContactDetail.tsx app/staff/page.tsx
git commit -m "Show App access card on contacts and staff: create, resend, turn off

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: End-to-end check with a test contact

**Files:** none committed. Writes test rows to production and removes them by id.

Before starting, ask David which inbox should receive the test invite. Call it `TEST_INVITE_EMAIL` below.

- [ ] **Step 1: Create a test CRM parent and player, recording their ids**

```bash
cd /Users/davidfales/davids-private-training-app && TEST_INVITE_EMAIL='<ask David>' node --input-type=module -e '
import { neon } from "@neondatabase/serverless"; import dotenv from "dotenv";
dotenv.config({path:".env.local",quiet:true}); dotenv.config({quiet:true});
const sql = neon(process.env.DATABASE_URL);
const [p] = await sql`insert into crm_parents (name, email, notes) values (${"App Access Test"}, ${process.env.TEST_INVITE_EMAIL}, ${"temporary test row, delete me"}) returning id`;
const [k] = await sql`insert into crm_players (parent_id, name) values (${p.id}, ${"Test Kid"}) returning id`;
console.log({ crm_parent_id: p.id, crm_player_id: k.id });'
```

Expected: prints both ids. Write them down; Step 5 deletes exactly these.

- [ ] **Step 2: Click Create app account**

Open `http://localhost:3001/contacts/<crm_parent_id>` and click **Create app account**.
Expected: green "Emailed a temporary password to …", chip `Active`, "Invited {today} · Last login never · Has not finished setup". The email arrives with the login link `http://localhost:3000/login`, the address, a 10-character password, "works for 7 days" and "Test Kid".

- [ ] **Step 3: Check the rows**

```bash
node --input-type=module -e '
import { neon } from "@neondatabase/serverless"; import dotenv from "dotenv";
dotenv.config({path:".env.local",quiet:true}); dotenv.config({quiet:true});
const sql = neon(process.env.DATABASE_URL);
const id = Number(process.argv[1]);
console.log(await sql`select app_enabled from crm_parents where id = ${id}`);
console.log(await sql`select left(password_hash, 4) hash_prefix, must_finish_setup, temp_password_expires_at > now() + interval ${"6 days"} as expires_in_7d from app_logins where crm_parent_id = ${id}`);' <crm_parent_id>
```

Expected: `app_enabled: true`; one `app_logins` row with `hash_prefix: '$2a$'` or `'$2b$'`, `must_finish_setup: true`, `expires_in_7d: true`. Also confirm `GET /api/parents/<crm_parent_id>` in the CRM returns no field containing `password`.

- [ ] **Step 4: Resend, then turn off**

Click **Resend / reset password**. Expected: a second email with a different password, and `app_logins.password_hash` changes (re-run Step 3). Click **Turn off app access**, confirm. Expected: chip `Off`, `crm_parents.app_enabled = false`, `app_logins` row still present.

- [ ] **Step 5: Remove the test rows by id**

```bash
node --input-type=module -e '
import { neon } from "@neondatabase/serverless"; import dotenv from "dotenv";
dotenv.config({path:".env.local",quiet:true}); dotenv.config({quiet:true});
const sql = neon(process.env.DATABASE_URL);
const [parentId, playerId] = process.argv.slice(1).map(Number);
console.log(await sql`delete from crm_players where id = ${playerId} and parent_id = ${parentId} returning id`);
console.log(await sql`delete from crm_parents where id = ${parentId} and name = ${"App Access Test"} returning id`);
console.log(await sql`select count(*)::int from app_logins where crm_parent_id = ${parentId}`);' <crm_parent_id> <crm_player_id>
```

Expected: one id returned by each delete, and `count: 0` (the login row went with the parent via `ON DELETE CASCADE`). If the CRM created reminders for the test parent, delete those by `parent_id = <crm_parent_id>` first. The delete of `crm_parents` fails on the foreign key otherwise.

- [ ] **Step 6: Run the unit tests once more**

```bash
cd /Users/davidfales/davids-soccer-training-crm && npx tsx --test lib/appAccessCore.test.ts
```

Expected: `# pass 7`. Plan 1 is done. Deploy the CRM branch only after `TRAINING_APP_URL` is set in its Vercel project. Invites sent before plans 2–3 ship will log in once the cutover happens, as long as they are within 7 days; resend after the cutover otherwise.

---

## Plans 2 and 3 (written after plan 1 lands)

These get their own documents, because each is large and they ship together at cutover. The shape below is fixed so plan 1's names hold.

**Plan 2: app login** (training app)
- `lib/auth.ts`: staff-then-parent authorize against `crm_staff` / `crm_parents` + `app_logins`; refuse ambiguous matches and expired temp passwords; JWT `{ kind, staffId | crmParentId, isAdmin, mustFinishSetup }`; write `last_login_at`. Pure matching rules in `lib/loginRules.ts` with `node --test` tests.
- `types/next-auth.d.ts`, `lib/adminAuth.ts`, `lib/assertOwnsPlayer.ts` (CRM-id ownership), `middleware.ts` (forced `/welcome` redirect, admin = staff).
- `/welcome` (set password, then kid details into `player_details`) and its APIs.
- `/api/parents/me` and password reset (`app/api/parents/password-reset/*`) on `crm_parents` + `app_logins`.
- Delete `/signup`, `/setup/[token]`, `/api/parents/signup`, `/api/parents/setup/[token]`, `/api/admin/parents*`, `/admin/parent/*`, `/admin/aprent/*`, `app/ui/SignupForm.tsx`, and the signup links in `app/page.tsx`, `app/ui/PublicSiteHeader.tsx`, `app/login/page.tsx`.

**Plan 3: app data** (training app, ~120 files)
- Shared: `lib/playerIdentity.ts` (load a CRM player + `player_details` + parent), per-kid session counts from `crm_session_players` / `crm_first_session_players`, used by `lib/playerRankData.ts`, `lib/getPlayerRank.ts`, `lib/computePlayerProfile.ts`, `lib/chat-context.ts`, `lib/openai-chat.ts`, `lib/coachReminders.ts`, `lib/playerPrintSheet.ts`, `lib/scoreCard.ts`, `lib/crmMatch.ts`, `lib/groupSessions.ts`, `lib/adminSms.ts`.
- Parent pages: `app/players/page.tsx`, `app/player/[playerId]/**` (layout, 7 pages, 18 UI components).
- Parent APIs: `app/api/players/[playerId]/**` (24 routes), `app/api/signed-documents`, `app/private-training-waiver/*`, `app/api/cron/birthday-text`.
- Admin: `app/admin/player/[playerId]/**`, `app/admin/players`, `app/admin/coach/add-{goal,report,tests}`, `app/admin/challenges`, `app/admin/video-reports`, `app/admin/ui/AdminVideos.tsx`, `app/api/admin/players/[playerId]/**` (live routes only), `app/api/admin/{challenges,videos,video-reports}`.
- Booking and group sessions that look up app parents: `app/book`, `app/admin/booking-requests`, `app/group-sessions/[id]`, `app/api/group-sessions/checkout`, `app/r/[token]`.
- Cutover checklist: staff passwords set via the CRM, preview deploy login as staff, rotate `AUTH_SECRET`, deploy plans 2 + 3 together.

## Carry-forward from the plan 1 final review (2026-12-16)

Plans 2 and 3 must absorb these. None blocks deploying plan 1.

**Before plan 3 writes any `crm_player_id` row**
- Change the training-history foreign keys from `ON DELETE CASCADE` to `ON DELETE SET NULL` (or RESTRICT). With CASCADE, deleting a contact in the CRM (`crm_parents` → `crm_players` cascade) would wipe that kid's tests, reports, goals, videos and chats. The columns are empty today, so this is free now.

**Cutover checklist (plans 2 + 3 ship together)**
- Keep `TRAINING_APP_URL` unset in the CRM's production env until cutover. The POST refuses without it, so the button can't send invites whose login doesn't work yet.
- Send staff invites within 7 days before the cutover deploy (temp passwords expire after 7 days).
- Re-copy the archive right before cutover: the live app keeps writing to `public.parents` / `public.players` until then. Add a `--refresh` mode to `scripts/archive-legacy-identity.mjs` that drops and re-copies in one transaction, because a plain re-run reports DIFF and exits.

**Plan 2 (login)**
- Match identities with `lower(trim(email))` and the CRM's last-10-digits phone rule. Use one shared expression; the app's `normalizePhoneForLookup` differs today.
- Expiry rule: reject when `must_finish_setup AND temp_password_expires_at < now()`. On set-password, set `temp_password_expires_at = NULL` and `updated_at = now()`. Every `app_logins` writer sets `updated_at` (there is no trigger).
- Revocation must end live sessions: re-check `crm_parents.app_enabled` and the `app_logins` row per request (or on a short TTL), not only at sign-in.
- A parent and a staff member can still share an email or phone if the CRM record is edited after access is granted. Login must refuse an ambiguous match with "Contact Coach David", not guess.

**Plan 3 (data)**
- Switch `ON CONFLICT` arbiters to the new `(challenge_id, crm_player_id)`, `(crm_player_id, video_id)` and `(crm_player_id)` unique indexes.
- Count sessions through the `crm_session_attendees` view (migration 0055), not only the junction tables. Otherwise first sessions booked straight into the CRM are undercounted.
- `player_details`: pick one notes column (`notes` is written by the coach roster; `long_term_development_notes` came from `players`). Treat `age` / `team` as CRM-owned.
- `player_details.crm_player_id` has no FK to `crm_players`; add one.
- The CRM reads app tables by the old ids: `app/api/logic/route.ts` (players, player_tests, player_profiles), `app/api/email-blast/route.ts` (parents), `app/api/cron/send-reminders/route.ts` (players). Plan 3 needs CRM-side changes for these.
- Cleanup phase: drop `legacy.parents.password_hash` once it is no longer needed.
