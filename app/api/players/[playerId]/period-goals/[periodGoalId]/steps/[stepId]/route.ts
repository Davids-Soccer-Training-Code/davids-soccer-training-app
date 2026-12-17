import { NextRequest } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

async function assertOwnsStep(
  req: NextRequest,
  playerId: string,
  periodGoalId: string,
  stepId: string,
) {
  const access = await assertPlayerAccess(req, playerId);
  if (!access.ok) return access;
  const { crmPlayerId } = access;

  const rows = (await sql`
    SELECT s.id
    FROM player_goal_steps s
    JOIN player_period_goals g ON g.id = s.period_goal_id
    WHERE s.id = ${stepId}
      AND s.period_goal_id = ${periodGoalId}
      AND g.crm_player_id = ${crmPlayerId}
    LIMIT 1
  `) as unknown as Array<{ id: string }>;

  if (rows.length === 0)
    return { ok: false as const, res: new Response("Not found", { status: 404 }) };
  return { ok: true as const };
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string; periodGoalId: string; stepId: string }> },
) {
  const { playerId, periodGoalId, stepId } = await ctx.params;
  const auth = await assertOwnsStep(req, playerId, periodGoalId, stepId);
  if (!auth.ok) return auth.res;

  const body = (await req.json().catch(() => null)) as { completed?: boolean } | null;
  if (typeof body?.completed !== "boolean")
    return new Response("completed (boolean) is required", { status: 400 });

  const { completed } = body;

  const rows = (await sql`
    UPDATE player_goal_steps
    SET
      completed    = ${completed},
      completed_at = ${completed ? sql`now()` : sql`NULL`}
    WHERE id = ${stepId} AND period_goal_id = ${periodGoalId}
    RETURNING
      id,
      period_goal_id,
      title,
      description,
      target_date::text AS target_date,
      completed,
      completed_at,
      sort_order
  `) as unknown as Array<{
    id: string;
    period_goal_id: string;
    title: string;
    description: string | null;
    target_date: string | null;
    completed: boolean;
    completed_at: string | null;
    sort_order: number;
  }>;

  return Response.json({ step: rows[0] });
}
