import {
  AgentConversationMessagesPageSchema,
  AgentConversationResponseSchema,
  buildSuccess,
} from "@repo/contracts";
import { Hono } from "hono";
import { getDb } from "@/db/client";
import {
  findUserAgentCompanionOwner,
  getOldestMessageCursor,
  getOrCreateDefaultAgentConversation,
  listAgentConversationMessages,
  toAgentConversationMessageResponse,
} from "@/modules/agent/repository";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";
import { HTTPException } from "hono/http-exception";

const initialHistoryLimit = 40;

const inboxHistoryRoute = new Hono<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>();

inboxHistoryRoute.use("*", requireAuth({ application: "web" }));

async function requireOwnedAgentConversation(params: {
  db: ReturnType<typeof getDb>;
  userId: string;
  agentId: string;
}) {
  const agent = await findUserAgentCompanionOwner(params.db, {
    userId: params.userId,
    agentId: params.agentId,
  });

  if (!agent) {
    throw new HTTPException(404, { message: "Agent is not available" });
  }

  const conversation = await getOrCreateDefaultAgentConversation({
    db: params.db,
    id: crypto.randomUUID(),
    userId: params.userId,
    agentId: params.agentId,
    title: agent.name,
    nowMs: Date.now(),
  });

  return { agent, conversation };
}

function parseCursor(value: string | undefined) {
  if (value === undefined || value.trim() === "") return undefined;

  const cursor = Number(value);
  if (!Number.isSafeInteger(cursor) || cursor < 0) {
    throw new HTTPException(400, {
      message: "cursor must be a non-negative integer timestamp",
    });
  }

  return cursor;
}

async function readMessages(params: {
  db: ReturnType<typeof getDb>;
  userId: string;
  agentId: string;
  conversationId: string;
  beforeMs?: number;
}) {
  const rows = await listAgentConversationMessages({
    ...params,
    limit: initialHistoryLimit + 1,
  });
  const hasMore = rows.length > initialHistoryLimit;
  const messages = hasMore ? rows.slice(1) : rows;

  return {
    messages: messages.map(toAgentConversationMessageResponse),
    nextCursor: hasMore
      ? getOldestMessageCursor(messages, initialHistoryLimit)
      : null,
  };
}

inboxHistoryRoute.get("/:agentId/conversation", async (c) => {
  const agentId = c.req.param("agentId")?.trim();
  if (!agentId) {
    throw new HTTPException(400, { message: "agentId is required" });
  }

  const userId = c.get("auth").userId;
  const db = getDb(c.env.DB);
  const { conversation } = await requireOwnedAgentConversation({
    db,
    userId,
    agentId,
  });
  const history = await readMessages({
    db,
    userId,
    agentId,
    conversationId: conversation.id,
  });

  const response = AgentConversationResponseSchema.parse({
    conversationId: conversation.id,
    agentId,
    title: conversation.title,
    summary: conversation.summary,
    messageCount: conversation.messageCount,
    openingMessage: null,
    messages: history.messages,
    nextCursor: history.nextCursor,
  });

  return c.json(buildSuccess(response, createMeta()));
});

inboxHistoryRoute.get("/:agentId/messages", async (c) => {
  const agentId = c.req.param("agentId")?.trim();
  if (!agentId) {
    throw new HTTPException(400, { message: "agentId is required" });
  }

  const userId = c.get("auth").userId;
  const db = getDb(c.env.DB);
  const { conversation } = await requireOwnedAgentConversation({
    db,
    userId,
    agentId,
  });
  const history = await readMessages({
    db,
    userId,
    agentId,
    conversationId: conversation.id,
    beforeMs: parseCursor(c.req.query("cursor")),
  });

  const response = AgentConversationMessagesPageSchema.parse({
    conversationId: conversation.id,
    agentId,
    messages: history.messages,
    nextCursor: history.nextCursor,
  });

  return c.json(buildSuccess(response, createMeta()));
});

export default inboxHistoryRoute;
