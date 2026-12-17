import { NextRequest } from "next/server";

import { assertAdmin } from "@/lib/adminAuth";
import { listAppPlayers } from "@/lib/playerIdentity";

export async function GET(req: NextRequest) {
  const err = await assertAdmin(req);
  if (err) return err;

  const players = await listAppPlayers(req.nextUrl.searchParams.get("q"));
  return Response.json({
    players: players.map((p) => ({
      id: String(p.id),
      name: p.name,
      team_level: p.team,
      primary_position: p.position,
      secondary_position: p.secondaryPosition,
      profile_photo_url: p.photoUrl,
      parentName: p.parent.name,
    })),
  });
}
