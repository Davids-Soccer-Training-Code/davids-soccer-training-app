import { Settings } from "lucide-react";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { PlayerEditor } from "@/app/player/[playerId]/ui/PlayerEditor";
import { ThemeToggle } from "@/app/components/theme/ThemeToggle";

export default async function PlayerSettingsPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);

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

      <div className="mb-6">
        <ThemeToggle />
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
    </div>
  );
}
