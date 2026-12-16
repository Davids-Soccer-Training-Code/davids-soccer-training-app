import crypto from "crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";

import { decideLogin, isSessionStale, parseIdentifier } from "@/lib/loginRules";
import { findLoginCandidates, loadLiveLogin, recordLogin } from "@/lib/loginStore";

// How stale a session's view of its login may get before the jwt callback
// re-reads app_logins. Route handlers re-check on every call
// (lib/viewer.ts); this covers pages.
export const LIVE_CHECK_MS = 60_000;

// Compared when nothing matches, so a miss costs as much as a wrong password.
let dummyHash: string | null = null;
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync(crypto.randomUUID(), 10);
  return dummyHash;
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      // The id stays so the login form's signIn("parent-credentials") call
      // is unchanged; it now covers staff too.
      id: "parent-credentials",
      name: "App login",
      credentials: {
        identifier: { label: "Email or phone", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const identifier = parseIdentifier(String(credentials?.identifier ?? ""));
        const password = String(credentials?.password ?? "");
        if (!identifier || !password) return null;

        const candidates = await findLoginCandidates(identifier);
        if (candidates.length === 0) {
          await bcrypt.compare(password, getDummyHash());
          return null;
        }

        const matches = await Promise.all(
          candidates.map((c) => bcrypt.compare(password, c.passwordHash))
        );
        const decision = decideLogin(candidates, matches, new Date());
        if (!decision.ok) {
          if (decision.error === "CredentialsSignin") return null;
          // next-auth sends the message to /login?error=<message>.
          throw new Error(decision.error);
        }

        const c = decision.candidate;
        try {
          await recordLogin(c.loginId);
        } catch (err) {
          // A failed last-login write must not refuse a good login.
          console.error("recordLogin failed", err);
        }
        return {
          id: `${c.kind}:${c.ownerId}`,
          kind: c.kind,
          ownerId: c.ownerId,
          loginId: c.loginId,
          isAdmin: c.kind === "staff",
          mustFinishSetup: c.mustFinishSetup,
        };
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    // Ambiguous / Expired errors come back to the login form as ?error=.
    error: "/login",
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.kind = user.kind;
        token.ownerId = user.ownerId;
        token.loginId = user.loginId;
        token.isAdmin = user.isAdmin === true;
        token.mustFinishSetup = user.mustFinishSetup === true;
        token.checkedAt = Date.now();
        token.authTime = Date.now();
        token.revoked = false;
        return token;
      }

      if (!token.loginId || token.revoked) return token;

      const stale = Date.now() - (token.checkedAt ?? 0) > LIVE_CHECK_MS;
      if (trigger === "update" || stale) {
        let live: Awaited<ReturnType<typeof loadLiveLogin>>;
        try {
          live = await loadLiveLogin(token.loginId);
        } catch (err) {
          // Keep the token as is; checkedAt stays put so the next call retries.
          console.error("loadLiveLogin failed", err);
          return token;
        }
        if (
          !live ||
          live.kind !== token.kind ||
          live.ownerId !== token.ownerId ||
          isSessionStale(live.invitedAt, token.authTime)
        ) {
          token.revoked = true;
          return token;
        }
        token.mustFinishSetup = live.mustFinishSetup;
        token.checkedAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      // Tokens from the old parents-table login have no kind; treat them, and
      // revoked logins, as signed out.
      if (!token.kind || !token.ownerId || !token.loginId || token.revoked) {
        return { ...session, user: undefined };
      }
      session.user = {
        ...session.user,
        id: `${token.kind}:${token.ownerId}`,
        kind: token.kind,
        crmParentId: token.kind === "parent" ? token.ownerId : null,
        staffId: token.kind === "staff" ? token.ownerId : null,
        loginId: token.loginId,
        isAdmin: token.isAdmin === true,
        mustFinishSetup: token.mustFinishSetup === true,
      };
      return session;
    },
  },
};
