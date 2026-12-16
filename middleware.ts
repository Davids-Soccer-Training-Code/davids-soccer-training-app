import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

import { isSetupAllowedPath } from "@/lib/loginRules";
import { isOwnerPath, isGateConfigured, requestHasOwnerAccess } from "@/lib/ownerGate";

function isAdminPage(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export default withAuth(
  async function middleware(req) {
    const { pathname, search } = req.nextUrl;
    const isApi = pathname.startsWith("/api/");
    const token = req.nextauth.token;

    // A login still on its temp password, or with kid details to fill in,
    // reaches only /welcome (and sign-in, sign-out, photo upload) until done.
    if (
      token?.kind &&
      token.revoked !== true &&
      token.mustFinishSetup === true &&
      !isSetupAllowedPath(pathname)
    ) {
      return isApi
        ? NextResponse.json({ error: "Finish setting up your account first." }, { status: 403 })
        : NextResponse.redirect(new URL("/welcome", req.url));
    }

    if (!isOwnerPath(pathname)) return NextResponse.next();

    // Fail closed: with no code configured there is nothing to check against,
    // so the owner sections stay shut rather than falling open to every admin.
    if (!isGateConfigured()) {
      return isApi
        ? new NextResponse("OWNER_CODE is not configured.", { status: 500 })
        : NextResponse.redirect(new URL("/admin/unlock?reason=unconfigured", req.url));
    }

    if (await requestHasOwnerAccess(req)) return NextResponse.next();

    if (isApi) return new NextResponse("Owner code required.", { status: 403 });

    const url = new URL("/admin/unlock", req.url);
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  },
  {
    pages: { signIn: "/login" },
    callbacks: {
      // Admin pages need a staff login, or it's a redirect to /login. Every
      // other path passes here: API routes check for themselves (assertAdmin
      // keeps the x-security-code scripting path and its 401/403s), and
      // other pages are public or check their own session.
      authorized: ({ token, req }) => {
        if (!isAdminPage(req.nextUrl.pathname)) return true;
        return token?.kind === "staff" && token.revoked !== true && token.isAdmin === true;
      },
    },
  }
);

export const config = {
  // Everything except Next's own assets and static files, so the setup gate
  // covers every page and API.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|webmanifest|mp4)$).*)",
  ],
};
