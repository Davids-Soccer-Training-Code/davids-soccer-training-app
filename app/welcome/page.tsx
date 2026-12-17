import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";

import { sql } from "@/db";
import { authOptions } from "@/lib/auth";
import { welcomeStep } from "@/lib/loginRules";
import { loadLiveLogin, markSetupFinished } from "@/lib/loginStore";
import { SignOutButton } from "@/app/ui/SignOutButton";

import { WelcomeFlow, type WelcomePlayer } from "./ui/WelcomeFlow";

export const dynamic = "force-dynamic";

type PlayerRow = {
  id: number;
  name: string;
  birthday: string | null;
  position: string | null;
  secondary_position: string | null;
  dominant_foot: string | null;
  shirt_size: string | null;
  team: string | null;
  gender: string | null;
  location: string | null;
  photo_url: string | null;
};

export default async function WelcomePage() {
  const session = await getServerSession(authOptions);
  const loginId = session?.user?.loginId;
  if (!loginId) redirect("/login?callbackUrl=%2Fwelcome");

  const live = await loadLiveLogin(loginId);
  // Access turned off in the CRM. The session cookie is only re-checked every
  // LIVE_CHECK_MS, so /login would still treat this user as signed in and send
  // them back here; show the message and a sign-out button instead.
  if (!live) {
    return (
      <div className="min-h-screen bg-emerald-50">
        <main className="relative mx-auto max-w-2xl space-y-4 px-6 py-10">
          <h1 className="text-2xl font-semibold text-gray-900">App access is off</h1>
          <p className="text-sm text-gray-600">
            Your app access has been turned off. Contact Coach David if you think this is a mistake.
          </p>
          <SignOutButton />
        </main>
      </div>
    );
  }

  const nameRows = (live.kind === "staff"
    ? await sql`SELECT name FROM crm_staff WHERE id = ${live.ownerId}`
    : await sql`SELECT name FROM crm_parents WHERE id = ${live.ownerId}`) as unknown as Array<{
    name: string | null;
  }>;
  const firstName = (nameRows[0]?.name ?? "").trim().split(/\s+/)[0] ?? "";

  const rows =
    live.kind === "parent"
      ? ((await sql`
          SELECT c.id, c.name, c.birthday::text AS birthday, c.team, c.gender,
                 d.position, d.secondary_position,
                 d.dominant_foot, d.shirt_size, d.location, d.photo_url
          FROM crm_players c
          LEFT JOIN player_details d ON d.crm_player_id = c.id
          WHERE c.parent_id = ${live.ownerId}
          ORDER BY c.id
        `) as unknown as PlayerRow[])
      : [];

  const players: WelcomePlayer[] = rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    birthdate: r.birthday,
    position: r.position,
    secondaryPosition: r.secondary_position,
    dominantFoot: r.dominant_foot,
    shirtSize: r.shirt_size,
    team: r.team,
    gender: r.gender,
    location: r.location,
    photoUrl: r.photo_url,
  }));

  let step = welcomeStep(live);
  // Kids removed in the CRM after the password step: nothing left to fill in.
  if (step === "players" && players.length === 0) {
    await markSetupFinished(live.loginId);
    step = "done";
  }

  return (
    <div className="min-h-screen bg-emerald-50">
      <main className="relative mx-auto max-w-2xl px-6 py-10">
        <WelcomeFlow
          firstName={firstName}
          initialStep={step}
          players={players}
          home={live.kind === "staff" ? "/admin" : "/players"}
        />
      </main>
    </div>
  );
}
