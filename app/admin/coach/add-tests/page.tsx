import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import Link from "next/link";

import { authOptions } from "@/lib/auth";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { PlayerPicker } from "../PlayerPicker";
import { TEST_DEFINITIONS } from "@/lib/testDefinitions";
import { AddTestsForm } from "./ui/AddTestsForm";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AddTestsPage({
  searchParams,
}: {
  searchParams: Promise<{ player?: string }>;
}) {
  await requireStaffPage();
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (!session.user.isAdmin) redirect("/admin");

  const { player } = await searchParams;

  const crmPlayerId = parseCrmPlayerId(player ?? null);
  const found = crmPlayerId === null ? null : await loadPlayer(crmPlayerId);
  const target = found ? { id: found.id, name: found.name } : null;

  return (
    <div className="min-h-screen bg-emerald-50">
      <main className="mx-auto max-w-2xl px-6 py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Add test data</h1>
            <p className="mt-1 text-sm text-gray-600">
              {target ? `For ${target.name}.` : "No player selected."}
            </p>
          </div>
          <Link
            href="/admin/reminders"
            className="rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:border-emerald-300"
          >
            Back to reminders
          </Link>
        </div>

        {TEST_DEFINITIONS.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            <p className="font-semibold">No tests are defined right now.</p>
            <p className="mt-1">The old tests were retired. New ones will show up here once they are added.</p>
          </div>
        ) : target ? (
          <AddTestsForm
            playerId={String(target.id)}
            playerName={target.name}
            definitions={TEST_DEFINITIONS.map((d) => ({
              id: d.id,
              name: d.name,
              fields: d.fields,
            }))}
          />
        ) : (
          player ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
              <p className="font-semibold">Player not found.</p>
            </div>
          ) : (
            <PlayerPicker basePath="/admin/coach/add-tests" />
          )
        )}
      </main>
    </div>
  );
}
