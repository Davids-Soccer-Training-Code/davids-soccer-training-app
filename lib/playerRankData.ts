import { sql } from "@/db";
import type { MissionLite } from "@/lib/computePlayerProfile";
import { getPlayerSessionStats } from "@/lib/playerIdentity";

// Count of non-cancelled sessions that have already happened, via the CRM.
export async function getPlayerSessionCount(crmPlayerId: number): Promise<number> {
  return (await getPlayerSessionStats(crmPlayerId)).count;
}

// Lightweight missions list (target_rank + status) used by the rank engine.
export async function getPlayerMissionsLite(crmPlayerId: number): Promise<MissionLite[]> {
  const rows = (await sql`
    SELECT target_rank, status
    FROM player_missions
    WHERE crm_player_id = ${crmPlayerId}
  `) as unknown as MissionLite[];
  return rows;
}
