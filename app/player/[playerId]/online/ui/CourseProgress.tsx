import type { CSSProperties } from "react";

import type { DstOutlineLesson, DstState } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";

type LessonStatus = "done" | "next" | "locked" | "preview";

type Module = { number: number; title: string; lessons: DstOutlineLesson[] };

function groupModules(outline: DstOutlineLesson[]): Module[] {
  const byNumber = new Map<number, Module>();
  for (const l of outline) {
    const m = byNumber.get(l.module) ?? { number: l.module, title: l.moduleTitle, lessons: [] };
    m.lessons.push(l);
    byNumber.set(l.module, m);
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

function ExternalLesson({ href, className, children, label }: { href: string | null; className: string; children: React.ReactNode; label: string }) {
  if (!href) return <div className={className} aria-label={label}>{children}</div>;
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
      {children}
    </a>
  );
}

function LessonCard({ lesson, status, doneLabel }: { lesson: DstOutlineLesson; status: LessonStatus; doneLabel?: string }) {
  const pill =
    status === "done" ? (
      <span className="pill green"><Icon name="Check" size={11} /> Done{doneLabel ? ` · ${doneLabel}` : ""}</span>
    ) : status === "next" ? (
      <span className="pill teal"><span className="dot" /> Up next</span>
    ) : status === "locked" ? (
      <span className="pill gray">Locked</span>
    ) : null;
  const clickable = status === "done" || status === "next";
  const label =
    status === "done"
      ? `Lesson ${lesson.number}, ${lesson.title}, done${doneLabel ? ` ${doneLabel}` : ""}`
      : status === "next"
        ? `Lesson ${lesson.number}, ${lesson.title}, up next`
        : `Lesson ${lesson.number}, ${lesson.title}`;
  return (
    <ExternalLesson href={clickable ? lesson.url : null} className={`lesson-card ${status}`} label={label}>
      <div className="lesson-card-top">
        <span className="lesson-num">{status === "done" ? <Icon name="Check" size={14} /> : lesson.number}</span>
        {pill}
      </div>
      <div className="lesson-week">Week {lesson.number}</div>
      <h4>{lesson.title}</h4>
      <p>{lesson.objective}</p>
    </ExternalLesson>
  );
}

/** The 12 lessons grouped by module. `preview` shows the outline with no progress (before connecting). */
export function ModuleList({
  outline,
  doneDates,
  nextNumber,
  preview = false,
}: {
  outline: DstOutlineLesson[];
  doneDates: Map<number, string>;
  nextNumber: number | null;
  preview?: boolean;
}) {
  return (
    <div className="modules">
      {groupModules(outline).map((m) => {
        const doneCount = m.lessons.filter((l) => doneDates.has(l.number)).length;
        const pct = m.lessons.length ? Math.round((doneCount / m.lessons.length) * 100) : 0;
        const current = !preview && m.lessons.some((l) => l.number === nextNumber);
        return (
          <section key={m.number} className={`card module${current ? " current" : ""}`}>
            <div className="module-head">
              <div>
                <div className="module-label">Module {m.number}</div>
                <h3>{m.title}</h3>
              </div>
              {!preview && (
                <div className="module-progress">
                  <span className="subtle">{doneCount} of {m.lessons.length} done</span>
                  <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
                </div>
              )}
            </div>
            <div className="lesson-grid">
              {m.lessons.map((l) => {
                const status: LessonStatus = preview
                  ? "preview"
                  : doneDates.has(l.number)
                    ? "done"
                    : l.number === nextNumber
                      ? "next"
                      : "locked";
                return <LessonCard key={l.number} lesson={l} status={status} doneLabel={doneDates.get(l.number)} />;
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Connected view: progress header, up-next lesson, modules, certificate. */
export function CourseProgress({
  state,
  since,
  lastActivity,
  doneDates,
}: {
  state: DstState & { link: NonNullable<DstState["link"]> };
  since: string;
  lastActivity: string | null;
  doneDates: Map<number, string>;
}) {
  const total = state.course.totalLessons;
  const doneCount = state.lessons.length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  const nextNumber = state.nextLesson?.number ?? null;
  const next = nextNumber ? state.outline.find((l) => l.number === nextNumber) ?? null : null;
  const allDone = doneCount >= total;
  const nextHref = next?.url ?? state.course.url;

  return (
    <>
      <section className="card hero online-hero">
        <div>
          <div className="program-label"><Icon name="GraduationCap" size={14} /> DST ONLINE · CONNECTED</div>
          <h2>{state.course.title}</h2>
          <p>
            Connected to {state.link.email}
            {since ? ` · since ${since}` : ""}
            {lastActivity ? ` · last activity ${lastActivity}` : ""}
          </p>
          <div className="row online-actions">
            {!allDone && nextNumber && !next && (
              <a className="btn primary" href={nextHref} target="_blank" rel="noopener noreferrer">
                {doneCount === 0 ? "Start" : "Continue"} lesson {nextNumber} <Icon name="ArrowUpRight" size={14} />
              </a>
            )}
            <a className="btn" href={state.course.url} target="_blank" rel="noopener noreferrer">
              Open course <Icon name="ArrowUpRight" size={14} />
            </a>
          </div>
        </div>
        <div className="hero-count">
          <div className="ring" style={{ "--p": `${pct}%` } as CSSProperties}>
            <div className="ring-inner"><div>{pct}%<small>complete</small></div></div>
          </div>
          <div>
            <strong>{doneCount} / {total}</strong>
            <small>lessons done</small>
          </div>
        </div>
      </section>

      {next && !allDone && (
        <section className="card up-next">
          <div className="up-next-body">
            <span className="pill teal"><span className="dot" /> Up next · Module {next.module} · {next.moduleTitle}</span>
            <h3>Lesson {next.number}: {next.title}</h3>
            <p>{next.objective}</p>
          </div>
          {next.url && (
            <a className="btn primary" href={next.url} target="_blank" rel="noopener noreferrer">
              {doneCount === 0 ? "Start" : "Go to"} lesson {next.number} <Icon name="ArrowUpRight" size={14} />
            </a>
          )}
        </section>
      )}

      {state.outline.length > 0 && (
        <ModuleList outline={state.outline} doneDates={doneDates} nextNumber={nextNumber} />
      )}

      <section className={`card certificate-card${state.certificate ? " earned" : ""}`}>
        <span className="cert-icon"><Icon name="GraduationCap" size={20} /></span>
        <div className="cert-body">
          <h3>{state.certificate ? "Certificate earned" : "Course certificate"}</h3>
          <p className="subtle">
            {state.certificate
              ? `Serial ${state.certificate.serial}`
              : `Finish all ${total} lessons to earn the Complete Player certificate.`}
          </p>
        </div>
        {state.certificate && (
          <a className="btn" href={state.certificate.url} target="_blank" rel="noopener noreferrer">
            View certificate <Icon name="ArrowUpRight" size={14} />
          </a>
        )}
      </section>
    </>
  );
}
