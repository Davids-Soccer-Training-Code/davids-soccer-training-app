import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";

import { sql } from "@/db";
import { authOptions } from "@/lib/auth";
import { welcomeStep } from "@/lib/loginRules";
import { loadLiveLogin, markSetupFinished } from "@/lib/loginStore";

import { WelcomeFlow, type WelcomePlayer } from "./ui/WelcomeFlow";

export const dynamic = "force-dynamic";

type PlayerRow = {
  id: number;
  name: string;
  crm_birthday: string | null;
  birthdate: string | null;
  position: string | null;
  secondary_position: string | null;
  dominant_foot: string | null;
  photo_url: string | null;
};

export default async function WelcomePage() {
  const session = await getServerSession(authOptions);
  const loginId = session?.user?.loginId;
  if (!loginId) redirect("/login?callbackUrl=%2Fwelcome");

  const live = await loadLiveLogin(loginId);
  if (!live) redirect("/login?callbackUrl=%2Fwelcome");

  const nameRows = (live.kind === "staff"
    ? await sql`SELECT name FROM crm_staff WHERE id = ${live.ownerId}`
    : await sql`SELECT name FROM crm_parents WHERE id = ${live.ownerId}`) as unknown as Array<{
    name: string | null;
  }>;
  const firstName = (nameRows[0]?.name ?? "").trim().split(/\s+/)[0] ?? "";

  const rows =
    live.kind === "parent"
      ? ((await sql`
          SELECT c.id, c.name, c.birthday::text AS crm_birthday,
                 d.birthdate::text AS birthdate, d.position, d.secondary_position,
                 d.dominant_foot, d.photo_url
          FROM crm_players c
          LEFT JOIN player_details d ON d.crm_player_id = c.id
          WHERE c.parent_id = ${live.ownerId}
          ORDER BY c.id
        `) as unknown as PlayerRow[])
      : [];

  const players: WelcomePlayer[] = rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    crmBirthday: r.crm_birthday,
    birthdate: r.birthdate,
    position: r.position,
    secondaryPosition: r.secondary_position,
    dominantFoot: r.dominant_foot,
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
