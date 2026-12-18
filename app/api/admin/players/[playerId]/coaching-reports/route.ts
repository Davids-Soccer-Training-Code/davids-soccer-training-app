import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { sql } from "@/db";
import { closeRemindersForPlayer } from "@/lib/coachReminders";
import { CONTENT_SMS_WINDOW, textParentNewContent } from "@/lib/parentContentSms";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> },
) {
  const err = await assertAdmin(req);
  if (err) return err;
  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const rows = (await sql`
    SELECT id, crm_player_id::text AS player_id, type, title, report_date::text AS report_date, content, created_at, updated_at
    FROM player_coaching_reports
    WHERE crm_player_id = ${crmPlayerId}
    ORDER BY report_date DESC, created_at DESC
  `) as unknown as unknown[];

  return Response.json({ reports: rows });
}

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

  const body = (await req.json().catch(() => null)) as {
    type?: string;
    title?: string;
    report_date?: string;
    content?: Record<string, unknown>;
  } | null;

  const type = String(body?.type ?? "").trim();
  if (!["baseline", "progress", "final", "blurb"].includes(type))
    return new Response("type must be baseline, progress, final, or blurb", { status: 400 });

  const title = String(body?.title ?? "").trim();
  if (!title) return new Response("title is required", { status: 400 });

  const reportDate = body?.report_date && /^\d{4}-\d{2}-\d{2}$/.test(body.report_date)
    ? body.report_date
    : new Date().toISOString().slice(0, 10);

  const content = body?.content && typeof body.content === "object" ? body.content : {};

  const rows = (await sql`
    INSERT INTO player_coaching_reports (crm_player_id, type, title, report_date, content)
    VALUES (${crmPlayerId}, ${type}, ${title}, ${reportDate}::date, ${JSON.stringify(content)}::jsonb)
    RETURNING id, crm_player_id::text AS player_id, type, title, report_date::text AS report_date, content, created_at, updated_at
  `) as unknown as unknown[];

  const report = (rows as Record<string, unknown>[])[0];

  // Any reminder this report answers closes now rather than on the next hourly
  // sweep, so a coach who walks back to their list sees it gone.
  await closeRemindersForPlayer(crmPlayerId);

  // Tell the parent there's something new to read. Session notes and reviews
  // count separately, and only the first of a kind within the window texts, so
  // back-filling a stack of notes sends one message, not one per note.
  const isNote = type === "blurb";
  const earlier = (await sql`
    SELECT 1 FROM player_coaching_reports
    WHERE crm_player_id = ${crmPlayerId}
      AND id <> ${report.id as string}
      AND (type = 'blurb') = ${isNote}
      AND created_at < ${report.created_at as string}::timestamptz
      AND created_at >= ${report.created_at as string}::timestamptz - (${CONTENT_SMS_WINDOW})::interval
    LIMIT 1
  `) as unknown as unknown[];
  if (earlier.length === 0) {
    await textParentNewContent(
      crmPlayerId,
      isNote ? { kind: "session_note" } : { kind: "review", reviewType: type as "baseline" | "progress" | "final" },
    );
  }

  return Response.json({ report }, { status: 201 });
}
