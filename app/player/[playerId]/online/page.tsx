import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { loadDstFor } from "@/lib/program/dst";
import { arizonaDate } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, SectionHead, shortDate } from "@/app/ui/program/bits";
import { CodeCard, CheckConnectionButton } from "./ui/CodeCard";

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
        <CodeCard code={dst.state.code} baseUrl={baseUrl} playerId={playerId} />
      )}

      {dst.status === "ok" && dst.state.link && (() => {
        const s = dst.state;
        const link = dst.state.link;
        const total = s.course.totalLessons;
        const done = new Map(s.lessons.map((l) => [l.number, l]));
        const nextNumber = s.nextLesson?.number ?? null;
        const since = dateLabel(link.linkedAt);
        const last = s.lessons.reduce<string | null>(
          (m, l) => (!m || l.completedAt > m ? l.completedAt : m),
          null,
        );
        return (
          <>
            <section className="card" style={{ marginBottom: 15 }}>
              <SectionHead
                title={s.course.title}
                sub={`Connected to ${link.email}${since ? ` · since ${since}` : ""}`}
                action={
                  <a className="btn" href={s.course.url} target="_blank" rel="noopener noreferrer">
                    Open course <Icon name="ArrowUpRight" size={14} />
                  </a>
                }
              />
              <div className="credits" role="list">
                {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
                  const l = done.get(n);
                  const kind = l ? "done" : n === nextNumber ? "next" : "";
                  const label = l
                    ? `Lesson ${n}, done ${dateLabel(l.completedAt)}`
                    : n === nextNumber
                      ? `Lesson ${n}, up next`
                      : `Lesson ${n}`;
                  return (
                    <div
                      key={n}
                      role="listitem"
                      className={kind ? `credit ${kind}` : "credit"}
                      title={l ? `Completed ${dateLabel(l.completedAt)}` : undefined}
                      aria-label={label}
                    >
                      {l ? <Icon name="Check" size={13} /> : n}
                    </div>
                  );
                })}
              </div>
              <div className="row spread">
                <span className="subtle">
                  {s.nextLesson
                    ? `Next: Lesson ${s.nextLesson.number} — ${s.nextLesson.title}`
                    : s.lessons.length >= total
                      ? `All ${total} lessons done`
                      : null}
                </span>
                <span className="subtle">
                  {s.lessons.length} of {total} done{last ? ` · Last activity ${dateLabel(last)}` : ""}
                </span>
              </div>
            </section>

            {s.certificate && (
              <section className="card">
                <SectionHead
                  title="Certificate"
                  sub={`Issued ${dateLabel(s.certificate.issuedAt)} · ${s.certificate.serial}`}
                  action={
                    <a className="btn" href={s.certificate.url} target="_blank" rel="noopener noreferrer">
                      <Icon name="GraduationCap" size={14} /> View certificate
                    </a>
                  }
                />
              </section>
            )}
          </>
        );
      })()}
    </div>
  );
}
