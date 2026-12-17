"use client";

import { useState } from "react";
import type { CalendarEvent, EventKind } from "@/lib/program/rules";
import { EventDialog } from "./EventDialog";
import { Icon } from "./Icon";
import { EventRow, KIND_TONE, SectionHead, shortDate } from "./bits";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const LEGEND: { label: string; color: string }[] = [
  { label: "Training", color: "#008c62" },
  { label: "Testing", color: "#377bd3" },
  { label: "Reviews", color: "#8753c7" },
  { label: "Film analysis", color: "#bc781c" },
  { label: "DST Online", color: "#0f8b8d" },
];

const FILTERS: { key: "all" | EventKind; label: string; color?: string }[] = [
  { key: "all", label: "All events" },
  { key: "session", label: "Training", color: "#008c62" },
  { key: "test", label: "Testing", color: "#377bd3" },
  { key: "report", label: "Reviews", color: "#8753c7" },
  { key: "film", label: "Film analysis", color: "#bc781c" },
  { key: "online", label: "DST Online", color: "#0f8b8d" },
];

type YM = { y: number; m: number }; // m is 0-based

function parseYM(iso: string): YM {
  const [y, m] = iso.split("-").map(Number);
  return { y, m: m - 1 };
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function monthKey(ym: YM) {
  return `${ym.y}-${pad(ym.m + 1)}`;
}

function shiftMonth(ym: YM, delta: number): YM {
  const idx = ym.y * 12 + ym.m + delta;
  return { y: Math.floor(idx / 12), m: ((idx % 12) + 12) % 12 };
}

/** Weekday (0 = Sunday) of the first of the month, computed in UTC so no local timezone shift. */
function firstWeekday(ym: YM) {
  return new Date(Date.UTC(ym.y, ym.m, 1)).getUTCDay();
}

function daysInMonth(ym: YM) {
  return new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
}

export function Calendar({
  events,
  today,
  large,
  showFilters,
  onSelectDay,
  onMonthChange,
  selectedDay,
}: {
  events: CalendarEvent[];
  today: string;
  large?: boolean;
  showFilters?: boolean;
  onSelectDay?: (d: string) => void;
  onMonthChange?: (monthPrefix: string) => void;
  selectedDay?: string | null;
}) {
  const [ym, setYm] = useState<YM>(() => parseYM(today));
  const [filter, setFilter] = useState<"all" | EventKind>("all");
  const [open, setOpen] = useState<CalendarEvent | null>(null);

  function go(next: YM) {
    setYm(next);
    onMonthChange?.(monthKey(next));
  }

  const prefix = monthKey(ym);
  const visible = filter === "all" ? events : events.filter((e) => e.kind === filter);
  const byDate = new Map<string, CalendarEvent[]>();
  for (const e of visible) {
    if (!e.date.startsWith(prefix)) continue;
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }

  const lead = firstWeekday(ym);
  const total = daysInMonth(ym);
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < lead; i++) cells.push(<div key={`o${i}`} className="day outside" />);
  for (let d = 1; d <= total; d++) {
    const iso = `${prefix}-${pad(d)}`;
    const dayEvents = byDate.get(iso) ?? [];
    const cls = ["day", iso === today ? "today" : ""].filter(Boolean).join(" ");
    cells.push(
      <div
        key={iso}
        className={cls}
        {...(onSelectDay
          ? {
              role: "button",
              tabIndex: 0,
              "aria-label": `${shortDate(iso).mon.charAt(0)}${shortDate(iso).mon.slice(1).toLowerCase()} ${d}`,
              "aria-pressed": selectedDay === iso,
              onClick: () => onSelectDay(iso),
              onKeyDown: (ev: React.KeyboardEvent) => {
                if (ev.target !== ev.currentTarget) return;
                if (ev.key === "Enter" || ev.key === " ") {
                  ev.preventDefault();
                  onSelectDay(iso);
                }
              },
            }
          : {})}
        style={selectedDay === iso ? { outline: "2px solid var(--green)", outlineOffset: -2 } : undefined}
      >
        <div className="daynum">{d}</div>
        {dayEvents.map((e) => (
          <button
            key={e.id}
            type="button"
            className={`event ${KIND_TONE[e.kind]}${e.status === "Scheduled" ? " scheduled" : ""}`}
            title={e.fullTitle}
            onClick={(ev) => {
              ev.stopPropagation();
              setOpen(e);
            }}
          >
            {e.title}
          </button>
        ))}
      </div>,
    );
  }

  return (
    <>
      {large && showFilters ? (
        <div className="filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-button${filter === f.key ? " selected" : ""}`}
              onClick={() => setFilter(f.key)}
            >
              {f.color ? <span className="dot" style={{ color: f.color }} /> : null}
              {f.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="calendar-toolbar">
        <div className="cal-month">{`${MONTH_NAMES[ym.m]} ${ym.y}`}</div>
        <div className="row">
          <button type="button" className="navbtn" aria-label="Previous month" onClick={() => go(shiftMonth(ym, -1))}>
            <Icon name="ChevronLeft" size={15} />
          </button>
          <button type="button" className="navbtn" aria-label="Next month" onClick={() => go(shiftMonth(ym, 1))}>
            <Icon name="ChevronRight" size={15} />
          </button>
          {large ? (
            <button type="button" className="btn small" onClick={() => go(parseYM(today))}>
              Calendar Today
            </button>
          ) : null}
        </div>
      </div>
      <div className="cal-head">
        {DAY_NAMES.map((n) => (
          <div key={n}>{n}</div>
        ))}
      </div>
      <div className="cal-grid">{cells}</div>
      <div className="legend">
        {LEGEND.map((l) => (
          <span key={l.label}>
            <i style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
      </div>
      <EventDialog event={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function CalendarWithAgenda({ events, today }: { events: CalendarEvent[]; today: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [month, setMonth] = useState(() => monthKey(parseYM(today)));

  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const agenda = selected
    ? sorted.filter((e) => e.date === selected)
    : sorted.filter((e) => e.date >= today && e.date.startsWith(month)).slice(0, 4);
  const recent = sorted.filter((e) => e.status !== "Scheduled").slice(-3).reverse();
  const [my, mm] = month.split("-").map(Number);

  return (
    <div className="columns calendar-layout">
      <section className="card calendar-large">
        <Calendar
          events={events}
          today={today}
          large
          showFilters
          selectedDay={selected}
          onSelectDay={(d) => setSelected((cur) => (cur === d ? null : d))}
          onMonthChange={setMonth}
        />
      </section>
      <div className="stack">
        <section className="card agenda">
          <SectionHead
            title={selected ? "Selected day" : "Upcoming activities"}
            sub={selected ? `${shortDate(selected).mon} ${shortDate(selected).day}` : `${MONTH_NAMES[mm - 1]} ${my}`}
          />
          {agenda.length === 0 ? (
            <div className="subtle">{selected ? "Nothing on this day." : "No upcoming activities this month."}</div>
          ) : (
            agenda.map((e) => <EventRow key={e.id} e={e} />)
          )}
          <div className="banner">
            <div className="row" style={{ alignItems: "flex-start", gap: 8 }}>
              <Icon name="Info" size={14} />
              <span>Sessions, test results, reports and film reviews are added to your calendar automatically.</span>
            </div>
          </div>
        </section>
        <section className="card">
          <SectionHead title="Recent history" sub="Completed and published" />
          {recent.length === 0 ? <div className="subtle">Nothing yet.</div> : recent.map((e) => <EventRow key={e.id} e={e} />)}
        </section>
      </div>
    </div>
  );
}
