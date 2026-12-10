import { and, desc, eq, inArray, lt, or, isNull, sql } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import {
  agentConversationMessages,
  agentConversations,
  agentCareEvents,
  agentMessageFeedbacks,
  agentMemories,
  userAgentCompanions,
} from "@/db/schema";
import { sonSimulatorScript } from "./son-simulator-script";
import { normalizeMemorySubject } from "./memory-admission";

export type StoredAgentMessageFeedback = {
  id: string;
  userId: string;
  agentId: string;
  conversationId: string;
  messageId: string;
  rating: "positive" | "negative";
  reason: string | null;
  note: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  messageContent: string;
};

/**
 * Finds an Agent that belongs to the current user and is available for use.
 *
 * Agent ownership is part of every memory and conversation read path. Keeping
 * the user predicate in this repository method makes it harder for callers to
 * accidentally authorize an Agent by id alone.
 */
export async function findUserAgentCompanionOwner(
  db: ApiDb,
  params: { userId: string; agentId: string },
) {
  return db
    .select()
    .from(userAgentCompanions)
    .where(
      and(
        eq(userAgentCompanions.id, params.agentId),
        eq(userAgentCompanions.userId, params.userId),
        eq(userAgentCompanions.status, "active"),
      ),
    )
    .limit(1)
    .get();
}

export async function ensureCowCompanion(db: ApiDb, userId: string) {
  const predicate = and(
    eq(userAgentCompanions.userId, userId),
    eq(userAgentCompanions.handle, "cow"),
  );
  const existing = await db.select().from(userAgentCompanions).where(predicate).get();
  if (existing && existing.defaultPrompt === sonSimulatorScript.defaultPrompt) {
    const legacyPreset = await db.$client.prepare(`
      SELECT id FROM agent_memories
      WHERE user_id = ? AND agent_id = ? AND type = 'preset_family'
        AND (content LIKE '[family_context] %' OR content LIKE '[relationship_context] %')
      LIMIT 1
    `).bind(existing.userId, existing.id).first();
    if (!legacyPreset) return existing;
    await syncSonSimulator(db, existing, true);
    return (await db.select().from(userAgentCompanions).where(predicate).get())!;
  }
  if (existing) {
    await syncSonSimulator(db, existing, true);
    return (await db.select().from(userAgentCompanions).where(predicate).get())!;
  }
  const nowMs = Date.now();
  await db.insert(userAgentCompanions).values({
    id: crypto.randomUUID(), userId, name: sonSimulatorScript.name, handle: "cow",
    headline: sonSimulatorScript.headline,
    relationship: sonSimulatorScript.relationship,
    topic: sonSimulatorScript.topic,
    chemistry: sonSimulatorScript.chemistry,
    chemistryLabel: sonSimulatorScript.chemistryLabel,
    rhythm: sonSimulatorScript.rhythm,
    profileNote: sonSimulatorScript.profileNote,
    defaultPrompt: sonSimulatorScript.defaultPrompt,
    guardrailsPrompt: sonSimulatorScript.guardrailsPrompt,
    createdAtMs: nowMs, updatedAtMs: nowMs,
  }).onConflictDoNothing();
  const agent = await db.select().from(userAgentCompanions).where(predicate).get();
  if (!agent) throw new Error("Cow could not be initialized");
  await syncSonSimulator(db, agent, true);
  return (await db.select().from(userAgentCompanions).where(predicate).get())!;
}

async function syncSonSimulator(
  db: ApiDb,
  agent: typeof userAgentCompanions.$inferSelect,
  seedMemories: boolean,
) {
  const nowMs = Date.now();
  await db.update(userAgentCompanions).set({
    name: sonSimulatorScript.name,
    headline: sonSimulatorScript.headline,
    relationship: sonSimulatorScript.relationship,
    topic: sonSimulatorScript.topic,
    chemistry: sonSimulatorScript.chemistry,
    chemistryLabel: sonSimulatorScript.chemistryLabel,
    rhythm: sonSimulatorScript.rhythm,
    profileNote: sonSimulatorScript.profileNote,
    defaultPrompt: sonSimulatorScript.defaultPrompt,
    guardrailsPrompt: sonSimulatorScript.guardrailsPrompt,
    updatedAtMs: nowMs,
  }).where(eq(userAgentCompanions.id, agent.id)).run();

  if (!seedMemories) return;
  // Older deployments stored the internal seed subtype in visible content.
  // Keep the stable preset type and remove those implementation labels.
  await db.$client.prepare(`
    UPDATE agent_memories
    SET content = TRIM(
      CASE
        WHEN content LIKE '[family_context] %' THEN SUBSTR(content, 18)
        WHEN content LIKE '[relationship_context] %' THEN SUBSTR(content, 23)
        ELSE content
      END
    ),
    updated_at_ms = ?
    WHERE user_id = ? AND agent_id = ? AND type = 'preset_family'
      AND (content LIKE '[family_context] %' OR content LIKE '[relationship_context] %')
  `).bind(nowMs, agent.userId, agent.id).run();
  const existingPreset = await db.$client.prepare(
    "SELECT id FROM agent_memories WHERE user_id = ? AND agent_id = ? AND type = 'preset_family' LIMIT 1",
  ).bind(agent.userId, agent.id).first();
  if (existingPreset) return;
  for (const memory of sonSimulatorScript.defaultMemories) {
    const key = memory.content.replace(/[\s，。！？、,.!?：:；;]+/gu, "");
    await db.$client.prepare(`
      INSERT INTO agent_memories
        (id,user_id,agent_id,type,content,normalized_key,importance,status,created_at_ms,updated_at_ms)
      VALUES (?,?,?,?,?,?,?,'active',?,?)
      ON CONFLICT DO NOTHING
    `).bind(
      crypto.randomUUID(), agent.userId, agent.id, "preset_family",
      memory.content, key, memory.importance, nowMs, nowMs,
    ).run();
  }
}

export async function findOwnedConversation(db: ApiDb, userId: string, id: string) {
  return db.select().from(agentConversations).where(and(
    eq(agentConversations.id, id),
    eq(agentConversations.userId, userId),
  )).get();
}

export function getInboxRelationshipStage(messageCount: number) {
  if (messageCount >= 80) return "亲密连结";
  if (messageCount >= 36) return "稳定信任";
  if (messageCount >= 16) return "舒适陪伴";
  if (messageCount >= 6) return "升温熟悉";
  return "初识破冰";
}

export function toConversationItem(
  row: typeof agentConversations.$inferSelect,
  extras?: { lastMessage?: string | null; hasUnreadCareEvent?: boolean },
) {
  return {
    id: row.id, agentId: row.agentId, title: row.title || "新对话",
    messageCount: row.messageCount, updatedAtMs: row.updatedAtMs,
    relationship: getInboxRelationshipStage(row.messageCount),
    lastMessage: extras?.lastMessage ?? null,
    hasUnreadCareEvent: extras?.hasUnreadCareEvent ?? false,
  };
}

export type PageCursor = { time: number; id: string };

export function encodeCursor(cursor: PageCursor) {
  return `${cursor.time}:${cursor.id}`;
}

export async function listConversations(params: {
  db: ApiDb; userId: string; search: string; cursor?: PageCursor; limit: number;
}) {
  const conditions = [eq(agentConversations.userId, params.userId)];
  if (params.cursor) {
    conditions.push(or(
      lt(agentConversations.updatedAtMs, params.cursor.time),
      and(eq(agentConversations.updatedAtMs, params.cursor.time), lt(agentConversations.id, params.cursor.id)),
    )!);
  }
  if (params.search) {
    const pattern = `%${params.search.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(sql`(
      ${agentConversations.title} LIKE ${pattern} ESCAPE '\\'
      OR EXISTS (
        SELECT 1 FROM agent_conversation_messages m
        WHERE m.conversation_id = ${agentConversations.id}
          AND m.user_id = ${params.userId}
          AND m.content LIKE ${pattern} ESCAPE '\\'
      )
    )`);
  }
  const rows = await params.db.select().from(agentConversations)
    .where(and(...conditions))
    .orderBy(desc(agentConversations.updatedAtMs), desc(agentConversations.id))
    .limit(params.limit + 1).all();
  const page = rows.slice(0, params.limit);
  const latestMessages = await Promise.all(
    page.map(async (conversation) =>
      params.db
        .select({ content: agentConversationMessages.content })
        .from(agentConversationMessages)
        .where(
          and(
            eq(agentConversationMessages.conversationId, conversation.id),
            eq(agentConversationMessages.status, "completed"),
          ),
        )
        .orderBy(
          desc(agentConversationMessages.createdAtMs),
          desc(agentConversationMessages.id),
        )
        .limit(1)
        .get(),
    ),
  );
  const unreadCareConversationIds = new Set<string>();
  try {
    if (page.length === 0) {
      return {
        conversations: [],
        nextCursor: null,
      };
    }
    const unreadRows = await params.db
      .select({ conversationId: agentCareEvents.conversationId })
      .from(agentCareEvents)
      .where(
        and(
          eq(agentCareEvents.userId, params.userId),
          inArray(
            agentCareEvents.conversationId,
            page.map((conversation) => conversation.id),
          ),
          eq(agentCareEvents.status, "generated"),
          isNull(agentCareEvents.readAtMs),
        ),
      )
      .groupBy(agentCareEvents.conversationId)
      .all();
    unreadRows.forEach((row) => unreadCareConversationIds.add(row.conversationId));
  } catch (error) {
    console.warn("Agent care unread state is unavailable", error);
  }
  const last = page.at(-1);
  return {
    conversations: page.map((conversation, index) =>
      toConversationItem(conversation, {
        lastMessage: latestMessages[index]?.content ?? null,
        hasUnreadCareEvent: unreadCareConversationIds.has(conversation.id),
      }),
    ),
    nextCursor: rows.length > params.limit && last
      ? encodeCursor({ time: last.updatedAtMs, id: last.id }) : null,
  };
}

export async function acquireConversationTurn(db: ApiDb, userId: string, id: string, turnId: string) {
  const nowMs = Date.now();
  const row = await db.update(agentConversations).set({
    activeTurnId: turnId, activeTurnStartedAtMs: nowMs,
  }).where(and(
    eq(agentConversations.id, id),
    eq(agentConversations.userId, userId),
    or(isNull(agentConversations.activeTurnId), lt(agentConversations.activeTurnStartedAtMs, nowMs - 180_000)),
  )).returning({ id: agentConversations.id }).get();
  return Boolean(row);
}

export async function releaseConversationTurn(db: ApiDb, id: string, turnId: string) {
  await db.update(agentConversations).set({
    activeTurnId: null, activeTurnStartedAtMs: null,
  }).where(and(eq(agentConversations.id, id), eq(agentConversations.activeTurnId, turnId))).run();
}

export async function listAgentConversationMessages(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  beforeMs?: number;
  beforeId?: string;
  completedOnly?: boolean;
  limit: number;
}) {
  const conditions = [
    eq(agentConversationMessages.userId, params.userId),
    eq(agentConversationMessages.agentId, params.agentId),
    eq(agentConversationMessages.conversationId, params.conversationId),
    params.completedOnly ? eq(agentConversationMessages.status, "completed") : undefined,
  ];

  if (params.beforeMs !== undefined) {
    conditions.push(params.beforeId ? or(
      lt(agentConversationMessages.createdAtMs, params.beforeMs),
      and(eq(agentConversationMessages.createdAtMs, params.beforeMs), lt(agentConversationMessages.id, params.beforeId)),
    )! : lt(agentConversationMessages.createdAtMs, params.beforeMs));
  }

  const rows = await params.db
    .select({
      id: agentConversationMessages.id,
      conversationId: agentConversationMessages.conversationId,
      userId: agentConversationMessages.userId,
      agentId: agentConversationMessages.agentId,
      role: agentConversationMessages.role,
      content: agentConversationMessages.content,
      status: agentConversationMessages.status,
      clientMessageId: agentConversationMessages.clientMessageId,
      metadataJson: agentConversationMessages.metadataJson,
      createdAtMs: agentConversationMessages.createdAtMs,
      feedbackRating: agentMessageFeedbacks.rating,
      feedbackReason: agentMessageFeedbacks.reason,
      feedbackNote: agentMessageFeedbacks.note,
      feedbackUpdatedAtMs: agentMessageFeedbacks.updatedAtMs,
    })
    .from(agentConversationMessages)
    .leftJoin(
      agentMessageFeedbacks,
      and(
        eq(agentMessageFeedbacks.userId, params.userId),
        eq(agentMessageFeedbacks.messageId, agentConversationMessages.id),
      ),
    )
    .where(and(...conditions))
    .orderBy(
      desc(agentConversationMessages.createdAtMs),
      desc(agentConversationMessages.id),
    )
    .limit(params.limit)
    .all();

  return rows.reverse().map((row) => ({
    ...row,
    feedback:
      (row.feedbackRating === "positive" || row.feedbackRating === "negative") &&
      typeof row.feedbackUpdatedAtMs === "number"
        ? {
            rating: row.feedbackRating,
            reason: row.feedbackReason,
            note: row.feedbackNote,
            updatedAtMs: row.feedbackUpdatedAtMs,
          }
        : null,
  }));
}

export async function findAgentConversationMessageForFeedback(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  messageId: string;
}) {
  return params.db
    .select()
    .from(agentConversationMessages)
    .where(
      and(
        eq(agentConversationMessages.id, params.messageId),
        eq(agentConversationMessages.userId, params.userId),
        eq(agentConversationMessages.agentId, params.agentId),
        eq(agentConversationMessages.role, "assistant"),
        eq(agentConversationMessages.status, "completed"),
      ),
    )
    .limit(1)
    .get();
}

export async function upsertAgentMessageFeedback(params: {
  db: ApiDb;
  id: string;
  userId: string;
  agentId: string;
  conversationId: string;
  messageId: string;
  rating: "positive" | "negative";
  reason: string | null;
  note: string | null;
  nowMs: number;
}) {
  await params.db
    .insert(agentMessageFeedbacks)
    .values({
      id: params.id,
      userId: params.userId,
      agentId: params.agentId,
      conversationId: params.conversationId,
      messageId: params.messageId,
      rating: params.rating,
      reason: params.reason,
      note: params.note,
      createdAtMs: params.nowMs,
      updatedAtMs: params.nowMs,
    })
    .onConflictDoUpdate({
      target: [agentMessageFeedbacks.userId, agentMessageFeedbacks.messageId],
      set: {
        rating: params.rating,
        reason: params.reason,
        note: params.note,
        updatedAtMs: params.nowMs,
      },
    })
    .run();

  const row = await params.db
    .select()
    .from(agentMessageFeedbacks)
    .where(
      and(
        eq(agentMessageFeedbacks.userId, params.userId),
        eq(agentMessageFeedbacks.messageId, params.messageId),
      ),
    )
    .limit(1)
    .get();
  if (!row) throw new Error("Agent message feedback could not be saved");
  return {
    rating: row.rating as "positive" | "negative",
    reason: row.reason,
    note: row.note,
    updatedAtMs: row.updatedAtMs,
  };
}

export async function deleteAgentMessageFeedback(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  messageId: string;
}) {
  await params.db.delete(agentMessageFeedbacks).where(and(
    eq(agentMessageFeedbacks.userId, params.userId),
    eq(agentMessageFeedbacks.agentId, params.agentId),
    eq(agentMessageFeedbacks.messageId, params.messageId),
  )).run();
}

export async function listRecentAgentMessageFeedbacks(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  limit: number;
}): Promise<StoredAgentMessageFeedback[]> {
  const rows = await params.db
    .select({
      id: agentMessageFeedbacks.id,
      userId: agentMessageFeedbacks.userId,
      agentId: agentMessageFeedbacks.agentId,
      conversationId: agentMessageFeedbacks.conversationId,
      messageId: agentMessageFeedbacks.messageId,
      rating: agentMessageFeedbacks.rating,
      reason: agentMessageFeedbacks.reason,
      note: agentMessageFeedbacks.note,
      createdAtMs: agentMessageFeedbacks.createdAtMs,
      updatedAtMs: agentMessageFeedbacks.updatedAtMs,
      messageContent: agentConversationMessages.content,
    })
    .from(agentMessageFeedbacks)
    .innerJoin(
      agentConversationMessages,
      and(
        eq(agentConversationMessages.id, agentMessageFeedbacks.messageId),
        eq(agentConversationMessages.userId, params.userId),
        eq(agentConversationMessages.agentId, params.agentId),
        eq(agentConversationMessages.role, "assistant"),
        eq(agentConversationMessages.status, "completed"),
      ),
    )
    .where(
      and(
        eq(agentMessageFeedbacks.userId, params.userId),
        eq(agentMessageFeedbacks.agentId, params.agentId),
      ),
    )
    .orderBy(
      desc(agentMessageFeedbacks.updatedAtMs),
      desc(agentMessageFeedbacks.id),
    )
    .limit(Math.max(0, Math.min(params.limit, 20)))
    .all();

  return rows
    .filter(
      (row): row is StoredAgentMessageFeedback =>
        row.rating === "positive" || row.rating === "negative",
    );
}

export async function insertAgentConversationMessage(params: {
  db: ApiDb;
  id: string;
  conversationId: string;
  userId: string;
  agentId: string;
  role: "user" | "assistant";
  content: string;
  status: "completed" | "failed";
  clientMessageId?: string;
  metadataJson?: string;
  nowMs: number;
}) {
  const clientMessageId = params.clientMessageId?.trim() || undefined;

  if (clientMessageId) {
    const existing = await params.db
      .select()
      .from(agentConversationMessages)
      .where(
        and(
          eq(agentConversationMessages.conversationId, params.conversationId),
          eq(agentConversationMessages.clientMessageId, clientMessageId),
        ),
      )
      .limit(1)
      .get();

    if (existing) {
      return { row: existing, inserted: false };
    }
  }

  await params.db
    .insert(agentConversationMessages)
    .values({
      id: params.id,
      conversationId: params.conversationId,
      userId: params.userId,
      agentId: params.agentId,
      role: params.role,
      content: params.content,
      status: params.status,
      clientMessageId,
      metadataJson: params.metadataJson ?? null,
      createdAtMs: params.nowMs,
    })
    .onConflictDoNothing();

  const row = await params.db
    .select()
    .from(agentConversationMessages)
    .where(
      clientMessageId
        ? and(
            eq(agentConversationMessages.conversationId, params.conversationId),
            eq(agentConversationMessages.clientMessageId, clientMessageId),
          )
        : eq(agentConversationMessages.id, params.id),
    )
    .limit(1)
    .get();

  if (!row) {
    throw new Error("Agent conversation message could not be created");
  }

  return {
    row,
    inserted: row.id === params.id,
  };
}

export async function listActiveAgentMemories(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  limit: number;
}) {
  const rows = await params.db
    .select()
    .from(agentMemories)
    .where(
      and(
        eq(agentMemories.userId, params.userId),
        eq(agentMemories.agentId, params.agentId),
        eq(agentMemories.status, "active"),
      ),
    )
    .orderBy(desc(agentMemories.importance), desc(agentMemories.updatedAtMs))
    .limit(params.limit)
    .all();
  return rows.map((row) => ({ ...row, content: normalizeMemorySubject(row.content) }));
}

export function toAgentConversationMessageResponse(row: {
  id: string;
  conversationId: string;
  agentId: string;
  role: string;
  content: string;
  status: string;
  createdAtMs: number;
  feedback?: {
    rating: "positive" | "negative";
    reason: string | null;
    note: string | null;
    updatedAtMs: number;
  } | null;
}) {
  return {
    id: row.id,
    conversationId: row.conversationId,
    agentId: row.agentId,
    role: row.role as "user" | "assistant",
    content: row.content,
    status: row.status as "completed" | "failed",
    createdAtMs: row.createdAtMs,
    feedback: row.feedback ?? null,
  };
}
