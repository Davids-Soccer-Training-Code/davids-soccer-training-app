"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { AddReportForm, type ReportType } from "@/app/admin/coach/add-report/ui/AddReportForm";
import { Pill, SectionHead } from "@/app/ui/program/bits";
import { Icon } from "@/app/ui/program/Icon";
import type { ReportRow } from "@/lib/program/data";
import { REPORT_NAME, type ReportKind } from "@/lib/program/rules";

import { adminFetch } from "./adminFetch";

const TONE: Record<ReportKind, "blue" | "purple" | "green" | "gray"> = {
  baseline: "blue",
  progress: "purple",
  final: "green",
  blurb: "gray",
};

const NEW_BUTTONS: { type: ReportType; label: string }[] = [
  { type: "baseline", label: "Write Initial review" },
  { type: "progress", label: "Write Midterm review" },
  { type: "final", label: "Write Final review" },
  { type: "blurb", label: "Add session note" },
];

type Open = { mode: "new"; type: ReportType } | { mode: "edit"; id: string } | null;

function preview(r: ReportRow): string | null {
  const text = r.type === "blurb" ? r.content.text : r.content.early_coaching_read ?? r.content.overall_strengths;
  if (typeof text !== "string" || !text.trim()) return null;
  const t = text.trim();
  return t.length > 160 ? `${t.slice(0, 160)}…` : t;
}

export function ReportsTab({
  playerId,
  playerName,
  reports,
  todayLocal,
}: {
  playerId: string;
  playerName: string;
  reports: ReportRow[];
  todayLocal: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);

  const done = () => {
    setOpen(null);
    router.refresh();
  };

  async function remove(r: ReportRow) {
    if (!window.confirm(`Delete "${r.title}"? The player will no longer see it. This can't be undone.`)) return;
    setBusyId(r.id);
    setRowError(null);
    try {
      await adminFetch(`/api/admin/players/${playerId}/coaching-reports/${r.id}`, { method: "DELETE" });
      if (open?.mode === "edit" && open.id === r.id) setOpen(null);
      router.refresh();
    } catch (err) {
      setRowError({ id: r.id, message: err instanceof Error ? err.message : "Could not delete." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <SectionHead title="Write a report" sub="Reviews and notes show on the player's Reviews page." />
        <div className="row wrap" style={{ gap: 8 }}>
          {NEW_BUTTONS.map((b) => (
            <button
              key={b.type}
              type="button"
              className={`btn${open?.mode === "new" && open.type === b.type ? " primary" : ""}`}
              onClick={() => setOpen({ mode: "new", type: b.type })}
            >
              <Icon name={b.type === "blurb" ? "Plus" : "FileText"} size={15} /> {b.label}
            </button>
          ))}
        </div>
        {open?.mode === "new" && (
          <div style={{ marginTop: 14 }}>
            <div className="row spread" style={{ marginBottom: 8 }}>
              <span className="subtle">New report for {playerName}</span>
              <button type="button" className="btn small" onClick={() => setOpen(null)}>
                Cancel
              </button>
            </div>
            <AddReportForm
              key={open.type}
              playerId={playerId}
              playerName={playerName}
              initialType={open.type}
              reminderId={null}
              coach={null}
              today={todayLocal}
              onDone={done}
            />
          </div>
        )}
      </section>

      <section className="card">
        <SectionHead title="Reports" sub={`${reports.length} written, newest first`} />
        {reports.length === 0 ? (
          <div className="subtle">No reports yet.</div>
        ) : (
          <div className="stack" style={{ gap: 0 }}>
            {reports.map((r, i) => {
              const editing = open?.mode === "edit" && open.id === r.id;
              const p = preview(r);
              return (
                <div key={r.id} className="event-row" style={{ display: "block", ...(i === 0 ? { borderTop: "none", paddingTop: 0 } : {}) }}>
                  <div className="row spread" style={{ alignItems: "flex-start" }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 8 }}>
                        <Pill tone={TONE[r.type]}>{REPORT_NAME[r.type]}</Pill>
                        <span className="subtle">{r.date}</span>
                      </div>
                      <div className="event-title" style={{ marginTop: 5 }}>{r.title}</div>
                      {p ? <div className="event-sub">{p}</div> : null}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn small"
                        disabled={editing}
                        onClick={() => setOpen({ mode: "edit", id: r.id })}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn small danger"
                        disabled={busyId === r.id}
                        onClick={() => remove(r)}
                      >
                        {busyId === r.id ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </div>
                  {rowError?.id === r.id && (
                    <div className="form-error" role="alert">{rowError.message}</div>
                  )}
                  {editing && (
                    <div style={{ marginTop: 12 }}>
                      <div className="row spread" style={{ marginBottom: 8 }}>
                        <span className="subtle">Editing</span>
                        <button type="button" className="btn small" onClick={() => setOpen(null)}>
                          Cancel
                        </button>
                      </div>
                      <AddReportForm
                        playerId={playerId}
                        playerName={playerName}
                        initialType={r.type}
                        reminderId={null}
                        coach={null}
                        existing={{ id: r.id, type: r.type, title: r.title, date: r.date, content: r.content }}
                        onDone={done}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
