import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import Link from "next/link";

import { authOptions } from "@/lib/auth";
import { sql } from "@/db";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { PlayerPicker } from "../PlayerPicker";
import { AddGoalForm } from "./ui/AddGoalForm";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

type ActiveGoal = { id: string; title: string; end_date: string };

export default async function AddGoalPage({
  searchParams,
}: {
  searchParams: Promise<{ player?: string; reminder?: string; coach?: string }>;
}) {
  await requireStaffPage();
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (!session.user.isAdmin) redirect("/admin");

  const { player, reminder, coach } = await searchParams;

  const crmPlayerId = parseCrmPlayerId(player ?? null);
  const found = crmPlayerId === null ? null : await loadPlayer(crmPlayerId);
  const target = found ? { id: found.id, name: found.name } : null;

  // Shown so a coach doesn't accidentally start a second overlapping period.
  const active = target
    ? ((await sql`
        SELECT id, title, end_date::text AS end_date
        FROM player_period_goals
        WHERE crm_player_id = ${target.id}
          AND end_date >= (now() AT TIME ZONE 'America/Phoenix')::date
        ORDER BY end_date DESC
      `) as unknown as ActiveGoal[])
    : [];

  return (
    <div className="min-h-screen bg-emerald-50">
      <main className="mx-auto max-w-2xl px-6 py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Set a period goal</h1>
            <p className="mt-1 text-sm text-gray-600">
              {target ? `For ${target.name}.` : "No player selected."}
            </p>
          </div>
          <Link
            href={coach ? `/admin/reminders?coach=${coach}` : "/admin/reminders"}
            className="rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:border-emerald-300"
          >
            Back to reminders
          </Link>
        </div>

        {target ? (
          <>
            {active.length > 0 && (
              <div className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
                <p className="font-semibold">Already running</p>
                <ul className="mt-1 space-y-0.5">
                  {active.map((g) => (
                    <li key={g.id}>
                      {g.title} — through {g.end_date}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <AddGoalForm
              playerId={String(target.id)}
              playerName={target.name}
              reminderId={reminder ?? null}
              coach={coach ?? null}
            />
          </>
        ) : (
          player ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
              <p className="font-semibold">Player not found.</p>
            </div>
          ) : (
            <PlayerPicker
              basePath="/admin/coach/add-goal"
              extraQuery={`${reminder ? `&reminder=${encodeURIComponent(reminder)}` : ""}${coach ? `&coach=${encodeURIComponent(coach)}` : ""}`}
            />
          )
        )}
      </main>
    </div>
  );
}
