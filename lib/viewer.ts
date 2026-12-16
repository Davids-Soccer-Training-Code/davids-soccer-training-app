import "server-only";

import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

import { isSessionStale } from "@/lib/loginRules";
import { loadLiveLogin } from "@/lib/loginStore";

export type Viewer =
  | { kind: "parent"; crmParentId: number; loginId: number; mustFinishSetup: boolean }
  | { kind: "staff"; staffId: number; loginId: number; mustFinishSetup: boolean };

// For route handlers: who is calling, checked against the database on every
// call, so turning access off in the CRM stops API access at once.
export async function getViewerFromRequest(req: NextRequest): Promise<Viewer | null> {
  const token = await getToken({ req, secret: process.env.AUTH_SECRET });
  if (!token?.kind || !token.ownerId || !token.loginId || token.revoked) return null;

  const live = await loadLiveLogin(token.loginId);
  if (!live || live.kind !== token.kind || live.ownerId !== token.ownerId) return null;
  if (isSessionStale(live.invitedAt, token.authTime)) return null;

  return live.kind === "staff"
    ? { kind: "staff", staffId: live.ownerId, loginId: live.loginId, mustFinishSetup: live.mustFinishSetup }
    : { kind: "parent", crmParentId: live.ownerId, loginId: live.loginId, mustFinishSetup: live.mustFinishSetup };
}
