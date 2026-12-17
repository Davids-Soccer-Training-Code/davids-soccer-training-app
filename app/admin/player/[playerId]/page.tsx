import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import "@/app/ui/program/program.css";
import { Pill } from "@/app/ui/program/bits";
import { CRM_BASE_URL } from "@/lib/crmBridge";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadProgram } from "@/lib/program/data";
import { loadDstFor, withOnlineEvents } from "@/lib/program/dst";
import { requireStaffPage } from "@/lib/requireStaff";

import { AdminPlayerShell, type AdminPlayer } from "./ui/AdminPlayerShell";

export const dynamic = "force-dynamic";

export default async function AdminPlayerPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  await requireStaffPage();
  const { playerId } = await props.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) notFound();
  const player = await loadPlayer(crmPlayerId);
  if (!player) notFound();

  const program = await loadProgram(player);
  const dst = await loadDstFor(player, program.pkg?.packageType);
  const snapshot = { ...program, events: withOnlineEvents(program.events, dst) };
  const crmContactUrl = `${CRM_BASE_URL}/contacts/${player.parentId}`;

  // Only what the tabs need, as plain data (no parent contact details).
  const info: AdminPlayer = {
    id: String(player.id),
    name: player.name,
    team: player.team,
    gender: player.gender,
    birthdate: player.birthdate,
    age: player.age,
    position: player.position,
    secondaryPosition: player.secondaryPosition,
    dominantFoot: player.dominantFoot,
    shirtSize: player.shirtSize,
    location: player.location,
    photoUrl: player.photoUrl,
    notes: player.notes,
    inPrivates: player.inPrivates,
  };

  const pills = [player.team, player.position, player.age !== null ? `Age ${player.age}` : null].filter(
    Boolean,
  ) as string[];

  return (
    <div className="dst min-h-screen bg-[var(--bg)]">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <Link href="/admin/players" className="btn ghost">
          ← Players
        </Link>
        <div className="page-top admin-top" style={{ marginTop: 6 }}>
          <div className="row">
            {player.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- any URL the coach typed
              <img className="avatar" src={player.photoUrl} alt="" />
            ) : null}
            <div>
              <h1>{player.name}</h1>
              {pills.length > 0 ? (
                <div className="row wrap" style={{ gap: 6 }}>
                  {pills.map((p) => (
                    <Pill key={p} tone="gray">
                      {p}
                    </Pill>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className="top-actions">
            <Link className="btn" href={`/player/${player.id}`}>
              View as player
            </Link>
            <a className="btn" href={crmContactUrl} target="_blank" rel="noreferrer">
              Open in CRM
            </a>
          </div>
        </div>

        <Suspense fallback={null}>
          <AdminPlayerShell player={info} snapshot={snapshot} dst={dst} crmContactUrl={crmContactUrl} />
        </Suspense>
      </div>
    </div>
  );
}
