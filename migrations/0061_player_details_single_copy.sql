-- 0061: each piece of kid info lives in exactly one place.
-- crm_players owns name, team, gender, birthday, age and notes.
-- player_details keeps only position, secondary_position, dominant_foot,
-- shirt_size, location, photo_url and in_privates. strengths and focus_areas
-- are gone entirely (they were empty in prod).
-- Runs in one transaction (scripts/migrate.mjs). Deploy the matching app code
-- first or together: it no longer reads or writes the columns dropped here.

-- 1. Keep anything only player_details knew before the columns go.
UPDATE crm_players pl
SET birthday = d.birthdate,
    age = date_part('year', age(current_date, d.birthdate))::int,
    updated_at = now()
FROM player_details d
WHERE d.crm_player_id = pl.id
  AND pl.birthday IS NULL
  AND d.birthdate IS NOT NULL;

UPDATE crm_players pl
SET notes = btrim(d.notes),
    updated_at = now()
FROM player_details d
WHERE d.crm_player_id = pl.id
  AND (pl.notes IS NULL OR btrim(pl.notes) = '')
  AND d.notes IS NOT NULL
  AND btrim(d.notes) <> '';

-- 2. Drop the duplicate columns.
ALTER TABLE player_details DROP COLUMN IF EXISTS age;
ALTER TABLE player_details DROP COLUMN IF EXISTS team;
ALTER TABLE player_details DROP COLUMN IF EXISTS notes;
ALTER TABLE player_details DROP COLUMN IF EXISTS birthdate;
ALTER TABLE player_details DROP COLUMN IF EXISTS strengths;
ALTER TABLE player_details DROP COLUMN IF EXISTS focus_areas;
