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
