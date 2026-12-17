import { NextRequest } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

type VideoRow = {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  category: string | null;
  published: boolean;
  source: string;
  recommended_by_crm_parent_id: number | null;
  created_at: string;
};

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { viewer } = auth;
  if (viewer.kind !== "parent") {
    return new Response("Only parents can recommend videos.", { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    video_url?: string;
    title?: string;
    description?: string;
  } | null;

  const videoUrl = String(body?.video_url ?? "").trim();
  if (!videoUrl) return new Response("video_url is required", { status: 400 });

  const title = body?.title?.trim() || "Parent-Recommended Video";
  const description = body?.description?.trim() || null;

  // Check if parent has reached the limit of 5 unpublished recommendations
  const unpublishedCount = (await sql`
    SELECT COUNT(*) as count
    FROM videos
    WHERE recommended_by_crm_parent_id = ${viewer.crmParentId} AND published = false
  `) as unknown as Array<{ count: string }>;

  const count = parseInt(unpublishedCount[0].count, 10);
  if (count >= 5) {
    return new Response(
      "You have reached the maximum of 5 pending video recommendations. Please wait for the coach to review your previous suggestions.",
      { status: 400 }
    );
  }

  const rows = (await sql`
    INSERT INTO videos (
      title,
      description,
      video_url,
      published,
      source,
      recommended_by_crm_parent_id
    )
    VALUES (
      ${title},
      ${description},
      ${videoUrl},
      false,
      'parent',
      ${viewer.crmParentId}
    )
    RETURNING
      id,
      title,
      description,
      video_url,
      category,
      published,
      source,
      recommended_by_crm_parent_id,
      created_at
  `) as unknown as VideoRow[];

  return Response.json(
    {
      video: rows[0],
      message: "Video submitted for coach review",
    },
    { status: 201 }
  );
}
