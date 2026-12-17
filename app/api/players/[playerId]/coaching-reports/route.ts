import { NextRequest } from "next/server";
import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  const rows = (await sql`
    SELECT id, crm_player_id::text AS player_id, type, title, report_date::text AS report_date, content, created_at, updated_at
    FROM player_coaching_reports
    WHERE crm_player_id = ${crmPlayerId}
    ORDER BY report_date DESC, created_at DESC
  `) as unknown as unknown[];

  return Response.json({ reports: rows });
}
