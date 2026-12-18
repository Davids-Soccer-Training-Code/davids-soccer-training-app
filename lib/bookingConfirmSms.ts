import "server-only";

import { sendSmsViaTwilio } from "@/lib/twilio";
import { COACH_LABELS } from "@/lib/bookingSchedule";

/** "14:30" → "2:30 PM" */
export function fmtTime(t: string) {
  const [hStr, mStr] = t.split(":");
  const h = Number(hStr);
  const ampm = h < 12 ? "AM" : "PM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr} ${ampm}`;
}

// Same opening and footer as the CRM's parent texts. Replies to this number
// aren't seen, so the footer points families at Coach David's own line.
export const PARENT_SMS_PREFIX = "⚽ David's Soccer Training";
export const PARENT_SMS_SUFFIX =
  "Questions? Text or call Coach David at 720-612-2979 (replies to this number aren't seen).";

export function wrapParentSms(lines: string[]): string {
  const body = lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  return [PARENT_SMS_PREFIX, ...body, PARENT_SMS_SUFFIX].join("\n");
}

export function firstName(name: string): string {
  const trimmed = name.trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}

/** "2026-12-18" → "Fri, Dec 18" */
export function fmtSlotDate(slotDate: string): string {
  return new Date(slotDate + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export type BookingConfirmation = {
  parent_name: string;
  player_name: string;
  phone: string | null;
  coach: string | null;
  /** "YYYY-MM-DD" */
  slot_date: string;
  /** "HH:MM" */
  slot_start: string;
};

/**
 * Text the parent that their session is on. Best-effort: a Twilio failure must
 * never roll back a session that the CRM has already created.
 */
export async function sendBookingConfirmationSms(row: BookingConfirmation): Promise<void> {
  if (!row.phone) return;

  const coachLabel = COACH_LABELS[row.coach ?? "david"] ?? "Coach David";

  await sendSmsViaTwilio(
    wrapParentSms([
      `🎉 You're all set, ${firstName(row.parent_name)}! ${firstName(row.player_name)}'s session with ${coachLabel} is confirmed for ${fmtSlotDate(row.slot_date)} at ${fmtTime(row.slot_start)}.`,
      "We'll text a reminder before it starts. See you there! ⚽",
    ]),
    { to: row.phone }
  ).catch(() => {});
}

/**
 * Tell the parent their request landed and what happens next. Best-effort,
 * like the confirmation.
 */
export async function sendBookingRequestReceivedSms(row: BookingConfirmation): Promise<void> {
  if (!row.phone) return;
  const coachLabel = COACH_LABELS[row.coach ?? "david"] ?? "Coach David";

  await sendSmsViaTwilio(
    wrapParentSms([
      `🙌 Thanks, ${firstName(row.parent_name)}! We got your request for ${firstName(row.player_name)} with ${coachLabel} on ${fmtSlotDate(row.slot_date)} at ${fmtTime(row.slot_start)}.`,
      "We'll text you as soon as it's confirmed. ⚽",
    ]),
    { to: row.phone }
  ).catch(() => {});
}
