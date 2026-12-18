import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { loadDstFor } from "@/lib/program/dst";
import { arizonaDate, PROGRAM_SLUG } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, shortDate } from "@/app/ui/program/bits";
import { ConnectButton, RetryButton } from "./ui/ConnectButton";
import { CourseProgress, ModuleList } from "./ui/CourseProgress";
import { MoreCourses, YourCourses } from "./ui/Courses";

function dateLabel(iso: string): string {
  const az = arizonaDate(iso);
  if (!az) return "";
  const { mon, day } = shortDate(az);
  return `${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${day}`;
}

export default async function PlayerOnlinePage(props: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await props.params;
  const { player, viewer } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const onProgram = snap.pkg?.packageType === "complete_player_program";
  const dst = await loadDstFor(player, snap.pkg?.packageType);

  return (
    <div>
      <PageTop title="DST Online" sub="At-home lessons and drills from David’s Soccer Training." />

      {dst.status === "unreachable" && (
        <section className="card">
          <p>Couldn&apos;t reach DST Online right now. Try again in a minute.</p>
          <RetryButton playerId={playerId} />
        </section>
      )}

      {dst.status === "ok" && !dst.state.link && (
        <>
          <section className="card hero online-hero">
            <div>
              <div className="program-label"><Icon name="GraduationCap" size={14} /> DST ONLINE</div>
              <h2>Connect your DST Online account</h2>
              <p>
                DST Online is open to every player. Connect an account (or make one) and your courses and
                progress show up here.
              </p>
              {onProgram && (
                <p style={{ marginTop: 8 }}>
                  The Complete Player Program course unlocks automatically when you connect.
                </p>
              )}
              <div className="row online-actions"><ConnectButton playerId={playerId} /></div>
              {viewer.kind === "staff" && (
                <p className="subtle" style={{ marginTop: 10 }}>
                  You&apos;re signed in as staff. Connecting links whichever DST Online account you sign in to
                  next, so only do this for a family that asked you to.
                </p>
              )}
            </div>
          </section>
          {onProgram && dst.state.outline.length > 0 && (
            <>
              <div className="section-intro">
                <h2>What&apos;s inside The Complete Player Program</h2>
                <p className="subtle">12 weekly lessons in 4 modules. Each one unlocks after the one before it.</p>
              </div>
              <ModuleList outline={dst.state.outline} doneDates={new Map()} nextNumber={null} preview />
            </>
          )}
          <MoreCourses courses={dst.state.courses} connected={false} />
        </>
      )}

      {dst.status === "ok" && dst.state.link && (() => {
        const s = dst.state;
        const link = s.link!;
        const enrolledInProgram = s.courses.some((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
        const last = s.lessons.reduce<string | null>((m, l) => (!m || l.completedAt > m ? l.completedAt : m), null);
        return (
          <>
            <section className="card online-connected">
              <span className="cert-icon"><Icon name="Link" size={18} /></span>
              <div>
                <h3>Connected to DST Online</h3>
                <p className="subtle">{link.email}{dateLabel(link.linkedAt) ? ` · since ${dateLabel(link.linkedAt)}` : ""}</p>
              </div>
            </section>
            <YourCourses courses={s.courses} />
            {enrolledInProgram && (
              <>
                <CourseProgress
                  state={{ ...s, link }}
                  lastActivity={last ? dateLabel(last) : null}
                  doneDates={new Map(s.lessons.map((l) => [l.number, dateLabel(l.completedAt)]))}
                />
              </>
            )}
            <MoreCourses courses={s.courses} connected />
          </>
        );
      })()}
    </div>
  );
}
