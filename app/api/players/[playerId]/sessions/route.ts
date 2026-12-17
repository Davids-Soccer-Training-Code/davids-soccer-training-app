import { NextRequest } from "next/server";

import { listPlayerSessions } from "@/lib/playerIdentity";
import { assertPlayerAccess } from "@/lib/playerAccess";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  return Response.json({ sessions: await listPlayerSessions(crmPlayerId) });
}
