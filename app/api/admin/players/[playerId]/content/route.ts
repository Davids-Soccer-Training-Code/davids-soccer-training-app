import { NextRequest } from "next/server";
import { assertAdmin } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { sql } from "@/db";

type UploadRow = {
  id: string;
  player_id: string;
  video_url: string;
  description: string | null;
  status: string;
  upload_month: string;
  coach_video_response_url: string | null;
  coach_document_response_url: string | null;
  coach_response_description: string | null;
  created_at: string;
  updated_at: string;
};

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const err = await assertAdmin(req);
  if (err) return err;

  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) return new Response("Not found", { status: 404 });
  if (!(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const uploads = (await sql`
    SELECT
      id,
      crm_player_id::text AS player_id,
      video_url,
      description,
      status,
      upload_month::text,
      coach_video_response_url,
      coach_document_response_url,
      coach_response_description,
      created_at,
      updated_at
    FROM player_video_uploads
    WHERE crm_player_id = ${crmPlayerId}
    ORDER BY created_at DESC
    LIMIT 200
  `) as unknown as UploadRow[];

  return Response.json({ uploads });
}
