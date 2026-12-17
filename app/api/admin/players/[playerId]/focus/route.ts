import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { sql } from "@/db";

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const body = (await req.json().catch(() => null)) as { focus?: unknown } | null;
  const focus = typeof body?.focus === "string" ? body.focus.trim() : "";
  if (focus.length > 300) return new Response("Focus must be 300 characters or fewer", { status: 400 });

  if (!focus) {
    await sql`DELETE FROM player_program_focus WHERE crm_player_id = ${crmPlayerId}`;
    return Response.json({ focus: null });
  }
  await sql`
    INSERT INTO player_program_focus (crm_player_id, focus)
    VALUES (${crmPlayerId}, ${focus})
    ON CONFLICT (crm_player_id) DO UPDATE SET focus = excluded.focus, updated_at = now()
  `;
  return Response.json({ focus });
}
