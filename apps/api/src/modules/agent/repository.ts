import { and, desc, eq, lt } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import {
  agentConversationMessages,
  agentConversations,
  agentMemories,
  userAgentCompanions,
} from "@/db/schema";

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

export async function getOrCreateDefaultAgentConversation(params: {
  db: ApiDb;
  id: string;
  userId: string;
  agentId: string;
  title: string;
  nowMs: number;
}) {
  const existing = await params.db
    .select()
    .from(agentConversations)
    .where(
      and(
        eq(agentConversations.userId, params.userId),
        eq(agentConversations.agentId, params.agentId),
      ),
    )
    .limit(1)
    .get();

  if (existing) return existing;

  await params.db
    .insert(agentConversations)
    .values({
      id: params.id,
      userId: params.userId,
      agentId: params.agentId,
      title: params.title,
      summary: null,
      messageCount: 0,
      lastMessageAtMs: null,
      createdAtMs: params.nowMs,
      updatedAtMs: params.nowMs,
    })
    .onConflictDoNothing({
      target: [agentConversations.userId, agentConversations.agentId],
    });

  const conversation = await params.db
    .select()
    .from(agentConversations)
    .where(
      and(
        eq(agentConversations.userId, params.userId),
        eq(agentConversations.agentId, params.agentId),
      ),
    )
    .limit(1)
    .get();

  if (!conversation) {
    throw new Error("Agent conversation could not be created");
  }

  return conversation;
}

export async function listAgentConversationMessages(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  beforeMs?: number;
  limit: number;
}) {
  const conditions = [
    eq(agentConversationMessages.userId, params.userId),
    eq(agentConversationMessages.agentId, params.agentId),
    eq(agentConversationMessages.conversationId, params.conversationId),
  ];

  if (params.beforeMs !== undefined) {
    conditions.push(lt(agentConversationMessages.createdAtMs, params.beforeMs));
  }

  const rows = await params.db
    .select()
    .from(agentConversationMessages)
    .where(and(...conditions))
    .orderBy(
      desc(agentConversationMessages.createdAtMs),
      desc(agentConversationMessages.id),
    )
    .limit(params.limit)
    .all();

  return rows.reverse();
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
      metadataJson: null,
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

export async function updateAgentConversationAfterMessage(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  summary: string | null;
  messageCount: number;
  lastMessageAtMs: number;
  nowMs: number;
}) {
  await params.db
    .update(agentConversations)
    .set({
      summary: params.summary,
      messageCount: params.messageCount,
      lastMessageAtMs: params.lastMessageAtMs,
      updatedAtMs: params.nowMs,
    })
    .where(
      and(
        eq(agentConversations.id, params.conversationId),
        eq(agentConversations.userId, params.userId),
        eq(agentConversations.agentId, params.agentId),
      ),
    )
    .run();
}

export async function listActiveAgentMemories(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  limit: number;
}) {
  return params.db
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
}

export async function insertAgentMemory(params: {
  db: ApiDb;
  id: string;
  userId: string;
  agentId: string;
  type: string;
  content: string;
  importance: number;
  sourceMessageId: string | null;
  nowMs: number;
}) {
  await params.db
    .insert(agentMemories)
    .values({
      id: params.id,
      userId: params.userId,
      agentId: params.agentId,
      type: params.type,
      content: params.content,
      importance: params.importance,
      status: "active",
      sourceMessageId: params.sourceMessageId,
      createdAtMs: params.nowMs,
      updatedAtMs: params.nowMs,
    })
    .run();
}

export async function saveLatestAgentAssistantMessage(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  text: string;
  nowMs: number;
}) {
  await params.db
    .update(userAgentCompanions)
    .set({
      lastAssistantMessage: params.text,
      lastActiveAtMs: params.nowMs,
      updatedAtMs: params.nowMs,
    })
    .where(
      and(
        eq(userAgentCompanions.id, params.agentId),
        eq(userAgentCompanions.userId, params.userId),
      ),
    )
    .run();
}

export function toAgentConversationMessageResponse(row: {
  id: string;
  conversationId: string;
  agentId: string;
  role: string;
  content: string;
  status: string;
  createdAtMs: number;
}) {
  return {
    id: row.id,
    conversationId: row.conversationId,
    agentId: row.agentId,
    role: row.role as "user" | "assistant",
    content: row.content,
    status: row.status as "completed" | "failed",
    createdAtMs: row.createdAtMs,
  };
}

export function getOldestMessageCursor(
  messages: Array<{ createdAtMs: number }>,
  requestedLimit: number,
) {
  if (messages.length < requestedLimit || messages.length === 0) {
    return null;
  }

  return String(messages[0]!.createdAtMs);
}
