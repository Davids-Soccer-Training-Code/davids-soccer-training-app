// Pure rules for the CRM-owned login. No imports: used by the server, the
// login form, and edge middleware, and tested with node:test.

export const MIN_PASSWORD_LENGTH = 8;

export type LoginKind = "parent" | "staff";

export type LoginCandidate = {
  kind: LoginKind;
  loginId: number; // app_logins.id
  ownerId: number; // crm_parents.id or crm_staff.id
  passwordHash: string;
  mustFinishSetup: boolean;
  tempPasswordExpiresAt: Date | null;
  invitedAt: Date; // app_logins.invited_at: the CRM's latest grant
};

export type LoginIdentifier =
  | { type: "email"; email: string }
  | { type: "phone"; phone: string };

// Same rules as the CRM's normalizeContact, so a login matches exactly the
// records the CRM's duplicate check compares.
export function normalizeEmail(value: string | null | undefined): string | null {
  const v = String(value ?? "").trim().toLowerCase();
  return v || null;
}

export function phoneKey(value: string | null | undefined): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export function parseIdentifier(raw: string): LoginIdentifier | null {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) {
    const email = normalizeEmail(trimmed);
    return email ? { type: "email", email } : null;
  }
  const phone = phoneKey(trimmed);
  return phone ? { type: "phone", phone } : null;
}

export type LoginErrorCode = "CredentialsSignin" | "Ambiguous" | "Expired";

export type LoginDecision =
  | { ok: true; candidate: LoginCandidate }
  | { ok: false; error: LoginErrorCode };

export function isTempPasswordExpired(
  c: { mustFinishSetup: boolean; tempPasswordExpiresAt: Date | null },
  now: Date
): boolean {
  return (
    c.mustFinishSetup &&
    c.tempPasswordExpiresAt !== null &&
    c.tempPasswordExpiresAt.getTime() < now.getTime()
  );
}

// passwordMatches[i] is whether the typed password matched candidates[i].
// Ambiguity is only reported once the password matched something, so a
// wrong password never reveals that an email has two accounts.
export function decideLogin(
  candidates: LoginCandidate[],
  passwordMatches: boolean[],
  now: Date
): LoginDecision {
  const matched = candidates.filter((_, i) => passwordMatches[i] === true);
  if (matched.length === 0) return { ok: false, error: "CredentialsSignin" };
  if (candidates.length > 1) return { ok: false, error: "Ambiguous" };
  const candidate = matched[0];
  if (isTempPasswordExpired(candidate, now)) return { ok: false, error: "Expired" };
  return { ok: true, candidate };
}

// The CRM sets invited_at on every grant (invite, resend, access back on).
// A session that signed in before the latest one is revoked.
export function isSessionStale(invitedAt: Date, authTime: number | undefined): boolean {
  return authTime === undefined || invitedAt.getTime() > authTime;
}

export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) return "Passwords do not match.";
  return null;
}

export type WelcomeStep = "password" | "players" | "done";

// A temp password is in use while temp_password_expires_at is set; every
// write of a real password clears it.
export function welcomeStep(s: {
  mustFinishSetup: boolean;
  tempPasswordExpiresAt: Date | null;
}): WelcomeStep {
  if (!s.mustFinishSetup) return "done";
  return s.tempPasswordExpiresAt !== null ? "password" : "players";
}

const SETUP_ALLOWED_SUBTREES = ["/welcome", "/api/welcome", "/api/auth", "/api/blob/upload"];

export function isSetupAllowedPath(pathname: string): boolean {
  return SETUP_ALLOWED_SUBTREES.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`)
  );
}

export const LOGIN_ERRORS: Record<LoginErrorCode, string> = {
  Expired: "This temporary password has expired. Ask Coach David to resend it.",
  Ambiguous: "More than one account uses this email or phone. Contact Coach David.",
  CredentialsSignin: "Invalid email/phone or password.",
};

// next-auth puts the thrown error's message in ?error=.
export function loginErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return Object.prototype.hasOwnProperty.call(LOGIN_ERRORS, code)
    ? LOGIN_ERRORS[code as LoginErrorCode]
    : LOGIN_ERRORS.CredentialsSignin;
}
