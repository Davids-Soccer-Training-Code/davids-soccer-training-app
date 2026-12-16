import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { newPasswordProblem } from "@/lib/loginRules";
import { loadLiveLogin } from "@/lib/loginStore";
import { getViewerFromRequest } from "@/lib/viewer";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function GET(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Unauthorized" }, 401);

  const rows = (viewer.kind === "parent"
    ? await sql`SELECT email, phone FROM crm_parents WHERE id = ${viewer.crmParentId}`
    : await sql`SELECT email, phone FROM crm_staff WHERE id = ${viewer.staffId}`) as unknown as Array<{
    email: string | null;
    phone: string | null;
  }>;
  const row = rows[0];
  if (!row) return json({ error: "Account not found" }, 404);

  return json({ email: row.email, phone: row.phone });
}

// Email and phone live in Coach David's CRM; the app no longer edits them.
export async function PATCH() {
  return json(
    { error: "Your email and phone come from Coach David's records. Text Coach David to change them." },
    403
  );
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Unauthorized" }, 401);

  const body = (await req.json().catch(() => null)) as
    | { oldPassword?: string; newPassword?: string }
    | null;
  if (!body) return json({ error: "Invalid JSON body" }, 400);

  const oldPassword = String(body.oldPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  if (!oldPassword) return json({ error: "Old password is required." }, 400);

  const problem = newPasswordProblem(newPassword, newPassword);
  if (problem) return json({ error: problem }, 400);

  const live = await loadLiveLogin(viewer.loginId);
  if (!live) return json({ error: "Unauthorized" }, 401);

  if (!(await bcrypt.compare(oldPassword, live.passwordHash))) {
    return json({ error: "Old password is incorrect." }, 401);
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  await sql`
    UPDATE app_logins
    SET password_hash = ${nextHash}, temp_password_expires_at = NULL, updated_at = now()
    WHERE id = ${viewer.loginId}
  `;

  return json({ ok: true });
}
