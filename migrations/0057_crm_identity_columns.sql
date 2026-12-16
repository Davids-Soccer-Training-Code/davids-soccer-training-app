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
