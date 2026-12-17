import { NextRequest } from "next/server";
import { assertPlayerAccess } from "@/lib/playerAccess";
import { getPlayerRank } from "@/lib/getPlayerRank";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  const rank = await getPlayerRank(crmPlayerId);
  return Response.json({ rank });
}
