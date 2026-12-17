import { NextRequest } from "next/server";
import { sql } from "@/db";
import { assertAdmin, getAdminStaffId } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

// GET all video reports
export async function GET(req: NextRequest) {
  const err = await assertAdmin(req);
  if (err) return err;

  try {
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status") || "pending";

    // Support comma-separated status values
    const statuses = statusParam.split(",").map(s => s.trim());

    const reports = await sql`
      SELECT
        vr.id,
        vr.reason,
        vr.description,
        vr.status,
        vr.created_at,
        vr.resolved_at,
        v.id as video_id,
        v.title as video_title,
        v.video_url,
        v.category,
        vr.crm_player_id::text as player_id,
        coalesce(btrim(p.name), 'Former player') as player_name
      FROM video_reports vr
      INNER JOIN videos v ON vr.video_id = v.id
      LEFT JOIN crm_players p ON p.id = vr.crm_player_id
      WHERE vr.status = ANY(${statuses})
      ORDER BY vr.created_at DESC
    `;

    return Response.json({ reports });
  } catch (error) {
    console.error("Error fetching reports:", error);
    return Response.json(
      { error: "Failed to fetch reports" },
      { status: 500 }
    );
  }
}

// PATCH to update report status
export async function PATCH(req: NextRequest) {
  const err = await assertAdmin(req);
  if (err) return err;

  try {
    const staffId = await getAdminStaffId(req);
    if (!staffId) return new Response("Unauthorized", { status: 401 });

    const body = await req.json();
    const { reportId, status, action } = body;

    if (!reportId || !status) {
      return Response.json(
        { error: "reportId and status are required" },
        { status: 400 }
      );
    }

    const validStatuses = ["pending", "reviewed", "resolved", "dismissed"];
    if (!validStatuses.includes(status)) {
      return Response.json({ error: "Invalid status" }, { status: 400 });
    }

    const now = new Date().toISOString();

    await sql`
      UPDATE video_reports
      SET
        status = ${status},
        resolved_at = ${status === "resolved" || status === "dismissed" ? now : null},
        resolved_by_staff_id = ${staffId}
      WHERE id = ${reportId}
    `;

    // If action is "remove_video", unpublish the video
    if (action === "remove_video") {
      const report = await sql`
        SELECT video_id FROM video_reports WHERE id = ${reportId} LIMIT 1
      `;
      if (report.length > 0) {
        await sql`
          UPDATE videos
          SET published = false
          WHERE id = ${report[0].video_id}
        `;
      }
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error("Error updating report:", error);
    return Response.json(
      { error: "Failed to update report" },
      { status: 500 }
    );
  }
}
