import "server-only";

import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { sql } from "@/db";
import { getViewerFromRequest } from "@/lib/viewer";

function hasValidSecurityCode(req: NextRequest) {
  const expected = process.env.SECURITY_CODE;
  if (!expected) return false;
  const provided = req.headers.get("x-security-code") ?? "";
  return provided === expected;
}

// Admin = a staff login that is still live in app_logins, or the
// SECURITY_CODE header (scripts).
export async function assertAdmin(req: NextRequest) {
  if (hasValidSecurityCode(req)) return null;

  const viewer = await getViewerFromRequest(req);
  if (viewer?.kind === "staff") return null;

  const token = await getToken({ req, secret: process.env.AUTH_SECRET });
  if (token?.kind) return new Response("Forbidden", { status: 403 });
  return new Response("Unauthorized", { status: 401 });
}

// The staff member acting, for the *_by_staff_id columns. With only the
// security code (scripts), it is the owner's staff row.
export async function getAdminStaffId(req: NextRequest): Promise<number | null> {
  const viewer = await getViewerFromRequest(req);
  if (viewer?.kind === "staff") return viewer.staffId;

  if (!hasValidSecurityCode(req)) return null;

  const rows = (await sql`
    SELECT id FROM crm_staff WHERE is_owner = true ORDER BY id ASC LIMIT 1
  `) as unknown as Array<{ id: number }>;
  return rows[0]?.id ?? null;
}

export function isSecurityCodeConfigured() {
  return Boolean(process.env.SECURITY_CODE);
}

export function assertSecurityCode(req: NextRequest) {
  if (!isSecurityCodeConfigured()) {
    return new Response("SECURITY_CODE is not configured.", { status: 500 });
  }
  if (!hasValidSecurityCode(req)) {
    return new Response("Forbidden", { status: 403 });
  }

  return null;
}
