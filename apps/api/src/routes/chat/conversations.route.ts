import { zValidator } from "@hono/zod-validator";
import {
  buildSuccess,
  ChatPreferencesRequestSchema,
  RenameConversationRequestSchema,
  SubmitAgentMessageFeedbackRequestSchema,
  UpdateAgentMemoryRequestSchema,
} from "@repo/contracts";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getDb } from "@/db/client";
import { agentConversationMessages, agentConversations, agentMemories } from "@/db/schema";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import {
  encodeCursor, ensureCowCompanion, findOwnedConversation, listConversations,
  findAgentConversationMessageForFeedback, findUserAgentCompanionOwner,
  listAgentConversationMessages, toConversationItem, upsertAgentMessageFeedback,
  deleteAgentMessageFeedback,
  type PageCursor,
} from "@/modules/agent/repository";
import { markAgentCareEventsRead } from "@/modules/agent/proactive-care";
import { readMemoryWriteSummary } from "@/modules/agent/memory-write-status";
import { normalizeMemorySubject } from "@/modules/agent/memory-admission";
import {
  clearAgentMemories, deleteAgentMemory, setAgentMemoryEnabled, updateAgentMemory,
} from "@/modules/agent/memory-storage";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));

function parseCursor(value?: string): PageCursor | undefined {
  if (!value) return;
  const match = /^(\d+):([a-zA-Z0-9-]{1,160})$/.exec(value);
  if (!match || !Number.isSafeInteger(Number(match[1]))) {
    throw new HTTPException(400, { message: "无效的分页游标" });
  }
  return { time: Number(match[1]), id: match[2]! };
}

route.get("/workspace", async (c) => {
  const agent = await ensureCowCompanion(getDb(c.env.DB), c.get("auth").userId);
  return c.json(buildSuccess({
    agentId: agent.id,
    memoryEnabled: agent.memoryEnabled,
  }, createMeta()));
});

route.patch("/preferences", zValidator("json", ChatPreferencesRequestSchema), async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agent = await ensureCowCompanion(db, userId);
  const { memoryEnabled } = c.req.valid("json");
  await setAgentMemoryEnabled({ db, userId, agentId: agent.id, enabled: memoryEnabled });
  return c.json(buildSuccess({
    agentId: agent.id,
    memoryEnabled,
  }, createMeta()));
});

route.get("/conversations", async (c) => {
  const search = (c.req.query("q") ?? "").trim();
  if (search.length > 200) throw new HTTPException(400, { message: "搜索内容过长" });
  const data = await listConversations({
    db: getDb(c.env.DB), userId: c.get("auth").userId, search,
    cursor: parseCursor(c.req.query("cursor")), limit: 40,
  });
  return c.json(buildSuccess(data, createMeta()));
});

route.post("/conversations", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agent = await ensureCowCompanion(db, userId);
  const nowMs = Date.now();
  const row = await db.insert(agentConversations).values({
    id: crypto.randomUUID(), userId, agentId: agent.id, title: "新对话",
    createdAtMs: nowMs, updatedAtMs: nowMs,
  }).returning().get();
  return c.json(buildSuccess(toConversationItem(row!), createMeta()), 201);
});

route.post(
  "/inbox/:agentId/messages/:messageId/feedback",
  zValidator("json", SubmitAgentMessageFeedbackRequestSchema),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get("auth").userId;
    const agentId = c.req.param("agentId");
    const agent = await findUserAgentCompanionOwner(db, { userId, agentId });
    if (!agent) throw new HTTPException(404, { message: "消息不存在" });
    const message = await findAgentConversationMessageForFeedback({
      db,
      userId,
      agentId,
      messageId: c.req.param("messageId"),
    });
    if (!message) throw new HTTPException(404, { message: "消息不存在" });
    const payload = c.req.valid("json");
    const feedback = await upsertAgentMessageFeedback({
      db,
      id: crypto.randomUUID(),
      userId,
      agentId,
      conversationId: message.conversationId,
      messageId: message.id,
      rating: payload.rating,
      reason: payload.reason ?? null,
      note: payload.note?.trim() || null,
      nowMs: Date.now(),
    });
    return c.json(buildSuccess({ feedback }, createMeta()));
  },
);

route.delete("/inbox/:agentId/messages/:messageId/feedback", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agentId = c.req.param("agentId");
  const messageId = c.req.param("messageId");
  const agent = await findUserAgentCompanionOwner(db, { userId, agentId });
  const message = agent && await findAgentConversationMessageForFeedback({
    db, userId, agentId, messageId,
  });
  if (!message) throw new HTTPException(404, { message: "消息不存在" });
  await deleteAgentMessageFeedback({ db, userId, agentId, messageId });
  return c.json(buildSuccess({ deleted: true }, createMeta()));
});

route.get("/conversations/:id", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const conversation = await findOwnedConversation(db, userId, c.req.param("id"));
  if (!conversation) throw new HTTPException(404, { message: "对话不存在" });
  await markAgentCareEventsRead({
    db,
    userId,
    agentId: conversation.agentId,
    conversationId: conversation.id,
    nowMs: Date.now(),
  });
  const cursor = parseCursor(c.req.query("cursor"));
  const rows = await listAgentConversationMessages({
    db, userId, agentId: conversation.agentId, conversationId: conversation.id,
    beforeMs: cursor?.time, beforeId: cursor?.id, limit: 41,
  });
  const messages = rows.length > 40 ? rows.slice(1) : rows;
  const oldest = messages[0];
  return c.json(buildSuccess({
    conversation: toConversationItem(conversation),
    messages: messages.map((message) => ({
      id: message.id,
      conversationId: message.conversationId,
      agentId: message.agentId,
      role: message.role as "user" | "assistant",
      content: message.content,
      clientMessageId: message.clientMessageId,
      status: message.status as "completed" | "failed",
      createdAtMs: message.createdAtMs,
      feedback: message.feedback,
      memoryWrite: readMemoryWriteSummary(message.metadataJson),
    })),
    nextCursor: rows.length > 40 && oldest
      ? encodeCursor({ time: oldest.createdAtMs, id: oldest.id }) : null,
  }, createMeta()));
});

route.patch("/conversations/:id", zValidator("json", RenameConversationRequestSchema), async (c) => {
  const db = getDb(c.env.DB);
  const row = await db.update(agentConversations).set({
    title: c.req.valid("json").title, updatedAtMs: Date.now(),
  }).where(and(
    eq(agentConversations.id, c.req.param("id")),
    eq(agentConversations.userId, c.get("auth").userId),
  )).returning().get();
  if (!row) throw new HTTPException(404, { message: "对话不存在" });
  return c.json(buildSuccess(toConversationItem(row), createMeta()));
});

route.delete("/conversations/:id", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const conversation = await findOwnedConversation(db, userId, c.req.param("id"));
  if (!conversation) throw new HTTPException(404, { message: "对话不存在" });
  // Cascading messages detach memory provenance via ON DELETE SET NULL.
  await db.delete(agentConversations).where(and(
    eq(agentConversations.id, conversation.id), eq(agentConversations.userId, userId),
  )).run();
  return c.json(buildSuccess({ deleted: true }, createMeta()));
});

route.get("/memories", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agent = await ensureCowCompanion(db, userId);
  const cursor = parseCursor(c.req.query("cursor"));
  const rows = await db.select({
    memory: agentMemories,
    sourceMessage: {
      id: agentConversationMessages.id,
      role: agentConversationMessages.role,
      content: agentConversationMessages.content,
      createdAtMs: agentConversationMessages.createdAtMs,
    },
  }).from(agentMemories).leftJoin(agentConversationMessages, and(
    eq(agentConversationMessages.id, agentMemories.sourceMessageId),
    eq(agentConversationMessages.userId, userId),
    eq(agentConversationMessages.agentId, agent.id),
  )).where(and(
    eq(agentMemories.userId, userId),
    eq(agentMemories.agentId, agent.id),
    eq(agentMemories.status, "active"),
    cursor ? or(lt(agentMemories.updatedAtMs, cursor.time),
      and(eq(agentMemories.updatedAtMs, cursor.time), lt(agentMemories.id, cursor.id))) : undefined,
  )).orderBy(desc(agentMemories.updatedAtMs), desc(agentMemories.id)).limit(41).all();
  const memories = rows.slice(0, 40).map(({ memory, sourceMessage }) => ({
    ...memory, content: normalizeMemorySubject(memory.content), sourceMessage,
  }));
  const last = memories.at(-1);
  return c.json(buildSuccess({
    memories,
    nextCursor: rows.length > 40 && last ? encodeCursor({ time: last.updatedAtMs, id: last.id }) : null,
  }, createMeta()));
});

route.patch("/memories/:id", zValidator("json", UpdateAgentMemoryRequestSchema), async (c) => {
  const db = getDb(c.env.DB);
  const agent = await ensureCowCompanion(db, c.get("auth").userId);
  let row: boolean;
  try {
    row = await updateAgentMemory({
      db, userId: c.get("auth").userId, agentId: agent.id,
      memoryId: c.req.param("id"), changes: c.req.valid("json"),
    });
  } catch (error) {
    if (/UNIQUE constraint failed/iu.test(String(error instanceof Error ? error.cause ?? error.message : error))) {
      throw new HTTPException(409, { message: "已存在相同或冲突的有效记忆" });
    }
    throw error;
  }
  if (!row) throw new HTTPException(404, { message: "记忆不存在" });
  return c.json(buildSuccess({ updated: true }, createMeta()));
});

route.delete("/memories/:id", async (c) => {
  const db = getDb(c.env.DB);
  const agent = await ensureCowCompanion(db, c.get("auth").userId);
  const row = await deleteAgentMemory({
    db, userId: c.get("auth").userId, agentId: agent.id, memoryId: c.req.param("id"),
  });
  if (!row) throw new HTTPException(404, { message: "记忆不存在" });
  return c.json(buildSuccess({ deleted: true }, createMeta()));
});

route.delete("/memories", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agent = await ensureCowCompanion(db, userId);
  await clearAgentMemories({ db, userId, agentId: agent.id });
  return c.json(buildSuccess({ deleted: true }, createMeta()));
});

export default route;
