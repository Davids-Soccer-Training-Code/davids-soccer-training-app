"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import "@/app/ui/program/program.css";
import { useReminderReturn } from "@/lib/useReminderReturn";
import {
  BASELINE_FIELDS,
  BASELINE_LIST_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  REPORT_LABEL,
  normalizeReportContentForSave,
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

  function switchType(next: ReportType) {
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
            }}
          >
            Write another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="dst">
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
              <button key={t} type="button" aria-pressed={t === type} onClick={() => switchType(t)} disabled={busy}>
                {REPORT_LABEL[t]}
              </button>
            ))}
          </div>
        )}

        <div className="form-grid" style={{ marginTop: 16 }}>
          <div className="field">
            <label className="field-label" htmlFor={`${idp}-title`}>Title</label>
            <input
              id={`${idp}-title`}
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={REPORT_LABEL[type]}
              disabled={busy}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${idp}-date`}>Date</label>
            <input
              id={`${idp}-date`}
              className="input"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={busy}
            />
          </div>

          {type === "blurb" && (
            <div className="field full">
              <label className="field-label" htmlFor={`${idp}-text`}>Note</label>
              <textarea
                id={`${idp}-text`}
                className="input"
                value={String(content.text ?? "")}
                onChange={(e) => set("text", e.target.value)}
                rows={6}
                autoFocus={!existing}
                placeholder="What happened, what to work on next…"
                disabled={busy}
              />
            </div>
          )}

          {type === "baseline" &&
            BASELINE_FIELDS.map((f) => (
              <div key={f.key} className="field full">
                <label className="field-label" htmlFor={`${idp}-${f.key}`}>{f.label}</label>
                <textarea
                  id={`${idp}-${f.key}`}
                  className="input"
                  value={String(content[f.key] ?? "")}
                  onChange={(e) => set(f.key, e.target.value)}
                  rows={f.rows}
                  disabled={busy}
                />
              </div>
            ))}

          {usesProgressFields(type) && (
            <>
              {PROGRESS_SKILLS.map((s) => {
                const area = (content[s.key] as Record<string, string>) ?? {};
                return (
                  <div key={s.key} className="field full inset" style={{ marginTop: 0 }}>
                    <span className="field-label">{s.label}</span>
                    <div className="row" style={{ alignItems: "stretch" }}>
                      <select
                        aria-label={`${s.label} rating`}
                        className="input"
                        style={{ width: 120, flexShrink: 0 }}
                        value={area.rating ?? ""}
                        onChange={(e) => setSkill(s.key, "rating", e.target.value)}
                        disabled={busy}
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
                        onChange={(e) => setSkill(s.key, "notes", e.target.value)}
                        placeholder="Coach notes…"
                        disabled={busy}
                      />
                    </div>
                  </div>
                );
              })}
              {PROGRESS_SUMMARY_FIELDS.map((f) => (
                <div key={f.key} className="field full">
                  <label className="field-label" htmlFor={`${idp}-${f.key}`}>{f.label}</label>
                  <textarea
                    id={`${idp}-${f.key}`}
                    className="input"
                    value={String(content[f.key] ?? "")}
                    onChange={(e) => set(f.key, e.target.value)}
                    rows={2}
                    disabled={busy}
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
          <button type="submit" className="btn primary" disabled={busy || !hasContent}>
            {busy ? "Saving…" : existing ? "Save changes" : `Save ${REPORT_LABEL[type]}`}
          </button>
        </div>
      </form>
    </div>
  );
}
