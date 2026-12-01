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
  if (existing) return existing;
  const nowMs = Date.now();
  await db.insert(userAgentCompanions).values({
    id: crypto.randomUUID(), userId, name: "Cow", handle: "cow",
    headline: "陪你聊聊日常，也一起理清想法",
    relationship: "AI 陪伴助手", topic: "日常聊天",
    chemistry: "", chemistryLabel: "", rhythm: "自然、温和、克制",
    profileNote: "尊重用户的表达节奏，不假装真人，不主动建立恋爱关系。",
    createdAtMs: nowMs, updatedAtMs: nowMs,
  }).onConflictDoNothing();
  const agent = await db.select().from(userAgentCompanions).where(predicate).get();
  if (!agent) throw new Error("Cow could not be initialized");
  return agent;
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
