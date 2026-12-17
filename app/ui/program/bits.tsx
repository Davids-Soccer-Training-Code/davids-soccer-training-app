import Link from "next/link";
import "./program.css";
import type { CalendarEvent, EventKind } from "@/lib/program/rules";
import { Icon, type IconName } from "./Icon";

export const KIND_TONE: Record<EventKind, "green" | "blue" | "purple" | "orange" | "teal"> = {
  session: "green",
  test: "blue",
  report: "purple",
  film: "orange",
  online: "teal",
};

const MONTHS_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "2026-12-15" -> { mon: "DEC", day: 15 } without any timezone shift. */
export function shortDate(iso: string): { mon: string; day: number } {
  const [, m, d] = iso.split("-").map(Number);
  return { mon: MONTHS_SHORT[(m || 1) - 1] ?? "", day: d || 0 };
}

export function PageTop({ title, sub, actions }: { title: string; sub: string; actions?: React.ReactNode }) {
  return (
    <div className="page-top">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="top-actions">{actions}</div>
    </div>
  );
}

export function SectionHead({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Pill({
  children,
  tone = "green",
}: {
  children: React.ReactNode;
  tone?: "green" | "blue" | "purple" | "orange" | "teal" | "gray";
}) {
  return (
    <span className={`pill ${tone}`}>
      {tone === "green" ? <span className="dot" /> : null}
      {children}
    </span>
  );
}

export function Stat({
  icon,
  tone,
  label,
  value,
  percent,
  caption,
}: {
  icon: React.ReactNode;
  tone: "green" | "blue" | "purple" | "orange" | "teal";
  label: string;
  value: string;
  percent: number;
  caption: string;
}) {
  const pct = Math.max(0, Math.min(100, percent));
  return (
    <div className="card stat">
      <div className="stat-top">
        <div className={`stat-icon ${tone}-bg`}>{icon}</div>
        <div>
          <div className="stat-label">{label}</div>
          <div className="stat-value">{value}</div>
        </div>
      </div>
      <div className="bar">
        <span style={{ width: `${pct}%`, background: `var(--${tone})` }} />
      </div>
      <div className="caption">{caption}</div>
    </div>
  );
}

export function Ring({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
  const p = Number(pct.toFixed(2));
  return (
    <div className="ring" style={{ ["--p" as string]: `${p}%` } as React.CSSProperties}>
      <div className="ring-inner">
        <div>
          {done}/{total}
          <small>sessions</small>
        </div>
      </div>
    </div>
  );
}

export function EventRow({ e, href }: { e: CalendarEvent; href?: string }) {
  const { mon, day } = shortDate(e.date);
  const inner = (
    <>
      <div className="date-box">
        <small>{mon}</small>
        <strong>{day}</strong>
      </div>
      <div className="event-detail">
        <div className="event-title">{e.fullTitle}</div>
        <div className="event-sub">{`${e.time ? e.time + " · " : ""}${e.status}`}</div>
      </div>
      <span className="event-arrow">
        <Icon name="ChevronRight" size={16} />
      </span>
    </>
  );
  return href ? (
    <Link className="event-row" href={href}>
      {inner}
    </Link>
  ) : (
    <div className="event-row">{inner}</div>
  );
}

/** Shown on program-only pages (film, testing) for players with no 6- or 12-week program. */
export function PackageNeeded({
  icon,
  feature,
  detail,
}: {
  icon: IconName;
  feature: string;
  detail: string;
}) {
  return (
    <section className="card package-needed">
      <span className="package-needed-icon"><Icon name={icon} size={24} /></span>
      <h2>{feature} comes with a training program</h2>
      <p>{detail}</p>
      <ul className="package-options">
        <li><strong>6-Week Program</strong><span>Private sessions, personalized tests and development reviews</span></li>
        <li><strong>12-Week Program</strong><span>Everything in 6 weeks, plus a film review</span></li>
        <li><strong>The Complete Player Program</strong><span>12 weeks, 2 film reviews and the DST Online course</span></li>
      </ul>
      <p className="subtle">Ask your coach about starting a program.</p>
      <a
        className="btn primary"
        href="https://www.davidssoccertraining.com/complete-player-program"
        target="_blank"
        rel="noopener noreferrer"
      >
        See the programs <Icon name="ArrowUpRight" size={14} />
      </a>
    </section>
  );
}
