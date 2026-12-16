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
