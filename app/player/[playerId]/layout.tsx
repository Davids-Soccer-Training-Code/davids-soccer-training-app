import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

import "@/app/ui/program/program.css";
import { requirePlayerPage } from "@/lib/requirePlayer";
import { SignOutButton } from "@/app/ui/SignOutButton";
import { ChatWrapper } from "@/app/player/[playerId]/ui/ChatWrapper";
import { loadProgramFor } from "@/lib/program/data";
import { PlayerSidebar } from "@/app/player/[playerId]/ui/PlayerSidebar";

function playerInitials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default async function PlayerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await params;
  const { player } = await requirePlayerPage(playerId);

  const snap = await loadProgramFor(player);
  const program = snap.pkg?.config
    ? { name: snap.pkg.config.name, total: snap.pkg.usage.total }
    : null;

  const age = player.age;
  const initials = playerInitials(player.name);

  const pills = [
    player.team,
    player.position,
    age !== null ? `Age ${age}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-linear-to-r from-emerald-600 to-emerald-700">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Image
                src="/icon.png"
                alt="David's Soccer Training"
                width={44}
                height={44}
                className="hidden h-11 w-11 rounded-xl bg-white p-1.5 sm:block"
                priority
              />

              {player.photoUrl ? (
                <Image
                  src={player.photoUrl}
                  alt={player.name}
                  width={56}
                  height={56}
                  className="h-14 w-14 rounded-full border-2 border-white/40 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/30 bg-white/20">
                  <span className="text-xl font-bold text-white">
                    {initials}
                  </span>
                </div>
              )}

              <div>
                <h1 className="text-xl font-bold text-white sm:text-2xl">
                  {player.name}
                </h1>
                {pills.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pills.map((pill) => (
                      <span
                        key={pill}
                        className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold text-white"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href="/players"
                className="rounded-lg border border-white/30 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                ← Players
              </Link>
              <SignOutButton className="rounded-lg border border-white/30 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-60" />
            </div>
          </div>
        </div>
      </header>

      {/* Body: sidebar + page content */}
      <div className="dst">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex gap-6 lg:gap-8">
          {/* Desktop sidebar — always visible */}
          <aside className="hidden w-48 shrink-0 lg:block">
            <div className="sticky top-6">
              <PlayerSidebar playerId={String(player.id)} program={program} />
            </div>
          </aside>

          {/* Main content */}
          <main className="min-w-0 flex-1">
            {/* Mobile nav — horizontal scroll */}
            <div className="mb-6 lg:hidden">
              <PlayerSidebar playerId={String(player.id)} mobile />
            </div>

            {children}
          </main>
        </div>
      </div>
      </div>

      <ChatWrapper playerId={String(player.id)} playerName={player.name} />
    </div>
  );
}
