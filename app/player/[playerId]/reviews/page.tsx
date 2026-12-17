import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor, type ReportRow } from "@/lib/program/data";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, Pill, SectionHead } from "@/app/ui/program/bits";
import { type MilestoneKind } from "@/lib/program/rules";
import { PROGRESS_SKILLS, PROGRESS_SUMMARY_FIELDS, toStringList } from "@/lib/coachingReports";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-15" -> "Dec 15, 2026" with no timezone shift. */
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1] ?? ""} ${d || 0}, ${y}`;
}

const MILESTONES: { type: MilestoneKind; title: string; blurb: string }[] = [
  {
    type: "baseline",
    title: "Initial Development Review",
    blurb: "Your coach records a starting point: early strengths, focus areas and training direction.",
  },
  {
    type: "progress",
    title: "Midterm Development Review",
    blurb:
      "Compare test results to the baseline, identify the biggest areas of development and adjust focus for the rest of the program.",
  },
  {
    type: "final",
    title: "Final Development Review",
    blurb:
      "Complete final testing, review total improvement across the program and discuss individual recommendations for development going forward.",
  },
];

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function paragraphs(v: unknown): string[] {
  return text(v).split(/\r?\n+/).map((p) => p.trim()).filter(Boolean);
}

function Highlight({ title, items, paras }: { title: string; items?: string[]; paras?: string[] }) {
  const list = items ?? [];
  const ps = paras ?? [];
  if (list.length === 0 && ps.length === 0) return null;
  return (
    <div>
      <strong>{title}</strong>
      {ps.map((p, i) => (
        <div key={i}>{p}</div>
      ))}
      {list.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {list.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewBody({ report }: { report: ReportRow }) {
  const c = report.content ?? {};
  if (report.type === "baseline") {
    const read = paragraphs(c.early_coaching_read);
    const strengths = toStringList(c.early_strengths);
    const focus = toStringList(c.early_focus_areas);
    const direction = toStringList(c.starting_direction);
    return (
      <>
        {read.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {(strengths.length > 0 || focus.length > 0) && (
          <div className="review-highlights">
            <Highlight title="Strengths" items={strengths} />
            <Highlight title="Focus areas" items={focus} />
          </div>
        )}
        {direction.length > 0 && (
          <div className="review-highlights" style={{ marginTop: 10 }}>
            <Highlight title="Starting direction" items={direction} />
          </div>
        )}
      </>
    );
  }

  const skills = PROGRESS_SKILLS.map((s) => {
    const area = c[s.key];
    const rec = area && typeof area === "object" && !Array.isArray(area) ? (area as Record<string, unknown>) : {};
    const rating = Number(rec.rating);
    return {
      key: s.key,
      label: s.label,
      rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? rating : null,
      notes: text(rec.notes),
    };
  }).filter((s) => s.rating !== null || s.notes);
  const summaries = PROGRESS_SUMMARY_FIELDS.map((f) => ({ ...f, paras: paragraphs(c[f.key]) })).filter(
    (f) => f.paras.length > 0,
  );

  return (
    <>
      {summaries.length > 0 && (
        <div className="review-highlights">
          {summaries.map((f) => (
            <Highlight key={f.key} title={f.label} paras={f.paras} />
          ))}
        </div>
      )}
      {skills.length > 0 && (
        <div className="review-highlights" style={{ marginTop: 10 }}>
          <div>
            <strong>Skills</strong>
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {skills.map((s) => (
                <li key={s.key}>
                  {s.label}
                  {s.rating !== null ? ` · ${s.rating}/5` : ""}
                  {s.notes ? ` — ${s.notes}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

export default async function PlayerReviewsPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const coach = snap.pkg?.coach ?? "Your coach";

  const newestFirst = [...snap.reports].sort((a, b) => b.date.localeCompare(a.date));
  const planned = snap.pkg?.config?.reviews ?? [];
  const onProgram = Boolean(snap.pkg?.config);
  // The program's milestones (written or still to come), then any other review the coach wrote.
  const items = [
    ...MILESTONES.filter((m) => planned.includes(m.type)).map((m) => ({
      key: m.type as string,
      title: m.title,
      blurb: m.blurb,
      report: newestFirst.find((r) => r.type === m.type),
    })),
    ...newestFirst
      .filter((r) => onProgram && r.type !== "blurb" && !planned.includes(r.type as MilestoneKind))
      .map((r) => ({
        key: r.id,
        title: MILESTONES.find((m) => m.type === r.type)?.title ?? r.title,
        blurb: "",
        report: r as ReportRow | undefined,
      })),
  ];
  const written = planned.filter((t) => newestFirst.some((r) => r.type === t)).length;
  const notes = newestFirst
    .filter((r) => r.type === "blurb")
    .map((r) => ({ id: r.id, date: r.date, paras: paragraphs(r.content?.text) }))
    .filter((n) => n.paras.length > 0);

  return (
    <div>
      <PageTop
        title="Development Reviews"
        sub="A clear record of your progress, coach observations and next steps."
      />

      {onProgram && (
        <>
        <section className="card row spread" style={{ marginBottom: 15 }}>
          <div>
            <h2>Review milestones</h2>
            <div className="subtle">
              {written} of {planned.length} development reviews completed
            </div>
          </div>
          <div className="bar" style={{ width: "36%" }}>
            <span style={{ width: `${planned.length ? (written / planned.length) * 100 : 0}%` }} />
          </div>
          <Pill tone={written === planned.length ? "green" : "blue"}>
            {written === planned.length ? "Complete" : "In progress"}
          </Pill>
        </section>
      <div className="review-timeline">
        {items.map(({ key, title, blurb, report }) => (
          <div key={key} className="review-item">
            <div className={report ? "review-dot" : "review-dot muted"}>
              <Icon name={report ? "Check" : "ClipboardList"} />
            </div>
            <section className="card review-box">
              <div className="row spread">
                <div>
                  <h2>{title}</h2>
                  {report && (
                    <div className="review-meta">
                      {longDate(report.date)} · {coach}
                    </div>
                  )}
                </div>
                {report ? <Pill tone="green">Published</Pill> : <Pill tone="gray">Not written yet</Pill>}
              </div>
              {report ? <ReviewBody report={report} /> : <p>{blurb}</p>}
            </section>
          </div>
        ))}
      </div>
        </>
      )}

      <section className="card" style={{ marginTop: onProgram ? 15 : 0 }}>
        <SectionHead title="Session notes" sub="Feedback from your private training sessions" />
        {notes.length === 0 ? (
          <div className="subtle">Session notes from your coach will show here.</div>
        ) : (
          notes.map((n) => (
            <div key={n.id} style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: 12 }}>{longDate(n.date)}</strong>
              {n.paras.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          ))
        )}
        {!onProgram && (
          <p className="subtle" style={{ marginTop: 12, marginBottom: 0 }}>
            The main development reviews are only available with a 6-week, 12-week or Complete Player
            program.{" "}
            <a
              href="https://www.davidssoccertraining.com/complete-player-program"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "var(--green)", fontWeight: 650 }}
            >
              See the programs
            </a>
          </p>
        )}
      </section>
    </div>
  );
}
