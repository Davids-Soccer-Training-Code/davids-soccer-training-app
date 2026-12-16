import "server-only";

import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";

// Server-component guard for admin pages. The middleware only reads the
// cookie; getServerSession runs the jwt/session callbacks, which re-check
// app_logins after LIVE_CHECK_MS and drop `user` once access is revoked.
export async function requireStaffPage(): Promise<void> {
  const session = await getServerSession(authOptions);
  if (session?.user?.kind !== "staff") redirect("/login");
}
