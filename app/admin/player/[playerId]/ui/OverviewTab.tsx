"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { EventRow, Ring, SectionHead, shortDate } from "@/app/ui/program/bits";
import { Icon } from "@/app/ui/program/Icon";
import type { ProgramSnapshot } from "@/lib/program/data";
import { arizonaDate, type DstSnapshot } from "@/lib/dstOnlineParse";
import type { EventKind } from "@/lib/program/rules";

import { adminFetch } from "./adminFetch";

const TAB_FOR: Partial<Record<EventKind, string>> = { test: "tests", report: "reports", film: "film" };

export function OverviewTab({ playerId, snapshot, dst }: { playerId: string; snapshot: ProgramSnapshot; dst: DstSnapshot }) {
  const { pkg, events, todayLocal, focus, filmUsed, filmAllowance } = snapshot;
  const upcoming = events.filter((e) => e.date >= todayLocal && e.status === "Scheduled").slice(0, 5);
  const recent = events
    .filter((e) => e.date <= todayLocal && e.status !== "Scheduled")
    .slice(-5)
    .reverse();
  const href = (kind: EventKind) => (TAB_FOR[kind] ? `?tab=${TAB_FOR[kind]}` : undefined);

  return (
    <div className="stack">
      <section className="card hero" style={{ marginBottom: 0 }}>
        {pkg ? (
          <>
            <div>
              <div className="program-label">
                <Icon name="GraduationCap" size={15} /> Active program
              </div>
              <h2>{pkg.config?.name ?? pkg.packageType}</h2>
              <p>
                {pkg.coach} · {pkg.usage.completed} completed · {pkg.usage.scheduled} scheduled ·{" "}
                {pkg.usage.remaining} left to book
              </p>
              <p style={{ marginTop: 6 }}>
                Film reviews: {filmUsed}/{filmAllowance} used
              </p>
            </div>
            <div className="hero-count">
              <Ring done={pkg.usage.completed} total={pkg.usage.total} />
              <div>
                <strong>{pkg.usage.total} sessions</strong>
                <small>in this package</small>
              </div>
            </div>
          </>
        ) : (
          <div className="subtle">No active 6- or 12-week program on this family&apos;s account.</div>
        )}
      </section>

      <FocusEditor playerId={playerId} focus={focus} />

      <DstCard playerId={playerId} dst={dst} />

      <div className="columns">
        <section className="card">
          <SectionHead title="Coming up" />
          {upcoming.length === 0 ? (
            <div className="subtle">Nothing scheduled.</div>
          ) : (
            upcoming.map((e) => <EventRow key={e.id} e={e} href={href(e.kind)} />)
          )}
        </section>
        <section className="card">
          <SectionHead title="Recent" />
          {recent.length === 0 ? (
            <div className="subtle">Nothing yet.</div>
          ) : (
            recent.map((e) => <EventRow key={e.id} e={e} href={href(e.kind)} />)
          )}
        </section>
      </div>
    </div>
  );
}

function FocusEditor({ playerId, focus }: { playerId: string; focus: ProgramSnapshot["focus"] }) {
  const router = useRouter();
  const [text, setText] = useState(focus?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = text.trim() !== (focus?.text ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await adminFetch(`/api/admin/players/${playerId}/focus`, {
        method: "PUT",
        body: JSON.stringify({ focus: text }),
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the focus.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <SectionHead
        title="Current development focus"
        sub={
          focus
            ? `Shown on the player's dashboard · Updated ${focus.updatedDate}`
            : "Shown on the player's dashboard. Leave empty to hide it."
        }
      />
      <div className="field">
        <label className="field-label" htmlFor="focus-text">
          Focus
        </label>
        <textarea
          id="focus-text"
          className="input"
          maxLength={300}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          placeholder="e.g. First touch away from pressure, scanning before receiving"
          disabled={busy}
        />
        <span className="hint">{text.length}/300</span>
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-actions">
        {saved && !changed ? <span className="subtle">Saved.</span> : null}
        <button className="btn primary" type="submit" disabled={busy || !changed}>
          {busy ? "Saving…" : "Save focus"}
        </button>
      </div>
    </form>
  );
}

function dateLabel(iso: string): string {
  const az = arizonaDate(iso);
  if (!az) return "";
  const { mon, day } = shortDate(az);
  return `${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${day}`;
}

function DstCard({ playerId, dst }: { playerId: string; dst: DstSnapshot }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function unlink() {
    if (busy) return;
    if (!window.confirm("Unlink this DST Online account? The course stays unlocked on it, and a new code appears for this player.")) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/api/admin/players/${playerId}/dst-link`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlink.");
    } finally {
      setBusy(false);
    }
  }

  let body: React.ReactNode;
  if (dst.status === "not_eligible") {
    body = <div className="subtle">Not on The Complete Player Program.</div>;
  } else if (dst.status === "unreachable") {
    body = <div className="subtle">Couldn&apos;t reach DST Online right now.</div>;
  } else {
    const s = dst.state;
    if (!s.link) {
      body = s.code ? (
        <div className="row spread">
          <span>
            Code: <code>{s.code}</code>
          </span>
          <button type="button" className="btn" onClick={() => copy(s.code as string)}>
            <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      ) : (
        <div className="subtle">Code not issued yet.</div>
      );
    } else {
      const total = s.course.totalLessons;
      const last = s.lessons.reduce<string | null>(
        (m, l) => (!m || l.completedAt > m ? l.completedAt : m),
        null,
      );
      const since = dateLabel(s.link.linkedAt);
      body = (
        <>
          <p>
            {s.link.email}
            {since ? ` · linked ${since}` : ""}
          </p>
          <p>
            Lesson {s.lessons.length} of {total}
            {last ? ` · last activity ${dateLabel(last)}` : ""}
          </p>
          {s.certificate && (
            <p>
              <a href={s.certificate.url} target="_blank" rel="noopener noreferrer">
                Certificate {s.certificate.serial}
              </a>{" "}
              · issued {dateLabel(s.certificate.issuedAt)}
            </p>
          )}
          <div className="form-actions">
            <button type="button" className="btn" onClick={unlink} disabled={busy}>
              {busy ? "Unlinking…" : "Unlink"}
            </button>
          </div>
        </>
      );
    }
  }

  return (
    <section className="card">
      <SectionHead title="DST Online" />
      {body}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
