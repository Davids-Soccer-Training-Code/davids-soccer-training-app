import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";

import { assertPlayerAccess } from "@/lib/playerAccess";
import { getFilmQuota } from "@/lib/program/data";

// Token endpoint for direct browser -> Vercel Blob multipart uploads. Access and
// quota are checked inside onBeforeGenerateToken: Vercel's upload-completed
// callback arrives without cookies and is verified by handleUpload itself.
export async function POST(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await ctx.params;
  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const access = await assertPlayerAccess(req, playerId);
        if (!access.ok) throw new Error("Not allowed");
        const q = await getFilmQuota(access.player);
        if (q.allowance === 0 || q.used >= q.allowance) throw new Error("No film reviews left on this package");
        if (!pathname.startsWith(`film/${access.crmPlayerId}/`)) throw new Error("Bad path");
        return { allowedContentTypes: ["video/*"], maximumSizeInBytes: 20 * 1024 ** 3, addRandomSuffix: true };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload refused" }, { status: 400 });
  }
}
