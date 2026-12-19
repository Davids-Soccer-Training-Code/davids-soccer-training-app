"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import "@/app/ui/program/program.css";
import { AiAssistPanel } from "@/app/admin/ui/ai/AiAssistPanel";
import { useAiAssist } from "@/app/admin/ui/ai/useAiAssist";
import type { AiFields } from "@/lib/aiAssist/schemas";
import { useReminderReturn } from "@/lib/useReminderReturn";
import {
  BASELINE_FIELDS,
  BASELINE_LIST_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  REPORT_LABEL,
  normalizeReportContentForSave,
  toStringList,
  type ReportType,
} from "@/lib/coachingReports";

export type { ReportType };

export type ExistingReport = {
  id: string;
  type: ReportType;
  title: string;
  date: string;
  content: Record<string, unknown>;
};

// Today in Arizona, where the coaching happens — not UTC, which is already
// tomorrow every evening.
function arizonaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const usesProgressFields = (t: ReportType) => t === "progress" || t === "final";

// Stored content -> the flat draft the form edits: list fields become one item
// per line, ratings become the select's string value.
function draftFromStored(type: ReportType, content: Record<string, unknown>): Record<string, unknown> {
  const draft: Record<string, unknown> = { ...content };
  if (type === "baseline") {
    for (const key of BASELINE_LIST_FIELDS) {
      const v = content[key];
      if (Array.isArray(v)) draft[key] = v.map((x) => String(x ?? "")).join("\n");
    }
  }
  if (usesProgressFields(type)) {
    for (const s of PROGRESS_SKILLS) {
      const area = content[s.key];
      if (area && typeof area === "object" && !Array.isArray(area)) {
        const a = area as Record<string, unknown>;
        draft[s.key] = {
          ...a,
          rating: a.rating === undefined || a.rating === null ? "" : String(a.rating),
          notes: typeof a.notes === "string" ? a.notes : "",
        };
      }
    }
  }
  return draft;
}

// The form's flat draft -> the AI's field shape (lists as arrays, ratings as
// numbers), so the AI sees exactly what the coach sees.
function aiFieldsFromDraft(type: ReportType, title: string, date: string, content: Record<string, unknown>): AiFields {
  const out: AiFields = { title, report_date: date };
  if (type === "blurb") {
    out.text = String(content.text ?? "");
    return out;
  }
  if (type === "baseline") {
    for (const f of BASELINE_FIELDS) out[f.key] = f.list ? toStringList(content[f.key]) : String(content[f.key] ?? "");
    return out;
  }
  for (const s of PROGRESS_SKILLS) {
    const area = (content[s.key] as Record<string, unknown>) ?? {};
    const rating = Number(area.rating);
    out[s.key] = { rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null, notes: String(area.notes ?? "") };
  }
  for (const f of PROGRESS_SUMMARY_FIELDS) out[f.key] = String(content[f.key] ?? "");
  return out;
}

export function AddReportForm({
  playerId,
  playerName,
  initialType,
  reminderId,
  coach,
  existing,
  onDone,
  today,
}: {
  playerId: string;
  playerName: string;
  initialType: ReportType;
  // Set when a reminder sent them here: on save, close it and go back to that
  // coach's list. Null when the form was opened directly.
  reminderId: string | null;
  coach: string | null;
  // Edit mode: start from this report and PATCH it instead of creating one.
  existing?: ExistingReport;
  // Called after a successful save instead of the reminder trip / saved panel.
  onDone?: () => void;
  // Default date for a new report (YYYY-MM-DD). Falls back to today in Arizona.
  today?: string;
}) {
  const router = useRouter();
  const back = useReminderReturn(reminderId, coach);
  const [type, setType] = useState<ReportType>(existing?.type ?? initialType);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [date, setDate] = useState(() => existing?.date ?? today ?? arizonaToday());
  // Kept flat and per-type, then normalized on save.
  const [content, setContent] = useState<Record<string, unknown>>(() =>
    existing ? draftFromStored(existing.type, existing.content) : {},
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const idp = existing ? `rep-${existing.id}` : "rep-new";

  const set = (key: string, value: unknown) =>
    setContent((prev) => ({ ...prev, [key]: value }));

  const setSkill = (skill: string, field: "rating" | "notes", value: string) =>
    setContent((prev) => ({
      ...prev,
      [skill]: { ...((prev[skill] as Record<string, unknown>) ?? {}), [field]: value },
    }));

  const ai = useAiAssist({
    playerId,
    target: { form: "report", reportType: type },
    reportId: existing?.id,
    getCurrent: () => aiFieldsFromDraft(type, title, date, content),
    apply: (f) => {
      setTitle(String(f.title ?? ""));
      // "" too: undoing a reply restores a date the coach had cleared.
      if (typeof f.report_date === "string" && (f.report_date === "" || /^\d{4}-\d{2}-\d{2}$/.test(f.report_date))) setDate(f.report_date);
      const rest: Record<string, unknown> = { ...f };
      delete rest.title;
      delete rest.report_date;
      setContent(draftFromStored(type, rest));
    },
  });

  function switchType(next: ReportType) {
    ai.reset();
    setType(next);
    setContent({});
  }

  // Enough has been filled in to be worth saving.
  const hasContent =
    type === "blurb"
      ? String(content.text ?? "").trim().length > 0
      : Object.keys(content).length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !hasContent) return;
    setBusy(true);
    setError(null);
    try {
      const url = existing
        ? `/api/admin/players/${playerId}/coaching-reports/${existing.id}`
        : `/api/admin/players/${playerId}/coaching-reports`;
      const res = await fetch(url, {
        method: existing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(existing ? {} : { type }),
          title: title.trim() || REPORT_LABEL[type],
          report_date: date,
          content: normalizeReportContentForSave(type, content),
        }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Could not save the report.");
        return;
      }
      if (onDone) {
        onDone();
        return;
      }
      // Straight back to the reminders list when a reminder sent them here —
      // there's nothing to read on a confirmation screen they didn't ask for,
      // and the next task is on the other page. Stay put otherwise.
      if (back) {
        await back.finish();
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    return (
      <div className="dst">
        <div className="card" style={{ textAlign: "center" }}>
          <h2>
            {REPORT_LABEL[type]} saved for {playerName}.
          </h2>
          <p className="subtle" style={{ marginTop: 6 }}>
            It&apos;s on their profile now, and the reminder will clear itself.
          </p>
          <button
            type="button"
            className="btn"
            style={{ marginTop: 14 }}
            onClick={() => {
              setSaved(false);
              setTitle("");
              setContent({});
              ai.reset();
            }}
          >
            Write another
          </button>
        </div>
      </div>
    );
  }

  const placeholder =
    type === "blurb"
      ? 'e.g. "Worked on receiving across the body and scanning. Much better first touch on the left. Next: play faster out of pressure."'
      : 'e.g. "Big jump in weak-foot passing, still hesitant 1v1. Keep pushing shooting technique." The AI uses everything on file too.';

  return (
    <div className="dst">
      <AiAssistPanel ai={ai} placeholder={placeholder}>
      {/* Embedded (onDone): the host page chose the type and supplies the
          card, so no picker and no second border. */}
      <form onSubmit={submit} className={onDone ? undefined : "card"}>
        {existing || onDone ? (
          <h2 style={{ fontSize: 15, fontWeight: 690, margin: 0 }}>
            {existing ? `Edit ${REPORT_LABEL[type]}` : `New ${REPORT_LABEL[type]}`}
          </h2>
        ) : (
          <div className="seg" role="group" aria-label="Report type">
            {(Object.keys(REPORT_LABEL) as ReportType[]).map((t) => (
              <button key={t} type="button" aria-pressed={t === type} onClick={() => switchType(t)} disabled={busy || ai.busy}>
                {REPORT_LABEL[t]}
              </button>
            ))}
          </div>
        )}

        <div className="form-grid" style={{ marginTop: 16 }}>
          <div className={`field${ai.hl("title")}`}>
            <label className="field-label" htmlFor={`${idp}-title`}>Title</label>
            <input
              id={`${idp}-title`}
              className="input"
              value={title}
              onChange={(e) => { setTitle(e.target.value); ai.touch("title"); }}
              placeholder={REPORT_LABEL[type]}
              disabled={busy || ai.busy}
            />
          </div>
          <div className={`field${ai.hl("report_date")}`}>
            <label className="field-label" htmlFor={`${idp}-date`}>Date</label>
            <input
              id={`${idp}-date`}
              className="input"
              type="date"
              value={date}
              onChange={(e) => { setDate(e.target.value); ai.touch("report_date"); }}
              disabled={busy || ai.busy}
            />
          </div>

          {type === "blurb" && (
            <div className={`field full${ai.hl("text")}`}>
              <label className="field-label" htmlFor={`${idp}-text`}>Note</label>
              <textarea
                id={`${idp}-text`}
                className="input"
                value={String(content.text ?? "")}
                onChange={(e) => { set("text", e.target.value); ai.touch("text"); }}
                rows={6}
                autoFocus={!existing}
                placeholder="What happened, what to work on next…"
                disabled={busy || ai.busy}
              />
            </div>
          )}

          {type === "baseline" &&
            BASELINE_FIELDS.map((f) => (
              <div key={f.key} className={`field full${ai.hl(f.key)}`}>
                <label className="field-label" htmlFor={`${idp}-${f.key}`}>{f.label}</label>
                <textarea
                  id={`${idp}-${f.key}`}
                  className="input"
                  value={String(content[f.key] ?? "")}
                  onChange={(e) => { set(f.key, e.target.value); ai.touch(f.key); }}
                  rows={f.rows}
                  disabled={busy || ai.busy}
                />
              </div>
            ))}

          {usesProgressFields(type) && (
            <>
              {PROGRESS_SKILLS.map((s) => {
                const area = (content[s.key] as Record<string, string>) ?? {};
                return (
                  <div key={s.key} className={`field full inset${ai.hl(s.key)}`} style={{ marginTop: 0 }}>
                    <span className="field-label">{s.label}</span>
                    <div className="row" style={{ alignItems: "stretch" }}>
                      <select
                        aria-label={`${s.label} rating`}
                        className="input"
                        style={{ width: 120, flexShrink: 0 }}
                        value={area.rating ?? ""}
                        onChange={(e) => { setSkill(s.key, "rating", e.target.value); ai.touch(`${s.key}.rating`); }}
                        disabled={busy || ai.busy}
                      >
                        <option value="">Rating</option>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n} / 5
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`${s.label} notes`}
                        className="input"
                        value={area.notes ?? ""}
                        onChange={(e) => { setSkill(s.key, "notes", e.target.value); ai.touch(`${s.key}.notes`); }}
                        placeholder="Coach notes…"
                        disabled={busy || ai.busy}
                      />
                    </div>
                  </div>
                );
              })}
              {PROGRESS_SUMMARY_FIELDS.map((f) => (
                <div key={f.key} className={`field full${ai.hl(f.key)}`}>
                  <label className="field-label" htmlFor={`${idp}-${f.key}`}>{f.label}</label>
                  <textarea
                    id={`${idp}-${f.key}`}
                    className="input"
                    value={String(content[f.key] ?? "")}
                    onChange={(e) => { set(f.key, e.target.value); ai.touch(f.key); }}
                    rows={2}
                    disabled={busy || ai.busy}
                  />
                </div>
              ))}
            </>
          )}
        </div>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={busy || ai.busy || !hasContent}>
            {busy ? "Saving…" : existing ? "Save changes" : `Save ${REPORT_LABEL[type]}`}
          </button>
        </div>
      </form>
      </AiAssistPanel>
    </div>
  );
}
