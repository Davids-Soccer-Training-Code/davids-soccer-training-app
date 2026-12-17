import { NextRequest, NextResponse } from "next/server";

import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";
import { getFilmQuota, loadProgram } from "@/lib/program/data";

const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

function optInt(v: unknown, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await ctx.params;
  const access = await assertPlayerAccess(req, playerId);
  if (!access.ok) return access.res;
  const snapshot = await loadProgram(access.player);
  return NextResponse.json({ film: snapshot.film });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await ctx.params;
  const access = await assertPlayerAccess(req, playerId);
  if (!access.ok) return access.res;

  let body: Record<string, unknown>;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
    body = raw as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 1 || title.length > 120) {
    return NextResponse.json({ error: "Title must be 1 to 120 characters." }, { status: 400 });
  }
  const notesRaw = typeof body.notes === "string" ? body.notes.trim() : "";
  const notes = notesRaw ? notesRaw.slice(0, 2000) : null;

  const source = body.source;
  if (source !== "upload" && source !== "link") {
    return NextResponse.json({ error: "Invalid source." }, { status: 400 });
  }
  let url: URL;
  try {
    url = new URL(typeof body.videoUrl === "string" ? body.videoUrl : "");
  } catch {
    return NextResponse.json({ error: "Enter a valid video URL." }, { status: 400 });
  }
  if (url.protocol !== "https:") {
    return NextResponse.json({ error: "The video URL must start with https://" }, { status: 400 });
  }
  if (source === "upload") {
    if (!url.hostname.endsWith(BLOB_HOST_SUFFIX) || !url.pathname.startsWith(`/film/${access.crmPlayerId}/`)) {
      return NextResponse.json({ error: "Invalid uploaded video." }, { status: 400 });
    }
  }

  if (source === "upload") {
    url.search = "";
    url.hash = "";
  }

  const quota = await getFilmQuota(access.player);
  const quotaMsg = { error: "No film reviews left on this package" };
  if (quota.allowance === 0 || quota.used >= quota.allowance || quota.packageId === null) {
    return NextResponse.json(quotaMsg, { status: 403 });
  }

  const isUpload = source === "upload";
  const fileName = isUpload && typeof body.fileName === "string" ? body.fileName.trim().slice(0, 255) || null : null;
  const sizeBytes = isUpload ? optInt(body.sizeBytes, Number.MAX_SAFE_INTEGER) : null;
  const durationSeconds = isUpload ? optInt(body.durationSeconds, 2_147_483_647) : null;

  // One guarded statement narrows the quota race, but under READ COMMITTED two
  // truly concurrent inserts can still both pass the count check.
  const rows = (await sql`
    INSERT INTO player_film_submissions
      (crm_player_id, crm_package_id, title, notes, source, video_url, file_name, size_bytes, duration_seconds)
    SELECT ${access.crmPlayerId}, ${quota.packageId}, ${title}, ${notes}, ${source}, ${url.toString()},
       ${fileName}, ${sizeBytes}, ${durationSeconds}
    WHERE (SELECT count(*) FROM player_film_submissions
           WHERE crm_player_id = ${access.crmPlayerId} AND crm_package_id = ${quota.packageId}) < ${quota.allowance}
    RETURNING id
  `) as unknown as Array<{ id: string }>;
  if (rows.length === 0) return NextResponse.json(quotaMsg, { status: 403 });
  return NextResponse.json({ id: rows[0].id }, { status: 201 });
}
