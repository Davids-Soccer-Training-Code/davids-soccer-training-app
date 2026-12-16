import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { MIN_PASSWORD_LENGTH, normalizeEmail } from "@/lib/loginRules";

type ResetCodeRow = {
  id: string;
  crm_parent_id: number;
  code_hash: string;
  attempt_count: number;
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function isValidEmail(input: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { email?: string; code?: string; password?: string }
    | null;

  const email = normalizeEmail(body?.email);
  const code = String(body?.code ?? "").replace(/\D/g, "");
  const password = String(body?.password ?? "");

  if (!email || !isValidEmail(email)) {
    return json({ error: "Please enter a valid email." }, 400);
  }
  if (!/^\d{6}$/.test(code)) {
    return json({ error: "Enter the 6-digit reset code." }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, 400);
  }

  // Codes from the old parents-table reset have no crm_parent_id and are ignored.
  const resetRows = (await sql`
    SELECT id, crm_parent_id, code_hash, attempt_count
    FROM parent_password_reset_codes
    WHERE lower(email) = ${email}
      AND crm_parent_id IS NOT NULL
      AND used_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
    ORDER BY created_at DESC
    LIMIT 1
  `) as unknown as ResetCodeRow[];

  const reset = resetRows[0];
  if (!reset) {
    return json({ error: "Reset code was not found or has expired." }, 400);
  }

  // Claim the attempt before comparing, so parallel guesses can't exceed 5.
  const claimed = (await sql`
    UPDATE parent_password_reset_codes
    SET attempt_count = attempt_count + 1
    WHERE id = ${reset.id} AND attempt_count < 5
    RETURNING attempt_count
  `) as unknown as Array<{ attempt_count: number }>;

  if (claimed.length === 0) {
    await sql`
      UPDATE parent_password_reset_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ${reset.id}
    `;
    return json({ error: "Too many incorrect attempts. Request a new code." }, 429);
  }

  if (!(await bcrypt.compare(code, reset.code_hash))) {
    return json({ error: "Incorrect reset code." }, 400);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const updated = (await sql`
    UPDATE app_logins l
    SET password_hash = ${passwordHash},
        temp_password_expires_at = NULL,
        updated_at = now()
    FROM crm_parents p
    WHERE l.crm_parent_id = p.id
      AND p.id = ${reset.crm_parent_id}
      AND lower(trim(p.email)) = ${email}
      AND p.app_enabled = true
    RETURNING l.id
  `) as unknown as Array<{ id: number }>;

  if (updated.length === 0) {
    return json({ error: "This account no longer has app access. Contact Coach David." }, 400);
  }

  await sql`
    UPDATE parent_password_reset_codes
    SET used_at = CURRENT_TIMESTAMP
    WHERE crm_parent_id = ${reset.crm_parent_id}
      AND used_at IS NULL
  `;

  return json({ ok: true });
}
