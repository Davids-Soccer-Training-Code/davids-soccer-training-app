import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { Icon } from "@/app/ui/program/Icon";
import { PageTop, Pill, SectionHead, shortDate } from "@/app/ui/program/bits";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-15" -> "Dec 15, 2026" with no timezone shift. */
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1] ?? ""} ${d || 0}, ${y}`;
}

export default async function PlayerTrainingPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const { pkg, sessions, reports } = snap;
  const coach = pkg?.coach ?? "Your coach";

  const next = sessions.find((s) => !s.isPast);
  const nextDate = next ? shortDate(next.localDate) : null;
  const pastCount = sessions.filter((s) => s.isPast).length;
  const history = [...sessions].reverse();

  const note = reports
    .filter((r) => r.type === "blurb" && typeof r.content?.text === "string" && r.content.text.trim() !== "")
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const rawText = note?.content?.text;
  const noteText = typeof rawText === "string" ? rawText.trim() : "";
  const paragraphs = noteText ? noteText.split(/\n+/).filter((p) => p.trim()) : [];

  const usage = pkg?.usage;
  const credits = usage
    ? Array.from({ length: usage.total }, (_, i) => {
        const n = i + 1;
        if (n <= usage.completed) return { n, kind: "done" as const };
        if (n <= usage.completed + usage.scheduled) return { n, kind: "next" as const };
        return { n, kind: "" as const };
      })
    : [];

  return (
    <div>
      <PageTop
        title="Private Training"
        sub="Manage session credits, attendance and individual session feedback."
      />

      <div className="stat-row">
        <div className="card metric-card">
          <div className="row">
            <div className="stat-icon green-bg"><Icon name="CircleCheck" /></div>
            <span className="subtle">Completed</span>
          </div>
          <div className="metric">{usage ? `${usage.completed} of ${usage.total}` : String(pastCount)}</div>
          <div className="subtle">Private training sessions</div>
        </div>
        <div className="card metric-card">
          <div className="row">
            <div className="stat-icon blue-bg"><Icon name="CalendarDays" /></div>
            <span className="subtle">Remaining</span>
          </div>
          <div className="metric">{usage ? String(usage.remaining) : "—"}</div>
          <div className="subtle">Available session credits</div>
        </div>
        <div className="card metric-card">
          <div className="row">
            <div className="stat-icon purple-bg"><Icon name="Clock3" /></div>
            <span className="subtle">Next scheduled session</span>
          </div>
          <div className="metric">
            {nextDate ? `${nextDate.mon.charAt(0)}${nextDate.mon.slice(1).toLowerCase()} ${nextDate.day}` : "—"}
          </div>
          <div className="subtle">{next ? `${next.label} · ${next.localTime}` : "—"}</div>
        </div>
      </div>

      {usage && (
        <section className="card" style={{ marginBottom: 15 }}>
          <SectionHead
            title="Session credits"
            sub="Counts every session on your family's package."
          />
          <div className="credits">
            {credits.map((c) => (
              <div key={c.n} className={c.kind ? `credit ${c.kind}` : "credit"}>
                {c.kind === "done" ? <Icon name="Check" size={13} /> : c.n}
              </div>
            ))}
          </div>
          <div className="row spread">
            <span className="subtle">
              {usage.completed} completed · {usage.scheduled} scheduled
            </span>
            <span className="subtle">{usage.remaining} unbooked</span>
          </div>
        </section>
      )}

      <div className="columns">
        <section className="card">
          <SectionHead title="Session history" sub="All past and upcoming private sessions" />
          {history.length === 0 ? (
            <div className="subtle">No sessions yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="session-table">
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Location</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((s) => (
                    <tr key={`${s.source}-${s.sessionId}`}>
                      <td><strong>{s.label}</strong></td>
                      <td>{longDate(s.localDate)}</td>
                      <td>{s.localTime}</td>
                      <td>{s.location || "—"}</td>
                      <td>
                        <Pill tone={s.isPast ? "green" : "blue"}>{s.status}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card session-detail">
          <SectionHead
            title="Latest session feedback"
            sub={note ? longDate(note.date) : undefined}
          />
          {paragraphs.length > 0 ? (
            <>
              <div className="row">
                <div className="stat-icon green-bg"><Icon name="UserRound" /></div>
                <div>
                  <strong style={{ fontSize: 12 }}>{coach}</strong>
                  <div className="subtle">Private training coach</div>
                </div>
              </div>
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </>
          ) : (
            <div className="subtle">Session notes from your coach will show here.</div>
          )}
        </section>
      </div>
    </div>
  );
}
