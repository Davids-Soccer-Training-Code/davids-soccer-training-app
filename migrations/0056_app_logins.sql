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
