"use client";

import { useEffect } from "react";
import type { CalendarEvent } from "@/lib/program/rules";
import { Icon } from "./Icon";
import { KIND_TONE, Pill, shortDate } from "./bits";

export function EventDialog({ event, onClose }: { event: CalendarEvent | null; onClose: () => void }) {
  useEffect(() => {
    if (!event) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [event, onClose]);

  if (!event) return null;
  const { mon, day } = shortDate(event.date);
  return (
    <div className="dialog-back open" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={event.fullTitle}
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="row spread">
          <h2>{event.fullTitle}</h2>
          <button className="navbtn" type="button" aria-label="Close" onClick={onClose}>
            <Icon name="X" size={15} />
          </button>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <Pill tone={KIND_TONE[event.kind]}>{event.status}</Pill>
          <span className="subtle">{`${mon} ${day}${event.time ? " · " + event.time : ""}`}</span>
        </div>
        <p>{event.detail}</p>
        <div className="actions">
          <button className="btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
