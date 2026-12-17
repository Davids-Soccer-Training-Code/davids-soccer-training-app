import { NextRequest } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

type PlayerProfileRow = {
  id: string;
  player_id: string;
  name: string;
  computed_at: string;
  data: unknown;
};

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  const rows = (await sql`
    SELECT
      id,
      crm_player_id::text AS player_id,
      name,
      computed_at,
      data
    FROM player_profiles
    WHERE crm_player_id = ${crmPlayerId}
    ORDER BY computed_at ASC, created_at ASC
    LIMIT 50
  `) as unknown as PlayerProfileRow[];

  return Response.json({ profiles: rows });
}
