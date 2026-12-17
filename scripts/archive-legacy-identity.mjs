#!/usr/bin/env node
// Copies the old app identity tables (and everything keyed on them) into the
// `legacy` schema before the CRM-owned login cutover. Safe to re-run: a table
// already copied is only re-verified, never overwritten.
//
// Usage: node scripts/archive-legacy-identity.mjs
//   --refresh   drop and re-copy every legacy table in ONE transaction, verify
//               row counts against public, commit only if all match (production
//               write; run at cutover).
//   --dry-run   with --refresh: print the statements and current public counts,
//               write nothing (read-only count queries only).
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import dotenv from "dotenv";
import ws from "ws";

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

const args = new Set(process.argv.slice(2));
const REFRESH = args.has("--refresh");
const DRY_RUN = args.has("--dry-run");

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

// Identifiers come only from LEGACY_TABLES, never from input.
function refreshStatements(table) {
  return [
    `DROP TABLE IF EXISTS legacy."${table}"`,
    `CREATE TABLE legacy."${table}" AS SELECT * FROM public."${table}"`,
  ];
}

async function dryRun() {
  console.log("DRY RUN: nothing is written. Statements --refresh would run in one transaction:\n");
  console.log("BEGIN ISOLATION LEVEL REPEATABLE READ;");
  console.log("CREATE SCHEMA IF NOT EXISTS legacy;");
  for (const table of LEGACY_TABLES) {
    for (const stmt of refreshStatements(table)) console.log(`${stmt};`);
  }
  console.log("-- then compare count(*) of public vs legacy per table; COMMIT only if all match, else ROLLBACK (exit 1)\n");
  console.log("Current public row counts (read-only):");
  for (const table of LEGACY_TABLES) {
    console.log(`  ${table.padEnd(32)} public=${await count("public", table)}`);
  }
  console.log(`\n${LEGACY_TABLES.length} tables listed. No changes made.`);
}

async function refresh() {
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await client.query("CREATE SCHEMA IF NOT EXISTS legacy");
    for (const table of LEGACY_TABLES) {
      for (const stmt of refreshStatements(table)) await client.query(stmt);
    }
    let failed = false;
    for (const table of LEGACY_TABLES) {
      const [a, b] = await Promise.all([
        client.query(`SELECT count(*)::int AS n FROM public."${table}"`),
        client.query(`SELECT count(*)::int AS n FROM legacy."${table}"`),
      ]);
      const src = a.rows[0].n;
      const dst = b.rows[0].n;
      const ok = src === dst;
      if (!ok) failed = true;
      console.log(`${ok ? "ok  " : "DIFF"} ${table.padEnd(32)} public=${src} legacy=${dst}`);
    }
    if (failed) {
      console.error("\nRow counts differ after re-copy. Rolling back; legacy is unchanged.");
      return false;
    }
    await client.query("COMMIT");
    committed = true;
    console.log("\nAll tables re-copied and committed.");
    return true;
  } catch (err) {
    console.error(`\nRefresh failed: ${err.message}. Rolling back.`);
    return false;
  } finally {
    if (!committed) {
      try {
        await client.query("ROLLBACK");
      } catch {}
    }
    client.release();
    await pool.end();
  }
}

if (DRY_RUN) {
  await dryRun();
  process.exit(0);
}
if (REFRESH) {
  process.exit((await refresh()) ? 0 : 1);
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
