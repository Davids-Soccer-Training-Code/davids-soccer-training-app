import Link from "next/link";

import { listAppPlayers } from "@/lib/playerIdentity";

// Shown when a coach tool is opened without a player: every kid whose parent
// has app access, each linking back to the same page with ?player=<CRM id>.
export async function PlayerPicker({
  basePath,
  extraQuery = "",
}: {
  basePath: string;
  extraQuery?: string;
}) {
  const players = await listAppPlayers();
  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-4 text-sm">
      <p className="font-semibold text-gray-900">Pick a player</p>
      {players.length === 0 ? (
        <p className="mt-1 text-gray-600">No players have app access yet.</p>
      ) : (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {players.map((p) => (
            <li key={p.id}>
              <Link
                href={`${basePath}?player=${p.id}${extraQuery}`}
                className="text-emerald-700 hover:underline"
              >
                {p.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
