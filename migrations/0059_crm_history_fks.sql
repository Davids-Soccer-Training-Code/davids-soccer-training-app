-- 0059: training history keeps its rows when a CRM contact is deleted, and
-- player_details gets the FK it was missing. Additive for the live app: the
-- crm_player_id columns are still empty and nothing in production reads them.

-- 1. Training-history FKs on crm_player_id: CASCADE -> SET NULL.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname, cl.relname AS tbl, att.attname AS col
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = 'public'
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f'
      AND con.confdeltype = 'c'
      AND (
        (con.confrelid = 'public.crm_players'::regclass AND att.attname = 'crm_player_id'
          AND cl.relname = ANY (ARRAY[
            'challenge_submissions','coach_video_pins','player_call_requests',
            'player_coaching_reports','player_conversations','player_goals',
            'player_missions','player_period_goals','player_profiles','player_tests',
            'player_video_uploads','video_engagement','video_reports']))
        OR
        (con.confrelid = 'public.crm_parents'::regclass AND att.attname = 'crm_parent_id'
          AND cl.relname = 'player_call_requests')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE SET NULL',
      r.tbl, r.conname, r.col,
      CASE WHEN r.col = 'crm_parent_id' THEN 'crm_parents' ELSE 'crm_players' END
    );
  END LOOP;
END $$;

-- 2. player_details.crm_player_id -> crm_players (0 orphans on 2026-12-16).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'player_details_crm_player_id_fkey'
  ) THEN
    ALTER TABLE public.player_details
      ADD CONSTRAINT player_details_crm_player_id_fkey
      FOREIGN KEY (crm_player_id) REFERENCES public.crm_players(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 3. Parent video recommendations on CRM ids.
ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS recommended_by_crm_parent_id INTEGER
  REFERENCES public.crm_parents(id) ON DELETE SET NULL;
