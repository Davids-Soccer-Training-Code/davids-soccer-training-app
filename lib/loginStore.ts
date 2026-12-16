import "server-only";

import { sql } from "@/db";
import type { LoginCandidate, LoginIdentifier, LoginKind } from "@/lib/loginRules";

type LoginRow = {
  kind: LoginKind;
  login_id: number;
  owner_id: number;
  password_hash: string;
  must_finish_setup: boolean;
  temp_password_expires_at: string | Date | null;
  invited_at: string | Date;
};

function toCandidate(r: LoginRow): LoginCandidate {
  return {
    kind: r.kind,
    loginId: Number(r.login_id),
    ownerId: Number(r.owner_id),
    passwordHash: r.password_hash,
    mustFinishSetup: r.must_finish_setup === true,
    tempPasswordExpiresAt: r.temp_password_expires_at ? new Date(r.temp_password_expires_at) : null,
    invitedAt: new Date(r.invited_at),
  };
}

// Every login the identifier could mean: staff with a login, plus parents
// with app access and a login. More than one is ambiguous (decideLogin).
export async function findLoginCandidates(id: LoginIdentifier): Promise<LoginCandidate[]> {
  const email = id.type === "email" ? id.email : null;
  const phone = id.type === "phone" ? id.phone : null;

  const rows = (await sql`
    SELECT 'staff' AS kind, l.id AS login_id, s.id AS owner_id, l.password_hash,
           l.must_finish_setup, l.temp_password_expires_at, l.invited_at
    FROM crm_staff s
    JOIN app_logins l ON l.crm_staff_id = s.id
    WHERE (${email}::text IS NOT NULL AND lower(trim(s.email)) = ${email}::text)
       OR (${phone}::text IS NOT NULL
           AND length(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g')) >= 10
           AND right(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g'), 10) = ${phone}::text)
    UNION ALL
    SELECT 'parent' AS kind, l.id AS login_id, p.id AS owner_id, l.password_hash,
           l.must_finish_setup, l.temp_password_expires_at, l.invited_at
    FROM crm_parents p
    JOIN app_logins l ON l.crm_parent_id = p.id
    WHERE p.app_enabled = true
      AND ((${email}::text IS NOT NULL AND lower(trim(p.email)) = ${email}::text)
        OR (${phone}::text IS NOT NULL
            AND length(regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g')) >= 10
            AND right(regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g'), 10) = ${phone}::text))
  `) as unknown as LoginRow[];

  return rows.map(toCandidate);
}

export type LiveLogin = LoginCandidate;

// The login as it stands now, or null if access was turned off: the staff
// row deleted, or the parent's app_enabled switched off.
export async function loadLiveLogin(loginId: number): Promise<LiveLogin | null> {
  const rows = (await sql`
    SELECT CASE WHEN l.crm_staff_id IS NOT NULL THEN 'staff' ELSE 'parent' END AS kind,
           l.id AS login_id,
           coalesce(l.crm_staff_id, l.crm_parent_id) AS owner_id,
           l.password_hash, l.must_finish_setup, l.temp_password_expires_at, l.invited_at
    FROM app_logins l
    LEFT JOIN crm_parents p ON p.id = l.crm_parent_id
    WHERE l.id = ${loginId}
      AND (l.crm_staff_id IS NOT NULL OR p.app_enabled = true)
    LIMIT 1
  `) as unknown as LoginRow[];
  return rows[0] ? toCandidate(rows[0]) : null;
}

export async function recordLogin(loginId: number): Promise<void> {
  await sql`UPDATE app_logins SET last_login_at = now() WHERE id = ${loginId}`;
}

// Replaces the temp (or current) password. finishSetup ends setup now, for
// staff and for parents with no players to describe.
export async function setOwnPassword(
  loginId: number,
  passwordHash: string,
  finishSetup: boolean
): Promise<void> {
  await sql`
    UPDATE app_logins
    SET password_hash = ${passwordHash},
        temp_password_expires_at = NULL,
        must_finish_setup = CASE WHEN ${finishSetup}::boolean THEN false ELSE must_finish_setup END,
        updated_at = now()
    WHERE id = ${loginId}
  `;
}

export async function markSetupFinished(loginId: number): Promise<void> {
  await sql`
    UPDATE app_logins SET must_finish_setup = false, updated_at = now() WHERE id = ${loginId}
  `;
}

export async function countCrmPlayers(crmParentId: number): Promise<number> {
  const rows = (await sql`
    SELECT count(*)::int AS n FROM crm_players WHERE parent_id = ${crmParentId}
  `) as unknown as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}
