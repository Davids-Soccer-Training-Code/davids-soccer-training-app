"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Pill, SectionHead } from "@/app/ui/program/bits";
import { Icon } from "@/app/ui/program/Icon";
import { TestChart } from "@/app/ui/program/TestChart";
import type { CustomTest, TestResult } from "@/lib/program/data";
import {
  changeFromBaseline,
  formatScore,
  scoreAttempts,
  type Direction,
  type Scoring,
} from "@/lib/program/rules";

import { adminFetch } from "./adminFetch";
import { AiAssistPanel } from "@/app/admin/ui/ai/AiAssistPanel";
import { useAiAssist } from "@/app/admin/ui/ai/useAiAssist";
import type { AiFields } from "@/lib/aiAssist/schemas";

const MAX_TESTS = 3;
const UNITS = ["%", "s", "reps", "yds", "m", "mph", "pts"];
const OTHER = "__other";

const SCORING_LABEL: Record<Scoring, string> = { best: "Best", average: "Average", total: "Total" };
const SCORING_HINT: Record<Scoring, string> = {
  best: "Best = the single best attempt",
  average: "Average = the mean of all attempts",
  total: "Total = all attempts added together",
};

function specLine(t: CustomTest) {
  const unit = t.unit ? ` · ${t.unit}` : "";
  return `${t.attempts} attempt${t.attempts === 1 ? "" : "s"} · ${SCORING_LABEL[t.scoring].toLowerCase()} score · ${t.direction} is better${unit}${t.target != null ? ` · target ${formatScore(t.target, t.unit)}` : ""}`;
}

type Panel =
  | { kind: "new-test" }
  | { kind: "edit-test"; testId: string }
  | { kind: "new-result"; testId: string }
  | { kind: "edit-result"; testId: string; result: TestResult }
  | null;

export function TestsTab({
  playerId,
  tests,
  todayLocal,
}: {
  playerId: string;
  tests: CustomTest[];
  todayLocal: string;
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const full = tests.length >= MAX_TESTS;

  function done() {
    setPanel(null);
    router.refresh();
  }

  async function remove(id: string, url: string, question: string) {
    if (!window.confirm(question)) return;
    setBusyId(id);
    setRowError(null);
    try {
      await adminFetch(url, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setRowError({ id, message: err instanceof Error ? err.message : "Could not delete." });
    } finally {
      setBusyId(null);
    }
  }

  const base = `/api/admin/players/${playerId}/custom-tests`;

  return (
    <div className="stack">
      <section className="card">
        <SectionHead
          title={`${tests.length} of ${MAX_TESTS} tests`}
          sub="Up to three personalized tests. Results show on the player's Progress page."
          action={
            <button
              type="button"
              className="btn primary"
              disabled={full || panel?.kind === "new-test"}
              title={full ? "Retire a test to add another" : undefined}
              onClick={() => setPanel({ kind: "new-test" })}
            >
              <Icon name="Plus" size={15} /> New test
            </button>
          }
        />
        {full ? <div className="hint">Retire a test to add another.</div> : null}
        {tests.length === 0 && panel?.kind !== "new-test" ? (
          <div className="subtle">No tests yet. Add the first one to start tracking progress.</div>
        ) : null}
        {panel?.kind === "new-test" && (
          <TestForm
            playerId={playerId}
            url={base}
            method="POST"
            existing={null}
            onCancel={() => setPanel(null)}
            onDone={done}
          />
        )}
      </section>

      {tests.map((t) => {
        const first = t.results[0];
        const latest = t.results[t.results.length - 1];
        const change =
          first && latest && t.results.length > 1
            ? changeFromBaseline(first.score, latest.score, t.direction, t.unit)
            : null;
        const editingTest = panel?.kind === "edit-test" && panel.testId === t.id;
        const resultPanel =
          (panel?.kind === "new-result" || panel?.kind === "edit-result") && panel.testId === t.id ? panel : null;
        const testUrl = `${base}/${t.id}`;
        return (
          <section key={t.id} className="card">
            <div className="row spread" style={{ alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}>
                <h2>{t.title}</h2>
                <div className="subtle" style={{ marginTop: 3 }}>{t.measure}</div>
                <div className="hint" style={{ marginTop: 3 }}>{specLine(t)}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn small"
                  disabled={editingTest}
                  onClick={() => setPanel({ kind: "edit-test", testId: t.id })}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busyId === t.id}
                  onClick={() => remove(t.id, testUrl, "Retire this test? Its results stay in history.")}
                >
                  {busyId === t.id ? "Retiring…" : "Retire"}
                </button>
              </div>
            </div>

            {rowError?.id === t.id && (
              <div className="form-error" role="alert">{rowError.message}</div>
            )}

            {editingTest && (
              <TestForm
                playerId={playerId}
                url={testUrl}
                method="PATCH"
                existing={t}
                onCancel={() => setPanel(null)}
                onDone={done}
              />
            )}

            <div className="row wrap" style={{ marginTop: 14, alignItems: "flex-end", gap: 18 }}>
              <div>
                <div className="stat-label">Latest</div>
                <div className="score-preview">{latest ? formatScore(latest.score, t.unit) : "—"}</div>
              </div>
              {change ? (
                <Pill tone={change.improved ? "green" : "gray"}>{change.label} from baseline</Pill>
              ) : latest ? (
                <Pill tone="gray">Baseline recorded</Pill>
              ) : (
                <Pill tone="gray">Not tested yet</Pill>
              )}
              <div style={{ marginLeft: "auto" }}>
                <button
                  type="button"
                  className="btn primary"
                  disabled={resultPanel?.kind === "new-result"}
                  onClick={() => setPanel({ kind: "new-result", testId: t.id })}
                >
                  <Icon name="Plus" size={15} /> Record result
                </button>
              </div>
            </div>

            {resultPanel && (
              <ResultForm
                playerId={playerId}
                key={resultPanel.kind === "edit-result" ? resultPanel.result.id : "new"}
                test={t}
                url={
                  resultPanel.kind === "edit-result"
                    ? `${testUrl}/results/${resultPanel.result.id}`
                    : `${testUrl}/results`
                }
                method={resultPanel.kind === "edit-result" ? "PATCH" : "POST"}
                existing={resultPanel.kind === "edit-result" ? resultPanel.result : null}
                todayLocal={todayLocal}
                onCancel={() => setPanel(null)}
                onDone={done}
              />
            )}

            {t.results.length > 1 && (
              <div style={{ marginTop: 14 }}>
                <TestChart
                  chartId={`admin-${t.id}`}
                  points={t.results.map((r) => ({ date: r.date, score: r.score }))}
                  unit={t.unit}
                  direction={t.direction}
                  target={t.target}
                />
              </div>
            )}

            {t.results.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table className="session-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Attempts</th>
                      <th>Score</th>
                      <th>Notes</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {t.results
                      .slice()
                      .reverse()
                      .map((r) => (
                        <tr key={r.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{r.date}</td>
                          <td>{r.values.join(", ")}</td>
                          <td>
                            <strong>{formatScore(r.score, t.unit)}</strong>
                          </td>
                          <td className="subtle">{r.notes ?? ""}</td>
                          <td>
                            <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                              <button
                                type="button"
                                className="btn small"
                                onClick={() => setPanel({ kind: "edit-result", testId: t.id, result: r })}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn small danger"
                                disabled={busyId === r.id}
                                onClick={() =>
                                  remove(r.id, `${testUrl}/results/${r.id}`, `Delete the ${r.date} result? This can't be undone.`)
                                }
                              >
                                {busyId === r.id ? "Deleting…" : "Delete"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {rowError && t.results.some((r) => r.id === rowError.id) && (
                  <div className="form-error" role="alert">{rowError.message}</div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function TestForm({
  playerId,
  url,
  method,
  existing,
  onCancel,
  onDone,
}: {
  playerId: string;
  url: string;
  method: "POST" | "PATCH";
  existing: CustomTest | null;
  onCancel: () => void;
  onDone: () => void;
}) {
  const knownUnit = existing ? UNITS.includes(existing.unit) : true;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [measure, setMeasure] = useState(existing?.measure ?? "");
  const [unitChoice, setUnitChoice] = useState(existing ? (knownUnit ? existing.unit : OTHER) : UNITS[0]);
  const [unitOther, setUnitOther] = useState(existing && !knownUnit ? existing.unit : "");
  const [attempts, setAttempts] = useState(String(existing?.attempts ?? 3));
  const [scoring, setScoring] = useState<Scoring>(existing?.scoring ?? "best");
  const [direction, setDirection] = useState<Direction>(existing?.direction ?? "higher");
  const [target, setTarget] = useState(existing?.target != null ? String(existing.target) : "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stored scores were computed with these, so they can't change once results exist.
  const locked = Boolean(existing && existing.results.length > 0);
  const idp = existing ? `t-${existing.id}` : "t-new";

  // AI fills a new test only. Editing a test's setup stays manual: results are
  // tied to its attempt count and scoring.
  const ai = useAiAssist({
    playerId,
    target: { form: "test" },
    getCurrent: (): AiFields => ({
      title,
      measure,
      unit: (unitChoice === OTHER ? unitOther : unitChoice).trim(),
      attempts: attempts.trim() === "" ? null : Number(attempts),
      scoring,
      direction,
      target: target.trim() === "" ? null : Number(target),
      description,
    }),
    apply: (f) => {
      setTitle(String(f.title ?? ""));
      setMeasure(String(f.measure ?? ""));
      const unit = String(f.unit ?? "");
      if (UNITS.includes(unit)) setUnitChoice(unit);
      else if (unit) { setUnitChoice(OTHER); setUnitOther(unit); }
      setAttempts(f.attempts == null || !Number.isFinite(Number(f.attempts)) ? "" : String(f.attempts));
      if (f.scoring === "best" || f.scoring === "average" || f.scoring === "total") setScoring(f.scoring);
      if (f.direction === "higher" || f.direction === "lower") setDirection(f.direction);
      setTarget(f.target == null || !Number.isFinite(Number(f.target)) ? "" : String(f.target));
      setDescription(String(f.description ?? ""));
    },
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const unit = (unitChoice === OTHER ? unitOther : unitChoice).trim();
    const n = Number(attempts);
    if (!title.trim()) return setError("Give the test a title.");
    if (!measure.trim()) return setError("Say what is being measured.");
    if (!unit) return setError("Pick or type a unit.");
    if (!Number.isInteger(n) || n < 1 || n > 20) return setError("Attempts must be a whole number from 1 to 20.");
    if (target.trim() && !Number.isFinite(Number(target))) return setError("Target must be a number.");
    setBusy(true);
    setError(null);
    try {
      await adminFetch(url, {
        method,
        body: JSON.stringify({
          title,
          measure,
          unit,
          attempts: n,
          scoring,
          direction,
          target: target.trim() === "" ? null : Number(target),
          description,
        }),
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the test.");
      setBusy(false);
    }
  }

  const formEl = (
    <form className="inset" onSubmit={submit}>
      <h2 style={{ fontSize: 14, marginBottom: 12 }}>{existing ? "Edit test" : "New test"}</h2>
      <div className="form-grid">
        <div className={`field${ai.hl("title")}`}>
          <label className="field-label" htmlFor={`${idp}-title`}>Title</label>
          <input
            id={`${idp}-title`} className="input" maxLength={80} value={title}
            onChange={(e) => { setTitle(e.target.value); ai.touch("title"); }}
            placeholder="e.g. Weak-foot passing" disabled={busy || ai.busy} required
          />
        </div>
        <div className={`field${ai.hl("measure")}`}>
          <label className="field-label" htmlFor={`${idp}-measure`}>What&apos;s measured</label>
          <input
            id={`${idp}-measure`} className="input" maxLength={160} value={measure}
            onChange={(e) => { setMeasure(e.target.value); ai.touch("measure"); }}
            placeholder="e.g. Passes through the gate out of 10" disabled={busy || ai.busy} required
          />
        </div>
        <div className={`field${ai.hl("unit")}`}>
          <label className="field-label" htmlFor={`${idp}-unit`}>Unit</label>
          <select
            id={`${idp}-unit`} className="input" value={unitChoice}
            onChange={(e) => { setUnitChoice(e.target.value); ai.touch("unit"); }} disabled={busy || ai.busy}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
            <option value={OTHER}>Other…</option>
          </select>
          {unitChoice === OTHER && (
            <input
              className="input" aria-label="Custom unit" maxLength={16} value={unitOther}
              onChange={(e) => { setUnitOther(e.target.value); ai.touch("unit"); }}
              placeholder="e.g. touches" disabled={busy || ai.busy} required
            />
          )}
        </div>
        <div className={`field${ai.hl("attempts")}`}>
          <label className="field-label" htmlFor={`${idp}-attempts`}>Attempts per test day</label>
          <input
            id={`${idp}-attempts`} className="input" type="number" inputMode="numeric" min={1} max={20} step={1}
            value={attempts} onChange={(e) => { setAttempts(e.target.value); ai.touch("attempts"); }}
            disabled={busy || locked || ai.busy} required
          />
          {locked ? <span className="hint">Locked once results are recorded. Retire and re-create the test to change it.</span> : null}
        </div>
        <div className={`field${ai.hl("scoring")}`}>
          <span className="field-label">Scoring</span>
          <Segmented
            label="Scoring" value={scoring} onChange={(v) => { setScoring(v); ai.touch("scoring"); }}
            disabled={busy || locked || ai.busy}
            options={[
              { value: "best", label: "Best" },
              { value: "average", label: "Average" },
              { value: "total", label: "Total" },
            ]}
          />
          <span className="hint">{SCORING_HINT[scoring]}</span>
          {locked ? <span className="hint">Locked once results are recorded. Retire and re-create the test to change it.</span> : null}
        </div>
        <div className={`field${ai.hl("direction")}`}>
          <span className="field-label">Direction</span>
          <Segmented
            label="Direction" value={direction} onChange={(v) => { setDirection(v); ai.touch("direction"); }}
            disabled={busy || locked || ai.busy}
            options={[
              { value: "higher", label: "Higher is better" },
              { value: "lower", label: "Lower is better" },
            ]}
          />
          {locked ? <span className="hint">Locked once results are recorded. Retire and re-create the test to change it.</span> : null}
        </div>
        <div className={`field${ai.hl("target")}`}>
          <label className="field-label" htmlFor={`${idp}-target`}>Target (optional)</label>
          <input
            id={`${idp}-target`} className="input" type="number" inputMode="decimal" step="any"
            value={target} onChange={(e) => { setTarget(e.target.value); ai.touch("target"); }} disabled={busy || ai.busy}
          />
        </div>
        <div className={`field full${ai.hl("description")}`}>
          <label className="field-label" htmlFor={`${idp}-desc`}>Description / how to run it</label>
          <textarea
            id={`${idp}-desc`} className="input" maxLength={1000} value={description}
            onChange={(e) => { setDescription(e.target.value); ai.touch("description"); }}
            placeholder="Setup, distances, what counts as a success…" disabled={busy || ai.busy}
          />
        </div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="form-actions">
        <button className="btn" type="button" onClick={onCancel} disabled={busy || ai.busy}>Cancel</button>
        <button className="btn primary" type="submit" disabled={busy || ai.busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Create test"}
        </button>
      </div>
    </form>
  );
  if (existing) return formEl;
  return (
    <AiAssistPanel ai={ai} placeholder='e.g. "Left-foot passing through a 2-yard gate from 10 yards, 10 tries, goal is 8."'>
      {formEl}
    </AiAssistPanel>
  );
}

function ResultForm({
  playerId,
  test,
  url,
  method,
  existing,
  todayLocal,
  onCancel,
  onDone,
}: {
  playerId: string;
  test: CustomTest;
  url: string;
  method: "POST" | "PATCH";
  existing: TestResult | null;
  todayLocal: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [date, setDate] = useState(existing?.date ?? todayLocal);
  const [values, setValues] = useState<string[]>(() =>
    Array.from({ length: test.attempts }, (_, i) => (existing?.values[i] != null ? String(existing.values[i]) : "")),
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idp = `r-${test.id}`;

  const ai = useAiAssist({
    playerId,
    target: { form: "score" },
    testId: test.id,
    getCurrent: (): AiFields => ({
      date,
      values: values.map((v) => (v.trim() === "" ? null : Number(v))),
      notes,
    }),
    apply: (f) => {
      if (typeof f.date === "string") setDate(f.date);
      const incoming = Array.isArray(f.values) ? f.values : [];
      setValues(Array.from({ length: test.attempts }, (_, i) => (incoming[i] == null ? "" : String(incoming[i]))));
      setNotes(String(f.notes ?? ""));
    },
  });

  let preview = "—";
  try {
    if (values.every((v) => v.trim() !== "")) {
      preview = formatScore(scoreAttempts(values.map(Number), test.scoring, test.direction), test.unit);
    }
  } catch {
    preview = "—";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    const nums = values.map((v) => (v.trim() === "" ? NaN : Number(v)));
    if (nums.some((n) => !Number.isFinite(n))) return setError(`Enter a number for all ${test.attempts} attempts.`);
    setBusy(true);
    setError(null);
    try {
      await adminFetch(url, { method, body: JSON.stringify({ date, values: nums, notes }) });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the result.");
      setBusy(false);
    }
  }

  return (
    <AiAssistPanel
      ai={ai}
      placeholder={`e.g. "Got ${Array.from({ length: test.attempts }, (_, i) => 6 + i).join(", ")}. Left foot got tired on the last one."`}
    >
      <form className="inset" onSubmit={submit}>
        <div className="row spread" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 14 }}>{existing ? "Edit result" : "Record result"}</h2>
          <div style={{ textAlign: "right" }}>
            <div className="stat-label">{SCORING_LABEL[test.scoring]} score</div>
            <div className="score-preview" aria-live="polite">{preview}</div>
          </div>
        </div>
        <div className="form-grid">
          <div className={`field${ai.hl("date")}`}>
            <label className="field-label" htmlFor={`${idp}-date`}>Date</label>
            <input
              id={`${idp}-date`} className="input" type="date" value={date}
              onChange={(e) => { setDate(e.target.value); ai.touch("date"); }} disabled={busy || ai.busy} required
            />
          </div>
          <div className={`field full${ai.hl("values")}`}>
            <span className="field-label">Attempts ({test.unit})</span>
            <div className="row wrap" style={{ gap: 8 }}>
              {values.map((v, i) => (
                <div key={i} className="field" style={{ width: 110 }}>
                  <label className="hint" htmlFor={`${idp}-a${i}`}>Attempt {i + 1}</label>
                  <input
                    id={`${idp}-a${i}`} className="input" type="number" inputMode="decimal" step="any" value={v}
                    onChange={(e) => {
                      setValues((prev) => prev.map((p, j) => (j === i ? e.target.value : p)));
                      ai.touch("values");
                    }}
                    disabled={busy || ai.busy} required
                  />
                </div>
              ))}
            </div>
          </div>
          <div className={`field full${ai.hl("notes")}`}>
            <label className="field-label" htmlFor={`${idp}-notes`}>Notes (optional)</label>
            <textarea
              id={`${idp}-notes`} className="input" maxLength={1000} value={notes}
              onChange={(e) => { setNotes(e.target.value); ai.touch("notes"); }} disabled={busy || ai.busy}
            />
          </div>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="form-actions">
          <button className="btn" type="button" onClick={onCancel} disabled={busy || ai.busy}>Cancel</button>
          <button className="btn primary" type="submit" disabled={busy || ai.busy}>
            {busy ? "Saving…" : existing ? "Save changes" : "Save result"}
          </button>
        </div>
      </form>
    </AiAssistPanel>
  );
}
