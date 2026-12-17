"use client";

import { useEffect, useState } from "react";
import { CalendarDays, MapPin } from "lucide-react";

type SessionRow = {
  source: "regular" | "first";
  sessionId: number;
  date: string;
  title: string | null;
  location: string | null;
};

export function PlayerSessions({ playerId }: { playerId: string }) {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/players/${playerId}/sessions`)
      .then((r) => r.json())
      .then((data: { sessions?: SessionRow[] } | null) => {
        if (Array.isArray(data?.sessions)) setSessions(data.sessions);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [playerId]);

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-gray-100" />
        ))}
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6 text-sm text-gray-600">
        No sessions recorded yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sessions.map((s) => {
        const date = new Date(s.date).toLocaleDateString("en-US", {
          weekday: "short",
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "America/Phoenix",
        });

        return (
          <div
            key={`${s.source}-${s.sessionId}`}
            className="flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50">
              <CalendarDays className="h-5 w-5 text-purple-600" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <div className="truncate text-sm font-semibold text-gray-900">
                  {s.title || "Training session"}
                </div>
                {s.source === "first" && (
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    First session
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-gray-500">{date}</div>
              {s.location && (
                <div className="mt-0.5 flex items-center gap-1 text-xs text-gray-500">
                  <MapPin className="h-3 w-3" />
                  {s.location}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
