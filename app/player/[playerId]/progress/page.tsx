import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { Icon } from "@/app/ui/program/Icon";
import { PackageNeeded, PageTop, Pill, SectionHead } from "@/app/ui/program/bits";
import { TestChart } from "@/app/ui/program/TestChart";
import { changeFromBaseline, formatScore } from "@/lib/program/rules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-15" -> "Dec 15, 2026" with no timezone shift. */
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1] ?? ""} ${d || 0}, ${y}`;
}

export default async function PlayerProgressPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const { tests, focus } = snap;
  const coach = snap.pkg?.coach ?? "Your coach";

  const measured = tests.filter((t) => t.results.length > 0);
  const unmeasured = tests.filter((t) => t.results.length === 0);
  const lastDate = measured
    .flatMap((t) => t.results.map((r) => r.date))
    .sort()
    .pop();

  if (!snap.pkg?.config && tests.length === 0) {
    return (
      <div>
        <PageTop title="Testing & Progress" sub="Personalized tests built around your development goals." />
        <PackageNeeded
          icon="ChartNoAxesCombined"
          feature="Testing & progress"
          detail="Your coach sets up to three personalized tests and tracks how your scores improve from your starting point."
          playerId={playerId}
        />
      </div>
    );
  }

  return (
    <div>
      <PageTop
        title="Testing & Progress"
        sub="Personalized tests built around your development goals."
      />

      {tests.length === 0 ? (
        <section className="card">
          <div className="subtle">
            {coach} will set up your personalized tests (up to three).
          </div>
        </section>
      ) : (
        <>
          <div className="chart-grid">
            {measured.map((t) => {
              const first = t.results[0];
              const latest = t.results[t.results.length - 1];
              const change =
                t.results.length > 1
                  ? changeFromBaseline(first.score, latest.score, t.direction, t.unit)
                  : null;
              return (
                <section key={t.id} className="card chart-card">
                  <h2>{t.title}</h2>
                  <div className="big">{formatScore(latest.score, t.unit)}</div>
                  <div className="trend">
                    <Icon name="TrendingUp" size={13} />{" "}
                    {change ? `${change.label} from baseline` : "Baseline recorded"}
                  </div>
                  <TestChart
                    chartId={t.id}
                    points={t.results.map((r) => ({ date: r.date, score: r.score }))}
                    unit={t.unit}
                    direction={t.direction}
                    target={t.target}
                  />
                  <div className="assessment-description">
                    {t.measure}
                    {t.description ? <div className="subtle">{t.description}</div> : null}
                  </div>
                </section>
              );
            })}
            {unmeasured.map((t) => (
              <section key={t.id} className="card chart-card">
                <h2>{t.title}</h2>
                <div className="subtle">Not tested yet</div>
                <div className="assessment-description">
                  {t.measure}
                  {t.description ? <div className="subtle">{t.description}</div> : null}
                </div>
              </section>
            ))}
          </div>

          <section className="card" style={{ marginBottom: 15 }}>
            <SectionHead
              title="Performance testing summary"
              sub={`${lastDate ? `Last measured ${longDate(lastDate)} · ` : ""}${tests.length} test${tests.length === 1 ? "" : "s"} tracked`}
            />
            <div className="table-wrap">
              <table className="session-table test-table">
                <thead>
                  <tr>
                    <th>Test</th>
                    <th>Baseline</th>
                    <th>Latest</th>
                    <th>Improvement</th>
                    <th>Target</th>
                  </tr>
                </thead>
                <tbody>
                  {tests.map((t) => {
                    const first = t.results[0];
                    const latest = t.results[t.results.length - 1];
                    const change =
                      first && latest && t.results.length > 1
                        ? changeFromBaseline(first.score, latest.score, t.direction, t.unit)
                        : null;
                    return (
                      <tr key={t.id}>
                        <td>
                          <span className="test-icon"><Icon name="Target" size={15} /></span>
                          <strong>{t.title}</strong>
                          <div className="subtle">
                            {t.attempts} attempt{t.attempts === 1 ? "" : "s"} · {t.scoring} · {t.direction} is better
                          </div>
                        </td>
                        <td>{first ? formatScore(first.score, t.unit) : "—"}</td>
                        <td>{latest ? formatScore(latest.score, t.unit) : "—"}</td>
                        <td>
                          {change ? (
                            <Pill tone={change.improved ? "green" : "gray"}>{change.label}</Pill>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{t.target != null ? formatScore(t.target, t.unit) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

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
            Focus set by {coach} · Updated {longDate(focus.updatedDate)}
          </div>
        </section>
      )}
    </div>
  );
}
