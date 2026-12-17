import { NextRequest } from "next/server";
import { sql } from "@/db";
import { assertPlayerAccess } from "@/lib/playerAccess";

type ConversationRow = {
  id: string;
  player_id: string;
  last_response_id: string | null;
  last_message_at: string | null;
  created_at: string;
};

type MessageRow = {
  id: string;
  role: string;
  content: string;
  created_at: string;
  sequence_number: number;
  input_tokens: number | null;
  output_tokens: number | null;
};

// GET: Retrieve or create conversation
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  // Get or create conversation
  let rows = (await sql`
    SELECT id, crm_player_id::text AS player_id, last_response_id, last_message_at::text as last_message_at, created_at::text as created_at
    FROM player_conversations
    WHERE crm_player_id = ${crmPlayerId}
    LIMIT 1
  `) as unknown as ConversationRow[];

  let conversation = rows[0];

  // Create if doesn't exist
  if (!conversation) {
    rows = (await sql`
      INSERT INTO player_conversations (crm_player_id)
      VALUES (${crmPlayerId})
      ON CONFLICT (crm_player_id) DO UPDATE SET crm_player_id = EXCLUDED.crm_player_id
      RETURNING id, crm_player_id::text AS player_id, last_response_id, last_message_at::text as last_message_at, created_at::text as created_at
    `) as unknown as ConversationRow[];
    conversation = rows[0];
  }

  // Get message history
  const messages = (await sql`
    SELECT
      id, role, content, created_at::text as created_at, sequence_number,
      input_tokens, output_tokens
    FROM player_chat_messages
    WHERE conversation_id = ${conversation.id}
    ORDER BY sequence_number ASC
    LIMIT 1000
  `) as unknown as MessageRow[];

  return Response.json({ conversation, messages });
}

// DELETE: Reset conversation
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await ctx.params;
  const auth = await assertPlayerAccess(req, playerId);
  if (!auth.ok) return auth.res;
  const { crmPlayerId } = auth;

  // Delete conversation and all associated data (cascade will handle messages)
  await sql`
    DELETE FROM player_conversations
    WHERE crm_player_id = ${crmPlayerId}
  `;

  return Response.json({ ok: true });
}
