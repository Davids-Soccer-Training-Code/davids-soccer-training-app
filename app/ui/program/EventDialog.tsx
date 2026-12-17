"use client";

import { useEffect, useRef } from "react";
import type { CalendarEvent } from "@/lib/program/rules";
import { Icon } from "./Icon";
import { KIND_TONE, Pill, shortDate } from "./bits";

export function EventDialog({ event, onClose }: { event: CalendarEvent | null; onClose: () => void }) {
  const onCloseRef = useRef(onClose);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const isOpen = event !== null;

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [isOpen]);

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
          <button ref={closeBtn} className="navbtn" type="button" aria-label="Close" onClick={onClose}>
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
