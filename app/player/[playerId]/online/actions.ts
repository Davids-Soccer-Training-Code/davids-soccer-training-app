"use server";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { expireDstState, forgetDstCodeAttempt } from "@/lib/dstOnline";

/** "Check connection": drop the cached DST state (and code memo) so the next render is fresh. */
export async function refreshDstConnection(playerIdParam: string): Promise<void> {
  // Same access rule as the page: staff, or the player's own family.
  const { player } = await requirePlayerPage(playerIdParam);
  forgetDstCodeAttempt(player.id);
  expireDstState(player.id);
}
