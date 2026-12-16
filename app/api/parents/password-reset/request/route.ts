import bcrypt from "bcryptjs";
import crypto from "crypto";
import { NextRequest } from "next/server";

import { sql } from "@/db";
import { sendPasswordResetCodeEmail } from "@/lib/email";
import { normalizeEmail } from "@/lib/loginRules";

const RESET_CODE_TTL_MINUTES = 15;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function isValidEmail(input: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

function generateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

// Parents only; staff reset through the CRM's App access card.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = normalizeEmail(body?.email);

  if (!email || !isValidEmail(email)) {
    return json({ error: "Please enter a valid email." }, 400);
  }

  const parents = (await sql`
    SELECT p.id, p.email
    FROM crm_parents p
    JOIN app_logins l ON l.crm_parent_id = p.id
    WHERE p.app_enabled = true AND lower(trim(p.email)) = ${email}
    LIMIT 2
  `) as unknown as Array<{ id: number; email: string }>;

  if (parents.length === 0) {
    return json(
      { error: "No app account was found with that email. Ask Coach David to set one up." },
      404
    );
  }
  if (parents.length > 1) {
    return json(
      { error: "More than one account uses this email or phone. Contact Coach David." },
      409
    );
  }
  const parent = parents[0];

  const recent = (await sql`
    SELECT count(*)::int AS n
    FROM parent_password_reset_codes
    WHERE crm_parent_id = ${parent.id}
      AND created_at > now() - interval '1 hour'
  `) as unknown as Array<{ n: number }>;
  if ((recent[0]?.n ?? 0) >= 3) {
    return json({ error: "Too many reset requests. Try again in an hour." }, 429);
  }

  await sql`
    UPDATE parent_password_reset_codes
    SET used_at = CURRENT_TIMESTAMP
    WHERE crm_parent_id = ${parent.id}
      AND used_at IS NULL
  `;

  const code = generateCode();
  const codeHash = await bcrypt.hash(code, 10);

  await sql`
    INSERT INTO parent_password_reset_codes (crm_parent_id, email, code_hash, expires_at)
    VALUES (
      ${parent.id},
      ${email},
      ${codeHash},
      CURRENT_TIMESTAMP + (${RESET_CODE_TTL_MINUTES} || ' minutes')::interval
    )
  `;

  const sent = await sendPasswordResetCodeEmail({
    to: parent.email.trim(),
    code,
    expiresInMinutes: RESET_CODE_TTL_MINUTES,
  });

  if (!sent.success) {
    return json({ error: "Could not send reset code. Try again later." }, 500);
  }

  return json({ ok: true });
}
