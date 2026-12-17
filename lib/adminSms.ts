import "server-only";
import { sql } from "@/db";
import { sendSmsViaTwilio } from "./twilio";
import { parseCrmPlayerId } from "./playerIdentityRules";

type ContactRow = { phone: string | null; name: string | null; player_name: string };

// TEMP: accepts the old string ids until Task 9 narrows it to number.
export async function getPlayerContact(
  crmPlayerId: number | string
): Promise<ContactRow | null> {
  const id = typeof crmPlayerId === "number" ? crmPlayerId : parseCrmPlayerId(crmPlayerId);
  if (id === null) return null;
  const rows = (await sql`
    SELECT pa.phone, pa.name, pl.name AS player_name
    FROM crm_players pl
    JOIN crm_parents pa ON pa.id = pl.parent_id
    WHERE pl.id = ${id}
    LIMIT 1
  `) as unknown as ContactRow[];
  return rows[0] ?? null;
}

export function fireAdminSms(phone: string, message: string) {
  Promise.resolve()
    .then(async () => {
      await sendSmsViaTwilio(message, { to: phone });
    })
    .catch(() => {});
}
