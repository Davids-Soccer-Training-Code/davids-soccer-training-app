import { NextRequest } from "next/server";
import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; requestId: string }> }
) {
  const { playerId, requestId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  const rows = (await sql`
    DELETE FROM player_call_requests
    WHERE id = ${requestId}
      AND crm_player_id = ${crmPlayerId}
      AND status = 'pending'
    RETURNING id
  `) as unknown as Array<{ id: string }>;

  if (rows.length === 0) {
    return new Response("Not found or not cancellable", { status: 404 });
  }

  return Response.json({ ok: true });
}
