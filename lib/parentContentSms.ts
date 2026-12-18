import "server-only";

import { sql } from "@/db";
import { appUrl } from "@/lib/appUrl";
import { sendSmsViaTwilio } from "@/lib/twilio";
import { firstName, wrapParentSms } from "@/lib/bookingConfirmSms";

// Texts a parent when something new is waiting for them on their player's
// page: a session note, a development review, test results or a film analysis.
// Settings changes (position, shirt size, photo...) deliberately don't text.
//
// Only parents who can sign in to the app get one — the text is a link, and a
// link to a page they can't open is noise.

export type ParentContent =
  | { kind: "session_note" }
  | { kind: "review"; reviewType: "baseline" | "progress" | "final" }
  | { kind: "tests" }
  | { kind: "film" };

// One text per sitting: anything else of the same kind added to this player
// within this window is treated as part of the same batch.
export const CONTENT_SMS_WINDOW = "2 hours";

const REVIEW_LABEL = {
  baseline: "initial development review",
  progress: "progress review",
  final: "final development review",
} as const;

type Contact = { phone: string | null; app_enabled: boolean; player_name: string };

function buildMessage(content: ParentContent, player: string, playerId: number): string[] {
  const base = `/player/${playerId}`;
  switch (content.kind) {
    case "session_note":
      return [
        `📝 New session notes are in for ${player}! See what we worked on and what's next:`,
        appUrl(`${base}/training`),
      ];
    case "review":
      return [
        `📊 ${player}'s ${REVIEW_LABEL[content.reviewType]} is ready! A great look at how things are going:`,
        appUrl(`${base}/reviews`),
      ];
    case "tests":
      return [`📈 New test results just landed for ${player}! Check out the progress:`, appUrl(`${base}/progress`)];
    case "film":
      return [`🎥 ${player}'s film analysis is ready! Grab the popcorn and take a look:`, appUrl(`${base}/film`)];
  }
}

/**
 * Best-effort: awaited so the serverless function isn't killed mid-send, but a
 * Twilio or lookup failure never fails the save that triggered it.
 */
export async function textParentNewContent(crmPlayerId: number, content: ParentContent): Promise<void> {
  try {
    const rows = (await sql`
      SELECT pa.phone, pa.app_enabled, pl.name AS player_name
      FROM crm_players pl
      JOIN crm_parents pa ON pa.id = pl.parent_id
      WHERE pl.id = ${crmPlayerId}
      LIMIT 1
    `) as unknown as Contact[];
    const contact = rows[0];
    if (!contact?.phone || contact.app_enabled !== true) return;

    await sendSmsViaTwilio(wrapParentSms(buildMessage(content, firstName(contact.player_name), crmPlayerId)), {
      to: contact.phone,
    });
  } catch (e) {
    console.error("[parentContentSms] failed", e);
  }
}
