import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ChevronRight, AlertCircle } from "lucide-react";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { PROGRAM_SLUG } from "@/lib/dstOnlineParse";
import { loadDstFor, withOnlineEvents } from "@/lib/program/dst";
import { changeFromBaseline, formatScore, type MilestoneKind } from "@/lib/program/rules";
import { Calendar } from "@/app/ui/program/Calendar";
import { Icon } from "@/app/ui/program/Icon";
import { EventRow, PageTop, SectionHead, Stat, Ring } from "@/app/ui/program/bits";

function formatDate(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

const NEXT_LABEL: Record<MilestoneKind, string> = {
  baseline: "Initial review next",
  progress: "Midterm review next",
  final: "Final review next",
};

export default async function PlayerDashboardPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);

  const snap = await loadProgramFor(player);
  const dst = await loadDstFor(player, snap.pkg?.packageType);
  const { pkg, sessions, tests, reports, focus, filmUsed, filmAllowance } = snap;
  const events = withOnlineEvents(snap.events, dst);
  const today = snap.todayLocal;

  const missingFields = [
    player.dominantFoot,
    player.shirtSize,
    player.location,
    player.birthdate,
  ].filter((v) => !v).length;

  const base = `/player/${playerId}`;
  const firstName = player.name.split(" ")[0];
  const coach = pkg?.coach ?? "Your coach";

  const remainingCount = pkg ? Math.max(0, pkg.usage.total - pkg.usage.completed) : 0;
  const remainingLabel = `${remainingCount} ${remainingCount === 1 ? "session" : "sessions"} remaining`;

  const pastSessions = sessions.filter((x) => x.isPast);
  const lastSession = pastSessions.map((x) => x.localDate).sort().at(-1) ?? null;

  const milestones = pkg?.config?.reviews ?? [];
  const written = new Set<string>(reports.map((r) => r.type));
  const reviewsDone = milestones.filter((m) => written.has(m)).length;
  const nextMilestone = milestones.find((m) => !written.has(m));
  const reviewCaption = nextMilestone ? NEXT_LABEL[nextMilestone] : "All reviews written";

  const upcoming = events
    .filter((e) => e.status === "Scheduled")
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);
  const activity = events
    .filter((e) => e.status !== "Scheduled")
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);

  const testCards = tests.map((t) => {
    const results = [...t.results].sort((a, b) => a.date.localeCompare(b.date));
    const first = results[0];
    const latest = results[results.length - 1];
    if (!first || !latest) return { t, empty: true as const };
    const change = changeFromBaseline(first.score, latest.score, t.direction, t.unit);
    let bar: number;
    if (t.target !== null && t.target !== first.score) {
      bar = ((latest.score - first.score) / (t.target - first.score)) * 100;
    } else {
      bar = change.improved ? 100 : 50;
    }
    bar = Math.max(0, Math.min(100, bar));
    return { t, empty: false as const, first, latest, change, bar };
  });

  return (
    <div>
      <PageTop
        title={`Hey, ${firstName}!`}
        sub={pkg?.config ? `Here is your ${pkg.config.name}.` : "Here\u2019s where you stand today."}
        actions={
          <Link className="btn" href={`${base}/calendar`}>
            <Icon name="CalendarDays" size={15} />
            <span>View calendar</span>
          </Link>
        }
      />

      {/* Profile incomplete banner */}
      {missingFields > 0 && (
        <Link
          href={`${base}/settings`}
          className="group mb-4 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 transition hover:border-amber-300 hover:bg-amber-100"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="flex-1">
            <span className="text-sm font-semibold text-amber-800">
              Profile incomplete —{" "}
              {missingFields === 1 ? "1 field" : `${missingFields} fields`} missing.{" "}
            </span>
            <span className="text-sm text-amber-700">Finish it in Settings.</span>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-amber-400 transition group-hover:translate-x-0.5 group-hover:text-amber-600" />
        </Link>
      )}

      {/* Hero */}
      {pkg ? (
        <div className="card hero">
          <div>
            <div className="program-label">
              <Icon name="CircleCheck" size={15} />
              {pkg.config ? "ACTIVE PROGRAM" : "ACTIVE PACKAGE"}
            </div>
            <h2>{pkg.config ? pkg.config.name : "Private training package"}</h2>
            <p>
              {coach} · {remainingCount} private {remainingCount === 1 ? "session" : "sessions"} remaining
            </p>
          </div>
          <div className="hero-count">
            <Ring done={pkg.usage.completed} total={pkg.usage.total} />
            <div>
              <strong>{pkg.usage.completed} completed</strong>
              <small>{remainingLabel}</small>
            </div>
          </div>
        </div>
      ) : (
        <div className="card hero">
          <div>
            <h2>No active program</h2>
            <p>When you start a 6- or 12-week program it will show here.</p>
          </div>
        </div>
      )}

      {/* Stats */}
      {(() => {
        const onProgram = Boolean(pkg?.config);
        const cards: ReactNode[] = [
          pkg ? (
            <Stat
              key="training"
              icon={<Icon name="CalendarCheck" />}
              tone="green"
              label="Private training"
              value={`${pkg.usage.completed} / ${pkg.usage.total}`}
              percent={pkg.usage.total > 0 ? (pkg.usage.completed / pkg.usage.total) * 100 : 0}
              caption={remainingLabel}
            />
          ) : (
            <Stat
              key="training"
              icon={<Icon name="CalendarCheck" />}
              tone="green"
              label="Private training"
              value={String(pastSessions.length)}
              percent={0}
              caption="sessions completed"
            />
          ),
        ];
        if (onProgram || tests.length > 0) {
          cards.push(
            <Stat
              key="tests"
              icon={<Icon name="ChartNoAxesCombined" />}
              tone="blue"
              label="Performance tests"
              value={String(tests.length)}
              percent={onProgram ? (tests.length >= 3 ? 100 : (tests.length / 3) * 100) : 0}
              caption={`${tests.length} personalized ${tests.length === 1 ? "test" : "tests"} tracked`}
            />,
          );
        }
        if (onProgram) {
          cards.push(
            <Stat
              key="reviews"
              icon={<Icon name="ClipboardList" />}
              tone="purple"
              label="Development reviews"
              value={`${reviewsDone} / ${milestones.length}`}
              percent={milestones.length ? (reviewsDone / milestones.length) * 100 : 0}
              caption={reviewCaption}
            />,
          );
        }
        if (!onProgram) {
          const notesCount = reports.filter((r) => r.type === "blurb").length;
          cards.push(
            <Stat
              key="notes"
              icon={<Icon name="ClipboardList" />}
              tone="purple"
              label="Session notes"
              value={String(notesCount)}
              percent={0}
              caption={notesCount === 1 ? "note from your coach" : "notes from your coach"}
            />,
          );
        }
        cards.push(
          filmAllowance > 0 ? (
            <Stat
              key="film"
              icon={<Icon name="Video" />}
              tone="orange"
              label="Film analysis"
              value={`${filmUsed} / ${filmAllowance}`}
              percent={(filmUsed / filmAllowance) * 100}
              caption={`${Math.max(0, filmAllowance - filmUsed)} review${filmAllowance - filmUsed === 1 ? "" : "s"} remaining`}
            />
          ) : (
            <Stat
              key="film"
              icon={<Icon name="Video" />}
              tone="orange"
              label="Last session"
              value={lastSession ? formatDate(lastSession) : "\u2014"}
              percent={0}
              caption={lastSession ? "Most recent private session" : "No sessions yet"}
            />
          ),
        );
        return (
          <div className="stats" style={{ "--cols": cards.length } as CSSProperties}>
            {cards}
          </div>
        );
      })()}

      <div className="columns">
        <div>
          <section className="card calendar-card">
            <SectionHead
              title="Development calendar"
              sub="Training, testing and coach feedback in one place"
              action={
                <Link className="btn ghost" href={`${base}/calendar`}>
                  Full calendar
                </Link>
              }
            />
            <Calendar events={events} today={today} />
          </section>

          {(pkg?.config || tests.length > 0) && (
          <section className="card progress-card">
            <SectionHead
              title="Personalized performance tests"
              sub="Compare your latest results to your starting point"
              action={
                <Link className="btn ghost" href={`${base}/progress`}>
                  My progress
                </Link>
              }
            />
            {tests.length === 0 ? (
              <div className="subtle">
                {coach} will set up your three personalized tests.
              </div>
            ) : (
              <div className="test-overview">
                {testCards.map((c) =>
                  c.empty ? (
                    <div className="test-mini" key={c.t.id}>
                      <div className="name">{c.t.title}</div>
                      <div className="subtle">No results yet</div>
                    </div>
                  ) : (
                    <div className="test-mini" key={c.t.id}>
                      <div className="name">{c.t.title}</div>
                      <div className="row spread">
                        <div className="test-val">{formatScore(c.latest.score, c.t.unit)}</div>
                        <span className="delta">
                          {c.change.improved === null ? null : (
                            <Icon name={c.change.improved ? "TrendingUp" : "TrendingDown"} size={13} />
                          )}{" "}
                          {c.change.label}
                        </span>
                      </div>
                      <div className="bar">
                        <span style={{ width: `${c.bar}%` }} />
                      </div>
                      <div className="subtle">Baseline {formatScore(c.first.score, c.t.unit)}</div>
                    </div>
                  ),
                )}
              </div>
            )}
          </section>
          )}
        </div>

        <div className="stack">
          <section className="card">
            <SectionHead title="Coming up next" sub="Your next scheduled activities" />
            {upcoming.length === 0 ? (
              <div className="subtle">Nothing scheduled yet.</div>
            ) : (
              upcoming.map((e) => <EventRow key={e.id} e={e} />)
            )}
          </section>

          {focus && (
            <section className="card focus">
              <div className="row">
                <Icon name="Target" />
                <h2>Current development focus</h2>
              </div>
              <p>
                <strong>{focus.text}</strong>
              </p>
              <div className="subtle">
                Focus set by {coach} · Updated {formatDate(focus.updatedDate)}
              </div>
            </section>
          )}

          <section className="card">
            <SectionHead title="Latest coach activity" sub="Recent updates to your program" />
            {activity.length === 0 ? (
              <div className="subtle">No activity yet.</div>
            ) : (
              activity.map((e) => <EventRow key={e.id} e={e} />)
            )}
          </section>

          <section className="card online-card">
            <SectionHead title="DST Online" sub="At-home lessons and drills" />
            {dst.status === "unreachable" ? (
              <p className="subtle">Couldn&apos;t reach DST Online right now.</p>
            ) : dst.state.link ? (
              <>
                <p className="subtle" style={{ marginBottom: 9 }}>
                  {(() => {
                    const active = dst.state.courses.filter((c) => c.status === "active").length;
                    const program = dst.state.courses.find((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
                    const parts = [`Connected · ${active} active ${active === 1 ? "course" : "courses"}`];
                    if (program)
                      parts.push(
                        `Complete Player: lesson ${dst.state.lessons.length} of ${dst.state.course.totalLessons}` +
                          (dst.state.nextLesson ? ` · Next: ${dst.state.nextLesson.title}` : " · All lessons done"),
                      );
                    return parts.join(" · ");
                  })()}
                </p>
                <Link className="btn ghost" href={`${base}/online`}>
                  Open DST Online <Icon name="ArrowUpRight" size={14} />
                </Link>
              </>
            ) : (
              <Link className="btn ghost" href={`${base}/online`}>
                Connect DST Online <Icon name="ArrowUpRight" size={14} />
              </Link>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
