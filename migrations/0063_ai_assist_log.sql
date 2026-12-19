-- One row per AI assist request: speed, cost and outcome. No prompt or
-- answer text is stored.
CREATE TABLE ai_assist_log (
  id               BIGSERIAL PRIMARY KEY,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  crm_staff_id     INTEGER,
  crm_player_id    INTEGER NOT NULL,
  form             TEXT NOT NULL CHECK (form IN ('test', 'score', 'report')),
  report_type      TEXT,
  duration_ms      INTEGER NOT NULL,
  input_tokens     INTEGER NOT NULL DEFAULT 0,
  output_tokens    INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  outcome          TEXT NOT NULL CHECK (outcome IN ('ok', 'retried_ok', 'invalid', 'error', 'timeout')),
  error            TEXT
);

CREATE INDEX ai_assist_log_created_at_idx ON ai_assist_log (created_at);
