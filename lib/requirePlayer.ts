import "server-only";

import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { loadPlayer, type PlayerIdentity } from "@/lib/playerIdentity";
import { canViewPlayer, parseCrmPlayerId } from "@/lib/playerIdentityRules";

export type PageViewer = { kind: "parent"; crmParentId: number } | { kind: "staff"; staffId: number };

// Server pages: who is looking. The session callback re-checks the database
// every LIVE_CHECK_MS and drops `user` when access is gone, so a revoked login
// lands on /login here within a minute.
export async function requireViewerPage(): Promise<PageViewer> {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (user?.kind === "staff" && typeof user.staffId === "number") {
    return { kind: "staff", staffId: user.staffId };
  }
  if (user?.kind === "parent" && typeof user.crmParentId === "number") {
    return { kind: "parent", crmParentId: user.crmParentId };
  }
  redirect("/login");
}

export async function requirePlayerPage(
  playerIdParam: string,
): Promise<{ viewer: PageViewer; player: PlayerIdentity }> {
  const viewer = await requireViewerPage();
  const crmPlayerId = parseCrmPlayerId(playerIdParam);
  if (crmPlayerId === null) notFound();
  const player = await loadPlayer(crmPlayerId);
  if (!player) notFound();
  const allowed = canViewPlayer(
    viewer.kind === "staff" ? { kind: "staff" } : { kind: "parent", crmParentId: viewer.crmParentId },
    { parentId: player.parentId, parentAppEnabled: player.parent.appEnabled },
  );
  if (!allowed) notFound();
  return { viewer, player };
}
