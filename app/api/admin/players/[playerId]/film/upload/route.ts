import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";

import { assertAdmin } from "@/lib/adminAuth";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";

const SAFE_MESSAGES = new Set(["Not allowed", "Bad path"]);

// Token endpoint for the coach's direct browser -> Vercel Blob film-response
// uploads. Admin access is checked inside onBeforeGenerateToken: Vercel's
// upload-completed callback arrives without cookies and is verified by
// handleUpload itself. No quota: responses are not limited.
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
        const denied = await assertAdmin(req);
        if (denied) throw new Error("Not allowed");
        const crmPlayerId = parseCrmPlayerId(playerId);
        if (crmPlayerId === null || !(await loadPlayer(crmPlayerId))) throw new Error("Not allowed");
        if (!pathname.startsWith(`film-responses/${crmPlayerId}/`)) throw new Error("Bad path");
        return {
          allowedContentTypes: ["video/*"], maximumSizeInBytes: 20 * 1024 ** 3, addRandomSuffix: true,
          // Multi-GB uploads can outlast the 1 hour default token life.
          validUntil: Date.now() + 12 * 60 * 60 * 1000,
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (!SAFE_MESSAGES.has(msg)) console.error("film response upload token error", e);
    return NextResponse.json({ error: SAFE_MESSAGES.has(msg) ? msg : "Upload could not start. Please try again." }, { status: 400 });
  }
}
