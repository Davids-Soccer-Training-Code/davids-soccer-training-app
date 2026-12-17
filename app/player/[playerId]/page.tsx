import Link from "next/link";
import Image from "next/image";
import { ChevronRight, AlertCircle, Flame, CalendarDays } from "lucide-react";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { getPlayerSessionStats } from "@/lib/playerIdentity";

// Stripped back on 2026-12-16 ahead of the app revamp: rank-up, goals, extra
// help, the test charts and the player-facing reports view were removed. What
// remains is the greeting, the profile check and the session count.

function getInitials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatDate(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export default async function PlayerDashboardPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);

  const sessionStats = await getPlayerSessionStats(player.id);
  const sessionCount = sessionStats.count;
  const lastSession = sessionStats.lastSessionDate;

  const missingFields = [
    player.dominantFoot,
    player.shirtSize,
    player.location,
    player.birthdate,
  ].filter((v) => !v).length;

  const base = `/player/${playerId}`;
  const firstName = player.name.split(" ")[0];

  return (
    <div className="space-y-6">
      {/* Greeting */}
      <div className="flex items-center gap-3">
        {player.photoUrl ? (
          <Image
            src={player.photoUrl}
            alt={player.name}
            width={48}
            height={48}
            className="h-12 w-12 rounded-full object-cover ring-2 ring-emerald-200"
          />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-lg font-bold text-white ring-2 ring-emerald-200">
            {getInitials(player.name)}
          </div>
        )}
        <div>
          <h2 className="text-xl font-bold text-gray-900">
            Hey, {firstName}!
          </h2>
          <p className="text-sm text-gray-500">Here&apos;s where you stand today.</p>
        </div>
      </div>

      {/* Profile incomplete banner */}
      {missingFields > 0 && (
        <Link
          href={`${base}/settings`}
          className="group flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 transition hover:border-amber-300 hover:bg-amber-100"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="flex-1">
            <span className="text-sm font-semibold text-amber-800">
              Profile incomplete —{" "}
              {missingFields === 1 ? "1 field" : `${missingFields} fields`} missing.{" "}
            </span>
            <span className="text-sm text-amber-700">Finish it in Settings.</span>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-amber-400 transition group-hover:translate-x-0.5 group-hover:text-amber-600" />
        </Link>
      )}

      {/* Sessions */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50">
            <Flame className="h-4 w-4 text-purple-600" />
          </div>
          <div className="text-2xl font-bold leading-none text-gray-900">{sessionCount}</div>
          <div className="mt-1 text-xs font-medium uppercase tracking-wide text-gray-400">
            Sessions
          </div>
        </div>
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50">
            <CalendarDays className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold leading-none text-gray-900">
            {lastSession ? formatDate(lastSession) : "—"}
          </div>
          <div className="mt-1 text-xs font-medium uppercase tracking-wide text-gray-400">
            Last session
          </div>
        </div>
      </div>
    </div>
  );
}
