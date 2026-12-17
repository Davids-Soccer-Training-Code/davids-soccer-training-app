import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { loadDstFor } from "@/lib/program/dst";
import { arizonaDate } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, shortDate } from "@/app/ui/program/bits";
import { CodeCard, CheckConnectionButton } from "./ui/CodeCard";
import { CourseProgress, ModuleList } from "./ui/CourseProgress";

const DEFAULT_URL = "https://online.davidssoccertraining.com";

function dateLabel(iso: string): string {
  const az = arizonaDate(iso);
  if (!az) return "";
  const { mon, day } = shortDate(az);
  return `${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${day}`;
}

export default async function PlayerOnlinePage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const baseUrl = (process.env.DST_ONLINE_URL || DEFAULT_URL).replace(/\/$/, "");
  const dst = await loadDstFor(player, snap.pkg?.packageType);

  return (
    <div>
      <PageTop title="DST Online" sub="Your at-home course for The Complete Player Program." />

      {dst.status === "not_eligible" && (
        <section className="card">
          <p>The DST Online course comes with The Complete Player Program.</p>
          <a className="btn" href={baseUrl} target="_blank" rel="noopener noreferrer">
            Visit DST Online <Icon name="ArrowUpRight" size={14} />
          </a>
        </section>
      )}

      {dst.status === "unreachable" && (
        <section className="card">
          <p>Couldn&apos;t reach DST Online right now. Try again in a minute.</p>
          <CheckConnectionButton playerId={playerId} />
        </section>
      )}

      {dst.status === "ok" && !dst.state.link && !dst.state.code && (
        <section className="card">
          <p>Your code isn&apos;t ready yet. Try again in a minute.</p>
          <CheckConnectionButton playerId={playerId} />
        </section>
      )}

      {dst.status === "ok" && !dst.state.link && dst.state.code && (
        <>
          <CodeCard code={dst.state.code} baseUrl={baseUrl} playerId={playerId} />
          {dst.state.outline.length > 0 && (
            <>
              <div className="section-intro">
                <h2>What&apos;s inside</h2>
                <p className="subtle">12 weekly lessons in 4 modules. Each one unlocks after the one before it.</p>
              </div>
              <ModuleList outline={dst.state.outline} doneDates={new Map()} nextNumber={null} preview />
            </>
          )}
        </>
      )}

      {dst.status === "ok" && dst.state.link && (() => {
        const s = dst.state;
        const link = s.link!;
        const last = s.lessons.reduce<string | null>(
          (m, l) => (!m || l.completedAt > m ? l.completedAt : m),
          null,
        );
        return (
          <CourseProgress
            state={{ ...s, link }}
            since={dateLabel(link.linkedAt)}
            lastActivity={last ? dateLabel(last) : null}
            doneDates={new Map(s.lessons.map((l) => [l.number, dateLabel(l.completedAt)]))}
          />
        );
      })()}
    </div>
  );
}
