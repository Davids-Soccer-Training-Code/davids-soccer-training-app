-- 0062: player program dashboard data.
-- Adds coach-created custom tests and their results, player film submissions,
-- a per-player development focus, and a 'final' coaching report type.
-- Every statement is additive: nothing existing is dropped or rewritten. The
-- report type constraint is only widened (it keeps all current values).
-- Keyed by crm_player_id (crm_players.id), matching the rest of the CRM schema.
-- Runs in one transaction (scripts/migrate.mjs). No BEGIN/COMMIT here.

-- 1. Custom tests a coach defines for a player.
CREATE TABLE player_custom_tests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crm_player_id INTEGER NOT NULL REFERENCES crm_players(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  description   TEXT,
  measure       TEXT NOT NULL,
  unit          TEXT NOT NULL,
  attempts      INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 20),
  scoring       TEXT NOT NULL CHECK (scoring IN ('best', 'average', 'total')),
  direction     TEXT NOT NULL CHECK (direction IN ('higher', 'lower')),
  target        NUMERIC,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX player_custom_tests_crm_player_id_idx
  ON player_custom_tests(crm_player_id);

CREATE TRIGGER player_custom_tests_set_updated_at BEFORE UPDATE ON player_custom_tests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. One row per recorded test session.
CREATE TABLE player_custom_test_results (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id        UUID NOT NULL REFERENCES player_custom_tests(id) ON DELETE CASCADE,
  result_date    DATE NOT NULL,
  attempt_values NUMERIC[] NOT NULL,
  score          NUMERIC NOT NULL,
  notes          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX player_custom_test_results_test_id_result_date_idx
  ON player_custom_test_results(test_id, result_date);

CREATE TRIGGER player_custom_test_results_set_updated_at BEFORE UPDATE ON player_custom_test_results
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. Film a player submits for coach review.
CREATE TABLE player_film_submissions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crm_player_id    INTEGER NOT NULL REFERENCES crm_players(id) ON DELETE CASCADE,
  crm_package_id   INTEGER,
  title            TEXT NOT NULL,
  notes            TEXT,
  source           TEXT NOT NULL CHECK (source IN ('upload', 'link')),
  video_url        TEXT NOT NULL,
  file_name        TEXT,
  size_bytes       BIGINT,
  duration_seconds INTEGER,
  status           TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed')),
  response_kind    TEXT CHECK (response_kind IN ('upload', 'youtube')),
  response_url     TEXT,
  response_notes   TEXT,
  reviewed_at      TIMESTAMPTZ,
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX player_film_submissions_crm_player_id_submitted_at_idx
  ON player_film_submissions(crm_player_id, submitted_at DESC);

CREATE TRIGGER player_film_submissions_set_updated_at BEFORE UPDATE ON player_film_submissions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. One development focus per player.
CREATE TABLE player_program_focus (
  crm_player_id INTEGER PRIMARY KEY REFERENCES crm_players(id) ON DELETE CASCADE,
  focus         TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER player_program_focus_set_updated_at BEFORE UPDATE ON player_program_focus
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. Coaching reports: add the 'final' type.
ALTER TABLE player_coaching_reports DROP CONSTRAINT IF EXISTS player_coaching_reports_type_check;
ALTER TABLE player_coaching_reports ADD CONSTRAINT player_coaching_reports_type_check
  CHECK (type IN ('baseline', 'progress', 'final', 'blurb'));
