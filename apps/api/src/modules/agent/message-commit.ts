import type {
  AgentCareEvent,
  AgentCarePlan,
  AgentCareScene,
} from "@repo/contracts";
import type { ApiDb } from "@/db/client";

/**
 * All assistant sources commit their message and derived conversation state in
 * one D1 batch. D1 rolls the entire batch back when any statement fails.
 * Interactive turns hold a lease; care batches serialize in D1 and admit only
 * when the destination has no live interactive turn.
 */
export async function commitAssistantReply(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  turnId: string;
  messageId: string;
  replaceExisting: boolean;
  clientMessageId: string;
  content: string;
  status: "completed" | "failed";
  metadataJson: string;
  summary?: string;
  nowMs: number;
}) {
  const { db, userId, agentId, conversationId, turnId, messageId, nowMs } =
    params;
  const prepare = (query: string, ...values: unknown[]) =>
    db.$client.prepare(query).bind(...values);
  const lease = `EXISTS (SELECT 1 FROM agent_conversations c
    WHERE c.id = ? AND c.user_id = ? AND c.agent_id = ? AND c.active_turn_id = ?)`;
  const writeMessage = params.replaceExisting
    ? prepare(
        `UPDATE agent_conversation_messages
        SET content = ?, status = ?, metadata_json = ?, created_at_ms = ?
        WHERE id = ? AND user_id = ? AND conversation_id = ? AND ${lease}`,
        params.content,
        params.status,
        params.metadataJson,
        nowMs,
        messageId,
        userId,
        conversationId,
        conversationId,
        userId,
        agentId,
        turnId,
      )
    : prepare(
        `INSERT INTO agent_conversation_messages
        (id, user_id, agent_id, conversation_id, role, content, status,
         client_message_id, metadata_json, created_at_ms)
        SELECT ?, ?, ?, ?, 'assistant', ?, ?, ?, ?, ? WHERE ${lease}
        ON CONFLICT DO NOTHING`,
        messageId,
        userId,
        agentId,
        conversationId,
        params.content,
        params.status,
        params.clientMessageId,
        params.metadataJson,
        nowMs,
        conversationId,
        userId,
        agentId,
        turnId,
      );
  const hasMessage = `EXISTS (SELECT 1 FROM agent_conversation_messages m
    WHERE m.id = ? AND m.conversation_id = ? AND m.user_id = ?)`;
  const results = await db.$client.batch([
    writeMessage,
    prepare(
      `UPDATE agent_conversations SET
        summary = CASE WHEN ? = 1 THEN ? ELSE summary END,
        message_count = (SELECT COUNT(*) FROM agent_conversation_messages m WHERE m.conversation_id = ?),
        last_message_at_ms = ?, updated_at_ms = ?
        WHERE id = ? AND user_id = ? AND active_turn_id = ? AND ${hasMessage}`,
      params.summary === undefined ? 0 : 1,
      params.summary ?? null,
      conversationId,
      nowMs,
      nowMs,
      conversationId,
      userId,
      turnId,
      messageId,
      conversationId,
      userId,
    ),
    prepare(
      `UPDATE user_agent_companions
        SET last_assistant_message = ?, last_active_at_ms = ?, updated_at_ms = ?
        WHERE id = ? AND user_id = ? AND ${hasMessage} AND ${lease}`,
      params.content,
      nowMs,
      nowMs,
      agentId,
      userId,
      messageId,
      conversationId,
      userId,
      conversationId,
      userId,
      agentId,
      turnId,
    ),
  ]);
  return results[0]!.meta.changes > 0;
}

export async function commitProactiveCare(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  plan: AgentCarePlan;
  scene: AgentCareScene;
  sceneLabel: string;
  message: string;
  nowMs: number;
}): Promise<AgentCareEvent | null> {
  const { db, userId, agentId, plan, scene, message, nowMs } = params;
  const eventId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const prepare = (query: string, ...values: unknown[]) =>
    db.$client.prepare(query).bind(...values);
  const results = await db.$client.batch([
    prepare(
      `INSERT INTO agent_conversations
        (id, user_id, agent_id, title, created_at_ms, updated_at_ms)
        SELECT ?, ?, ?, '主动关怀', ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM agent_conversations WHERE user_id = ? AND agent_id = ?)`,
      crypto.randomUUID(),
      userId,
      agentId,
      nowMs,
      nowMs,
      userId,
      agentId,
    ),
    prepare(
      `INSERT INTO agent_conversation_messages
        (id, user_id, agent_id, conversation_id, role, content, status, metadata_json, created_at_ms)
        SELECT ?, ?, ?, c.id, 'assistant', ?, 'completed', ?,
               max(?, coalesce(c.last_message_at_ms + 1, ?))
        FROM agent_conversations c
        WHERE c.id = (SELECT id FROM agent_conversations WHERE user_id = ? AND agent_id = ?
                      ORDER BY updated_at_ms DESC, id DESC LIMIT 1)
          AND (c.active_turn_id IS NULL OR c.active_turn_started_at_ms < ?)`,
      messageId,
      userId,
      agentId,
      message,
      JSON.stringify({
        source: "proactive_care",
        scene,
        sceneLabel: params.sceneLabel,
        tone: plan.tone,
      }),
      nowMs,
      nowMs,
      userId,
      agentId,
      nowMs - 180_000,
    ),
    prepare(
      `INSERT INTO agent_care_events
        (id, user_id, agent_id, care_plan_id, conversation_id, message_id, scene,
         status, message, metadata_json, generated_at_ms, read_at_ms)
        SELECT ?, ?, ?, ?, m.conversation_id, m.id, ?, 'generated', ?, ?, m.created_at_ms, NULL
        FROM agent_conversation_messages m WHERE m.id = ?`,
      eventId,
      userId,
      agentId,
      plan.id,
      scene,
      message,
      JSON.stringify({
        frequency: plan.frequency,
        preferredTime: plan.preferredTime,
      }),
      messageId,
    ),
    prepare(
      `UPDATE agent_conversations SET
        message_count = (SELECT COUNT(*) FROM agent_conversation_messages m
                         WHERE m.conversation_id = agent_conversations.id),
        last_message_at_ms = (SELECT created_at_ms FROM agent_conversation_messages WHERE id = ?),
        updated_at_ms = (SELECT created_at_ms FROM agent_conversation_messages WHERE id = ?)
        WHERE id = (SELECT conversation_id FROM agent_conversation_messages WHERE id = ?)`,
      messageId,
      messageId,
      messageId,
    ),
    prepare(
      `UPDATE user_agent_companions
        SET last_assistant_message = ?,
            last_active_at_ms = (SELECT created_at_ms FROM agent_conversation_messages WHERE id = ?),
            updated_at_ms = (SELECT created_at_ms FROM agent_conversation_messages WHERE id = ?)
        WHERE id = ? AND user_id = ?
          AND EXISTS (SELECT 1 FROM agent_care_events WHERE id = ?)`,
      message,
      messageId,
      messageId,
      agentId,
      userId,
      eventId,
    ),
    prepare(
      "SELECT conversation_id, generated_at_ms FROM agent_care_events WHERE id = ?",
      eventId,
    ),
  ]);
  const row = results.at(-1)?.results[0] as
    { conversation_id: string; generated_at_ms: number } | undefined;
  if (!row) return null;
  return {
    id: eventId,
    agentId,
    carePlanId: plan.id,
    conversationId: row.conversation_id,
    messageId,
    scene,
    status: "generated",
    message,
    generatedAtMs: row.generated_at_ms,
    readAtMs: null,
  };
}
