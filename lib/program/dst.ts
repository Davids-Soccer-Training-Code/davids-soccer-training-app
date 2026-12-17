import "server-only";
import { cache } from "react";

import { ensureDstCode, getDstState } from "@/lib/dstOnline";
import { onlineLessonDates, resolveDst, type DstSnapshot } from "@/lib/dstOnlineParse";
import { onlineCalendarEvents, sortCalendar, type CalendarEvent } from "./rules";

// Request-scoped so a page and its children share one lookup. Keyed on
// primitives, like loadProgramFor. Only call this where DST Online data is
// shown (dashboard card, calendar, /online, admin overview): it can wait on
// the network, so layouts and APIs must not depend on it.
const loadDstCached = cache(async (playerId: number, packageType: string | undefined): Promise<DstSnapshot> => {
  let state = null;
  let newCode: string | null = null;
  if (packageType === "complete_player_program") {
    state = await getDstState(playerId);
    // Only when the GET succeeded; ensureDstCode remembers attempts so renders don't repeat the POST.
    if (state && !state.link && !state.code) {
      const r = await ensureDstCode(playerId);
      // DST Online says the player is linked: our cached state was stale, use the fresh one.
      if (r.linkedState) state = r.linkedState;
      else newCode = r.code;
    }
  }
  return resolveDst(packageType, state, newCode);
});

export function loadDstFor(player: { id: number }, packageType: string | undefined): Promise<DstSnapshot> {
  return loadDstCached(player.id, packageType);
}

/** Adds DST Online lesson completions to a snapshot's events (which are built without them). */
export function withOnlineEvents(events: CalendarEvent[], dst: DstSnapshot): CalendarEvent[] {
  const online = onlineCalendarEvents(onlineLessonDates(dst));
  return online.length ? sortCalendar([...events, ...online]) : events;
}
