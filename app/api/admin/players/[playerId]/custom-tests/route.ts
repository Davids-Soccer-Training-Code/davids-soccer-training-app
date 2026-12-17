import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseTestInput } from "@/lib/program/validate";
import { sql } from "@/db";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const parsed = parseTestInput(await req.json().catch(() => null));
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const t = parsed.value;

  // Count and insert in one statement narrows the race on the cap, but under
  // READ COMMITTED two concurrent requests can still both slip past it.
  const rows = (await sql`
    INSERT INTO player_custom_tests
      (crm_player_id, title, description, measure, unit, attempts, scoring, direction, target, sort_order)
    SELECT ${crmPlayerId}, ${t.title}, ${t.description}, ${t.measure}, ${t.unit}, ${t.attempts},
           ${t.scoring}, ${t.direction}, ${t.target}::numeric,
           (SELECT count(*)::int FROM player_custom_tests WHERE crm_player_id = ${crmPlayerId} AND archived_at IS NULL)
    WHERE (SELECT count(*) FROM player_custom_tests WHERE crm_player_id = ${crmPlayerId} AND archived_at IS NULL) < 3
    RETURNING id
  `) as unknown as Array<{ id: string }>;

  if (!rows.length) return new Response("This player already has 3 tests. Retire one first.", { status: 409 });
  return Response.json({ id: rows[0].id }, { status: 201 });
}
