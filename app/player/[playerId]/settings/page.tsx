import { Settings } from "lucide-react";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { PlayerEditor } from "@/app/player/[playerId]/ui/PlayerEditor";
import { ThemeToggle } from "@/app/components/theme/ThemeToggle";
import { Icon } from "@/app/ui/program/Icon";
import { SectionHead } from "@/app/ui/program/bits";

export default async function PlayerSettingsPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const { pkg, filmAllowance, filmUsed } = snap;

  const programName = pkg?.config?.name ?? (pkg ? "Private training package" : "None");

  return (
    <div>
      <div className="mb-6 flex items-start gap-3 border-b border-gray-100 pb-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-100">
          <Settings className="h-5 w-5 text-gray-600" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-gray-900">Settings</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            Update your player&apos;s profile and basic info.
          </p>
        </div>
      </div>

      <PlayerEditor
        player={{
          id: String(player.id),
          name: player.name,
          team: player.team,
          gender: player.gender,
          birthdate: player.birthdate,
          position: player.position,
          secondary_position: player.secondaryPosition,
          dominant_foot: player.dominantFoot,
          photo_url: player.photoUrl,
          shirt_size: player.shirtSize,
          location: player.location,
        }}
      />
      <div className="card" style={{ marginTop: 24, marginBottom: 15 }}>
        <SectionHead title="Program details" />
        <div className="row spread" style={{ padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
          <span>Program</span>
          <strong>{programName}</strong>
        </div>
        {pkg ? (
          <div className="row spread" style={{ padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
            <span>Coach</span>
            <strong>{pkg.coach}</strong>
          </div>
        ) : null}
        {pkg ? (
          <div className="row spread" style={{ padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
            <span>Sessions</span>
            <strong>{`${pkg.usage.completed} of ${pkg.usage.total} used`}</strong>
          </div>
        ) : null}
        {filmAllowance > 0 ? (
          <div className="row spread" style={{ padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
            <span>Film reviews</span>
            <strong>{`${filmUsed} of ${filmAllowance} used`}</strong>
          </div>
        ) : null}
        <div className="row spread" style={{ padding: "12px 0" }}>
          <span>DST Online</span>
          <a
            className="btn"
            href="https://online.davidssoccertraining.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="ExternalLink" />
            Open DST Online
          </a>
        </div>
      </div>

      <div className="mb-6">
        <ThemeToggle />
      </div>

    </div>
  );
}
