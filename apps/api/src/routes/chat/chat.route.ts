import { zValidator } from "@hono/zod-validator";
import { BizCode, buildFailure, ChatRequestSchema } from "@repo/contracts";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getDb } from "@/db/client";
import { agentConversations, agentConversationMessages } from "@/db/schema";
import { getApiEnv } from "@/env";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import {
  acquireConversationTurn, findOwnedConversation, findUserAgentCompanionOwner,
  insertAgentConversationMessage, insertAgentMemory, listActiveAgentMemories,
  listAgentConversationMessages, releaseConversationTurn,
} from "@/modules/agent/repository";
import { extractCandidateMemories } from "@/modules/agent/memory";
import { buildAgentChatPrompt, normalizeStoredMessage } from "@/modules/agent/prompt";
import { buildConversationSummary } from "@/modules/agent/summary";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));

route.post("/", zValidator("json", ChatRequestSchema), async (c) => {
  const payload = c.req.valid("json");
  const lastMessage = payload.messages.at(-1)!;
  const userText = normalizeStoredMessage(lastMessage.parts
    .filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n"));
  if (lastMessage.role !== "user" || !userText) {
    throw new HTTPException(400, { message: "请输入想聊的内容" });
  }
  const env = getApiEnv(c.env);
  const provider = payload.llmConfig ?? {
    apiKey: env.DEEPSEEK_API_KEY,
    baseURL: env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
    model: env.DEEPSEEK_MODEL ?? "deepseek-chat",
  };
  if (!provider.apiKey) {
    throw new HTTPException(503, { message: "默认模型尚未配置，请在设置中填写自定义模型" });
  }
  const providerUrl = new URL(provider.baseURL);
  if (!["https:", "http:"].includes(providerUrl.protocol) || providerUrl.username || providerUrl.password) {
    throw new HTTPException(400, { message: "模型服务地址必须是 HTTP 或 HTTPS 地址" });
  }
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const conversation = await findOwnedConversation(db, userId, payload.conversationId);
  if (!conversation) throw new HTTPException(404, { message: "对话不存在" });
  const agent = await findUserAgentCompanionOwner(db, { userId, agentId: conversation.agentId });
  if (!agent) throw new HTTPException(404, { message: "Cow 暂时不可用" });
  const turnId = crypto.randomUUID();
  if (!(await acquireConversationTurn(db, userId, conversation.id, turnId))) {
    throw new HTTPException(409, { message: "这段对话正在回复，请稍后再发送" });
  }

  const assistantClientId = `${lastMessage.id}:assistant`;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 150_000);
  const release = async () => {
    clearTimeout(timeout);
    await releaseConversationTurn(db, conversation.id, turnId);
  };
  let sourceMessageId: string;
  let recentMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
  let upstream: Response;
  try {
    const previousAssistant = await db.select().from(agentConversationMessages).where(and(
      eq(agentConversationMessages.conversationId, conversation.id),
      eq(agentConversationMessages.clientMessageId, assistantClientId),
    )).get();
    if (previousAssistant?.status === "completed") {
      await release();
      return c.text(previousAssistant.content);
    }
    if (previousAssistant) {
      await db.delete(agentConversationMessages).where(eq(agentConversationMessages.id, previousAssistant.id)).run();
    }
    const persistedUser = await insertAgentConversationMessage({
      db, id: crypto.randomUUID(), conversationId: conversation.id, userId,
      agentId: agent.id, role: "user", content: userText, status: "completed",
      clientMessageId: lastMessage.id, nowMs: Date.now(),
    });
    sourceMessageId = persistedUser.row.id;
    // The count is derived from stored messages, including interrupted/retried turns.
    await db.update(agentConversations).set({
      messageCount: sql`(SELECT COUNT(*) FROM agent_conversation_messages WHERE conversation_id = ${conversation.id})`,
      ...(conversation.messageCount === 0 && conversation.title === "新对话"
        ? { title: userText.replace(/\s+/g, " ").slice(0, 28) } : {}),
      updatedAtMs: Date.now(), lastMessageAtMs: Date.now(),
    }).where(eq(agentConversations.id, conversation.id)).run();
    const [history, memories] = await Promise.all([
      listAgentConversationMessages({ db, userId, agentId: agent.id, conversationId: conversation.id, limit: 18 }),
      agent.memoryEnabled ? listActiveAgentMemories({ db, userId, limit: 8 }) : [],
    ]);
    recentMessages = history.filter((message) => message.id !== sourceMessageId).map((message) => ({
      role: message.role as "user" | "assistant", content: message.content,
    }));
    upstream = await fetch(`${provider.baseURL.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${provider.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: provider.model, stream: true,
        messages: buildAgentChatPrompt({
          agent, memories, summary: conversation.summary,
          history: recentMessages, latestUserText: userText,
        }),
      }),
      signal: abort.signal,
    });
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      throw new Error("upstream");
    }
  } catch {
    abort.abort();
    await release();
    return c.json(buildFailure({
      code: BizCode.SYSTEM_INTERNAL_ERROR,
      message: "暂时没有连上模型，请检查模型配置后重试",
    }, createMeta()), 502);
  }

  const reader = upstream.body!.getReader();
  let assistantText = "";
  let canceled = false;
  let finished = false;
  const persist = async (completed: boolean) => {
    const content = normalizeStoredMessage(assistantText);
    if (!content || !(await findOwnedConversation(db, userId, conversation.id))) return;
    await insertAgentConversationMessage({
      db, id: crypto.randomUUID(), conversationId: conversation.id, userId,
      agentId: agent.id, role: "assistant", content,
      status: completed ? "completed" : "failed",
      clientMessageId: assistantClientId, nowMs: Date.now(),
    });
    await db.update(agentConversations).set({
      ...(completed ? { summary: buildConversationSummary({
        previousSummary: conversation.summary, recentMessages,
        userText, assistantText: content,
      }) } : {}),
      messageCount: sql`(SELECT COUNT(*) FROM agent_conversation_messages WHERE conversation_id = ${conversation.id})`,
      updatedAtMs: Date.now(), lastMessageAtMs: Date.now(),
    }).where(eq(agentConversations.id, conversation.id)).run();
    const currentAgent = await findUserAgentCompanionOwner(db, { userId, agentId: agent.id });
    if (!completed || !currentAgent?.memoryEnabled) return;
    const existing = await listActiveAgentMemories({ db, userId, limit: 200 });
    for (const memory of extractCandidateMemories({ userText, assistantText: content }).slice(0, 2)) {
      if (existing.some((row) => row.content === memory.content)) continue;
      await insertAgentMemory({
        db, id: crypto.randomUUID(), userId, agentId: agent.id,
        ...memory, sourceMessageId, nowMs: Date.now(),
      });
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const pump = async () => {
        const decoder = new TextDecoder();
        const encoder = new TextEncoder();
        let buffer = "";
        const processLine = (line: string) => {
          if (!line.startsWith("data:")) return;
          const data = line.slice(5).trim();
          if (!data) return;
          if (data === "[DONE]") { finished = true; return; }
          const chunk = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
            error?: unknown;
          };
          if (chunk.error) throw new Error("模型返回错误，请重试");
          const choice = chunk.choices?.[0];
          if (choice?.finish_reason) finished = true;
          if (typeof choice?.delta?.content === "string") {
            assistantText += choice.delta.content;
            if (!canceled) controller.enqueue(encoder.encode(choice.delta.content));
          }
        };
        try {
          while (!canceled && !finished) {
            const { value, done } = await reader.read();
            buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            for (const line of lines) processLine(line);
            if (done) { if (buffer) processLine(buffer); break; }
          }
          if (!canceled && (!finished || !assistantText.trim())) throw new Error("回复中断，请重试");
          await persist(finished && !canceled);
          if (!canceled) controller.close();
        } catch (error) {
          try { await persist(false); } catch { /* A deleted conversation may no longer accept messages. */ }
          if (!canceled) controller.error(error);
        } finally {
          abort.abort();
          await reader.cancel().catch(() => {});
          reader.releaseLock();
          await release();
        }
      };
      c.executionCtx.waitUntil(pump());
    },
    cancel() {
      canceled = true;
      abort.abort();
      return reader.cancel().catch(() => {});
    },
  });
  return new Response(stream, { headers: {
    "content-type": "text/plain; charset=utf-8",
    // Automatic compression can buffer small text chunks until the stream ends.
    "content-encoding": "identity",
    "cache-control": "no-cache, no-transform", "x-accel-buffering": "no",
  } });
});

export default route;
