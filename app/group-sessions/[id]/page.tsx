import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";

import { ParentPortalHeader } from "@/app/ui/ParentPortalHeader";
import { PublicSiteHeader } from "@/app/ui/PublicSiteHeader";
import { authOptions } from "@/lib/auth";
import { sql } from "@/db";
import { getGroupSessionById } from "@/lib/groupSessions";
import { listPlayersForParent } from "@/lib/playerIdentity";
import {
  formatUsdPrice,
  getGroupSessionSignupPrice,
} from "@/lib/groupSessionPricing";

import CheckoutStatusModal from "./CheckoutStatusModal";
import GuestSessionSignupForm from "./GuestSessionSignupForm";
import SessionCheckoutForm from "./SessionCheckoutForm";

export const dynamic = "force-dynamic";
const GROUP_TIME_ZONE = "America/Phoenix";

type PageProps = {
  params: Promise<{ id: string }>;
};

type ParentRow = {
  email: string | null;
  phone: string | null;
  name: string | null;
};

type PlayerRow = {
  id: string;
  name: string;
  birthdate: string | null;
  age: number | null;
  dominant_foot: string | null;
  team_level: string | null;
  focus_areas: string | null;
  long_term_development_notes: string | null;
  in_privates: boolean;
};

function formatSessionDate(input: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: GROUP_TIME_ZONE,
  }).format(new Date(input));
}

function addMinutes(input: string | Date, minutes: number) {
  return new Date(new Date(input).getTime() + minutes * 60_000);
}

function formatSessionTimeRange(startInput: string, endInput: string | null) {
  const start = new Date(startInput);
  const end = endInput ? new Date(endInput) : addMinutes(start, 75);
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: GROUP_TIME_ZONE,
  });
  return `${format.format(start)} - ${format.format(end)}`;
}

function formatSpotsRemaining(spots: number) {
  return `${spots} ${spots === 1 ? "spot" : "spots"} remaining`;
}

export default async function GroupSessionDetailPage({ params }: PageProps) {
  const { id } = await params;
  const sessionId = Number(id);

  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    notFound();
  }

  const session = await getGroupSessionById(sessionId);

  if (!session) {
    notFound();
  }

  // The page is public; a signed-in parent just gets their details pre-filled.
  const authSession = await getServerSession(authOptions);
  const crmParentId =
    authSession?.user?.kind === "parent" ? (authSession.user.crmParentId ?? null) : null;

  let parent: ParentRow = { email: null, phone: null, name: null };
  let players: PlayerRow[] = [];
  let alreadySignedPlayerIds: string[] = [];

  if (crmParentId) {
    const parentRows = (await sql`
      SELECT nullif(btrim(email), '') AS email, nullif(btrim(phone), '') AS phone, name
      FROM crm_parents
      WHERE id = ${crmParentId}
      LIMIT 1
    `) as unknown as ParentRow[];
    parent = parentRows[0] ?? parent;

    players = (await listPlayersForParent(crmParentId)).map((player) => ({
      id: String(player.id),
      name: player.name,
      birthdate: player.birthdate,
      age: player.age,
      dominant_foot: player.dominantFoot,
      team_level: player.team,
      focus_areas: player.focusAreas,
      long_term_development_notes: player.notes,
      in_privates: player.inPrivates,
    }));

    const paidSignups = (await sql`
      SELECT ps.crm_player_id::text AS crm_player_id
      FROM player_signups ps
      JOIN crm_players pl ON pl.id = ps.crm_player_id
      WHERE ps.group_session_id = ${session.id}
        AND ps.has_paid = true
        AND pl.parent_id = ${crmParentId}
    `) as unknown as Array<{ crm_player_id: string }>;

    alreadySignedPlayerIds = Array.from(
      new Set(paidSignups.map((row) => row.crm_player_id))
    );
  }

  const isFull = session.spots_left <= 0;
  const callbackUrl = `/group-sessions/${session.id}`;
  const hasPrivatePackagePlayer = players.some((player) => player.in_privates);
  const standardSignupPrice = getGroupSessionSignupPrice(false, session.price);
  const privateSignupPrice = getGroupSessionSignupPrice(true, session.price);

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-emerald-50">
      {crmParentId ? (
        <ParentPortalHeader
          title="Group session signup"
          subtitle="Review session details, then complete checkout."
          isAdmin={authSession?.user?.isAdmin === true}
          email={parent.email}
          phone={parent.phone}
        />
      ) : (
        <PublicSiteHeader callbackUrl={callbackUrl} />
      )}

      <CheckoutStatusModal />

      <section className="py-14 md:py-20 px-6 bg-linear-to-b from-emerald-50 to-white">
        <div className="container mx-auto max-w-6xl">
          <Link
            href={crmParentId ? "/players" : "/"}
            className="inline-flex items-center text-emerald-700 font-semibold hover:text-emerald-800 transition-colors"
          >
            {crmParentId ? "← Back to your players" : "← Back to upcoming sessions"}
          </Link>

          <div className="grid lg:grid-cols-2 gap-8 mt-6">
            <div className="bg-white rounded-3xl border-2 border-emerald-100 shadow-xl p-6 md:p-8">
              {session.image_url ? (
                <div className="aspect-video rounded-2xl overflow-hidden mb-6 bg-emerald-50 border border-emerald-100">
                  <img
                    src={session.image_url}
                    alt={session.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : null}

              <p className="text-emerald-700 font-semibold">Session #{session.id}</p>
              <h1 className="text-4xl md:text-5xl font-bold text-gray-900 mt-2 mb-4">
                {session.title}
              </h1>

              <p className="text-gray-700 text-lg leading-relaxed mb-6">
                {session.description || "No description posted yet."}
              </p>

              <div className="space-y-3 text-gray-800">
                <p>
                  <span className="font-semibold">Date:</span> {formatSessionDate(session.session_date)}
                </p>
                <p>
                  <span className="font-semibold">Time:</span>{" "}
                  {formatSessionTimeRange(session.session_date, session.session_date_end)}
                </p>
                <p>
                  <span className="font-semibold">Location:</span> {session.location || "TBD"}
                </p>
                <p>
                  <span className="font-semibold">Price:</span>{" "}
                  {hasPrivatePackagePlayer ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="line-through text-gray-500">
                        {formatUsdPrice(standardSignupPrice)}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        {formatUsdPrice(privateSignupPrice)}
                      </span>
                    </span>
                  ) : (
                    `${formatUsdPrice(standardSignupPrice)} per signup`
                  )}
                </p>
                {hasPrivatePackagePlayer ? (
                  <p className="text-sm text-emerald-700">
                    Players in a private package pay{" "}
                    <span className="font-semibold">
                      {formatUsdPrice(privateSignupPrice)}
                    </span>{" "}
                    per signup.
                  </p>
                ) : null}
                <p>{formatSpotsRemaining(session.spots_left)}</p>
              </div>

              {session.curriculum ? (
                <div className="mt-6 p-4 rounded-2xl bg-emerald-50 border border-emerald-100">
                  <p className="text-sm font-semibold text-emerald-700 mb-1">Curriculum</p>
                  <p className="text-gray-700">{session.curriculum}</p>
                </div>
              ) : null}
            </div>

            <div>
              {crmParentId ? (
                <SessionCheckoutForm
                  sessionId={session.id}
                  sessionPrice={session.price}
                  isFull={isFull}
                  spotsLeft={session.spots_left}
                  players={players}
                  alreadySignedPlayerIds={alreadySignedPlayerIds}
                  defaultEmergencyContact={parent.name ?? ""}
                  defaultContactEmail={parent.email ?? ""}
                  defaultContactPhone={parent.phone ?? ""}
                />
              ) : (
                <GuestSessionSignupForm
                  sessionId={session.id}
                  isFull={isFull}
                  spotsLeft={session.spots_left}
                  sessionPrice={standardSignupPrice}
                />
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
