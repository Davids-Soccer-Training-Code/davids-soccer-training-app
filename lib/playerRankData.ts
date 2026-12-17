import { sql } from "@/db";
import type { MissionLite } from "@/lib/computePlayerProfile";
import { getPlayerSessionStats } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";

// Count of non-cancelled sessions that have already happened, via the CRM.
// TEMP: accepts the old string ids until Task 9 narrows it to number.
export async function getPlayerSessionCount(
  crmPlayerId: number | string
): Promise<number> {
  const id = typeof crmPlayerId === "number" ? crmPlayerId : parseCrmPlayerId(crmPlayerId);
  if (id === null) return 0;
  return (await getPlayerSessionStats(id)).count;
}

// Lightweight missions list (target_rank + status) used by the rank engine.
export async function getPlayerMissionsLite(
  crmPlayerId: number | string
): Promise<MissionLite[]> {
  const id = typeof crmPlayerId === "number" ? crmPlayerId : parseCrmPlayerId(crmPlayerId);
  if (id === null) return [];
  const rows = (await sql`
    SELECT target_rank, status
    FROM player_missions
    WHERE crm_player_id = ${id}
  `) as unknown as MissionLite[];
  return rows;
}
