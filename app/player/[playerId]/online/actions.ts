"use server";

import { redirect } from "next/navigation";

import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor } from "@/lib/program/data";
import { expireDstState, forgetDstGrant, startDstConnect } from "@/lib/dstOnline";

/** "Try again" after DST Online was unreachable: drop the failure memo so the next render is fresh. */
export async function refreshDstConnection(playerIdParam: string): Promise<void> {
  const { player } = await requirePlayerPage(playerIdParam);
  forgetDstGrant(player.id);
  expireDstState(player.id);
}

/** Starts a DST Online connection and sends the browser to DST Online to confirm it. */
export async function connectDstOnline(playerIdParam: string): Promise<{ error: string } | null> {
  const { player } = await requirePlayerPage(playerIdParam);
  const snap = await loadProgramFor(player);
  const firstName = player.name.trim().split(/\s+/)[0] ?? "";
  const r = await startDstConnect(player.id, firstName, snap.pkg?.packageType === "complete_player_program");
  if (!r) return { error: "Couldn't start the connection. Try again." };
  if ("linked" in r) {
    expireDstState(player.id);
    redirect(`/player/${player.id}/online`);
  }
  redirect(r.url);
}
