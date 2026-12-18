import "server-only";
import { cache } from "react";

import { getDstState, grantDstProgram } from "@/lib/dstOnline";
import { hasProgramCourse, onlineLessonDates, resolveDst, type DstSnapshot } from "@/lib/dstOnlineParse";
import { onlineCalendarEvents, sortCalendar, type CalendarEvent } from "./rules";

// Request-scoped so a page and its children share one lookup. Only call this where DST Online data is
// shown (dashboard card, calendar, /online, admin overview): it can wait on the network.
const loadDstCached = cache(async (playerId: number, packageType: string | undefined): Promise<DstSnapshot> => {
  let state = await getDstState(playerId);
  // A connected program player without the course yet (joined the program after connecting).
  if (state?.link && packageType === "complete_player_program" && !hasProgramCourse(state)) {
    const fresh = await grantDstProgram(playerId);
    if (fresh) state = fresh;
  }
  return resolveDst(state);
});

export function loadDstFor(player: { id: number }, packageType: string | undefined): Promise<DstSnapshot> {
  return loadDstCached(player.id, packageType);
}

/** Adds DST Online lesson completions to a snapshot's events (which are built without them). */
export function withOnlineEvents(events: CalendarEvent[], dst: DstSnapshot): CalendarEvent[] {
  const online = onlineCalendarEvents(onlineLessonDates(dst));
  return online.length ? sortCalendar([...events, ...online]) : events;
}
