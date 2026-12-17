import "server-only";

import type { NextRequest } from "next/server";

import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";
import { canViewPlayer, parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { getViewerFromRequest, type Viewer } from "@/lib/viewer";

export type PlayerAccess =
  | { ok: true; viewer: Viewer; crmPlayerId: number; player: PlayerIdentity }
  | { ok: false; res: Response };

const notFound = (): PlayerAccess => ({ ok: false, res: new Response("Not found", { status: 404 }) });

// Route handlers under /api/players/[playerId]: staff may open any CRM kid; a
// parent only their own kids, and only while their app access is on. Anything
// else, old UUID ids included, is a 404 so ids cannot be probed.
export async function assertPlayerAccess(req: NextRequest, playerIdParam: string): Promise<PlayerAccess> {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return { ok: false, res: new Response("Unauthorized", { status: 401 }) };

  const crmPlayerId = parseCrmPlayerId(playerIdParam);
  if (crmPlayerId === null) return notFound();

  const player = await loadPlayer(crmPlayerId);
  if (!player) return notFound();

  const allowed = canViewPlayer(
    viewer.kind === "staff" ? { kind: "staff" } : { kind: "parent", crmParentId: viewer.crmParentId },
    { parentId: player.parentId, parentAppEnabled: player.parent.appEnabled },
  );
  if (!allowed) return notFound();

  return { ok: true, viewer, crmPlayerId, player };
}
