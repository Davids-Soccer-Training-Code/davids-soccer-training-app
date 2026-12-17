import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { loadDstFor, withOnlineEvents } from "@/lib/program/dst";
import { CalendarWithAgenda } from "@/app/ui/program/Calendar";
import { PageTop } from "@/app/ui/program/bits";

export default async function PlayerCalendarPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const dst = await loadDstFor(player, snap.pkg?.packageType);

  return (
    <div>
      <PageTop title="Calendar" sub="A complete timeline of training, assessments and feedback." />
      <CalendarWithAgenda events={withOnlineEvents(snap.events, dst)} today={snap.todayLocal} />
    </div>
  );
}
