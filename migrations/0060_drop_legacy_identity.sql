-- 0060: remove the old app identity now that the CRM owns logins (plan 3
-- cleanup). Everything dropped here was copied to the `legacy` schema by
-- scripts/archive-legacy-identity.mjs --refresh right before this ran;
-- coach_reminders is not in that archive, so its done_by is saved below.
-- Runs in one transaction (scripts/migrate.mjs): any unexpected dependent
-- fails the whole migration instead of being silently cascaded away.

-- 1. Save the one old column the archive does not cover.
CREATE TABLE IF NOT EXISTS legacy.coach_reminders_done_by AS
  SELECT id, done_by FROM public.coach_reminders WHERE done_by IS NOT NULL;

-- 2. Old id columns on tables that stay (their FKs and indexes go with them).
--    The app reads and writes only crm_player_id / *_staff_id columns.
ALTER TABLE public.player_tests             DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_profiles          DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_goals             DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_period_goals      DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_coaching_reports  DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_missions          DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_conversations     DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.player_video_uploads     DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.challenge_submissions    DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.video_engagement         DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.video_reports            DROP COLUMN IF EXISTS player_id,
                                            DROP COLUMN IF EXISTS resolved_by;
ALTER TABLE public.coach_video_pins         DROP COLUMN IF EXISTS player_id,
                                            DROP COLUMN IF EXISTS pinned_by;
ALTER TABLE public.player_call_requests     DROP COLUMN IF EXISTS player_id,
                                            DROP COLUMN IF EXISTS parent_id;
ALTER TABLE public.signed_documents         DROP COLUMN IF EXISTS player_id,
                                            DROP COLUMN IF EXISTS parent_id;
ALTER TABLE public.parent_password_reset_codes DROP COLUMN IF EXISTS parent_id;
ALTER TABLE public.videos                   DROP COLUMN IF EXISTS recommended_by_parent_id;
ALTER TABLE public.coach_reminders          DROP COLUMN IF EXISTS done_by;
ALTER TABLE public.player_details           DROP COLUMN IF EXISTS long_term_development_notes;

-- 3. Old tables nothing reads any more. One statement, no CASCADE: links
--    among these tables are fine, a link from anything else aborts.
DROP TABLE IF EXISTS
  public.points_activity_events,
  public.points_awards,
  public.points_balances,
  public.points_purchase_notifications,
  public.points_purchases,
  public.points_rule_config,
  public.points_shirt_levels,
  public.points_shop_items,
  public.points_tier_levels,
  public.player_feedback,
  public.player_sessions,
  public.player_group_scores,
  public.players,
  public.parents;

-- 4. The archive keeps no passwords.
ALTER TABLE legacy.parents DROP COLUMN IF EXISTS password_hash;
