import { zValidator } from "@hono/zod-validator";
import { BizCode, InboxChatRequestSchema } from "@repo/contracts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import {
  findUserAgentCompanionOwner,
  getOrCreateDefaultAgentConversation,
  insertAgentConversationMessage,
  insertAgentMemory,
  listActiveAgentMemories,
  listAgentConversationMessages,
  saveLatestAgentAssistantMessage,
  updateAgentConversationAfterMessage,
} from "@/modules/agent/repository";
import { extractCandidateMemories } from "@/modules/agent/memory";
import { buildAgentChatPrompt } from "@/modules/agent/prompt";
import { normalizeStoredMessage } from "@/modules/agent/prompt";
import { buildConversationSummary } from "@/modules/agent/summary";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";
import { buildFailure } from "@repo/contracts";

const inboxChatRoute = new Hono<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>();

inboxChatRoute.use("*", requireAuth({ application: "web" }));

const recentMessageLimit = 18;
const memoryInjectionLimit = 8;

type AgentTurnContext = {
  db: ReturnType<typeof getDb>;
  userId: string;
  agentId: string;
  conversationId: string;
  sourceUserMessageId: string | null;
  latestUserText: string;
  previousSummary: string | null;
  messageCountAfterUser: number;
  recentMessages: Array<{ role: "user" | "assistant"; content: string }>;
};

function extractText(message: {
  parts: Array<{ type: string; text?: unknown }>;
}) {
  return message.parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

type OpenAIChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type DeepSeekChunk = {
  choices?: Array<{
    delta?: {
      content?: unknown;
    };
  }>;
};

type ChatProviderConfig = {
  apiKey: string;
  baseURL: string;
  model: string;
};

function resolveChatProviderConfig(params: {
  llmConfig?: {
    apiKey: string;
    baseURL: string;
    model: string;
  };
  env: ReturnType<typeof getApiEnv>;
}): ChatProviderConfig | null {
  if (params.llmConfig) {
    return {
      apiKey: params.llmConfig.apiKey,
      baseURL: params.llmConfig.baseURL,
      model: params.llmConfig.model,
    };
  }

  if (!params.env.DEEPSEEK_API_KEY) {
    return null;
  }

  return {
    apiKey: params.env.DEEPSEEK_API_KEY,
    baseURL: params.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
    model: params.env.DEEPSEEK_MODEL ?? "deepseek-chat",
  };
}

async function saveAssistantTurn(params: {
  turn: AgentTurnContext | null;
  assistantText: string;
}) {
  const message = normalizeStoredMessage(params.assistantText);
  if (!params.turn || !message) return;

  const nowMs = Date.now();
  const assistantMessageId = crypto.randomUUID();
  const persistedAssistantMessage = await insertAgentConversationMessage({
    db: params.turn.db,
    id: assistantMessageId,
    conversationId: params.turn.conversationId,
    userId: params.turn.userId,
    agentId: params.turn.agentId,
    role: "assistant",
    content: message,
    status: "completed",
    clientMessageId: params.turn.sourceUserMessageId
      ? `${params.turn.sourceUserMessageId}:assistant`
      : undefined,
    nowMs,
  });

  if (!persistedAssistantMessage.inserted) return;

  const nextSummary = buildConversationSummary({
    previousSummary: params.turn.previousSummary,
    recentMessages: params.turn.recentMessages,
    userText: params.turn.latestUserText,
    assistantText: message,
  });

  try {
    await updateAgentConversationAfterMessage({
      db: params.turn.db,
      userId: params.turn.userId,
      agentId: params.turn.agentId,
      conversationId: params.turn.conversationId,
      summary: nextSummary,
      messageCount: params.turn.messageCountAfterUser + 1,
      lastMessageAtMs: nowMs,
      nowMs,
    });
  } catch (error) {
    console.error("Failed to update agent conversation summary", error);
  }

  try {
    await saveLatestAgentAssistantMessage({
      db: params.turn.db,
      userId: params.turn.userId,
      agentId: params.turn.agentId,
      text: message,
      nowMs,
    });
  } catch (error) {
    console.error("Failed to update latest agent assistant message", error);
  }

  try {
    const existingMemories = await listActiveAgentMemories({
      db: params.turn.db,
      userId: params.turn.userId,
      agentId: params.turn.agentId,
      limit: 50,
    });
    const existingMemoryContents = new Set(
      existingMemories.map((memory) => memory.content),
    );
    const candidateMemories = extractCandidateMemories({
      userText: params.turn.latestUserText,
      assistantText: message,
    });

    for (const memory of candidateMemories.slice(0, 2)) {
      if (existingMemoryContents.has(memory.content)) continue;

      await insertAgentMemory({
        db: params.turn.db,
        id: crypto.randomUUID(),
        userId: params.turn.userId,
        agentId: params.turn.agentId,
        type: memory.type,
        content: memory.content,
        importance: memory.importance,
        sourceMessageId:
          params.turn.sourceUserMessageId ?? persistedAssistantMessage.row.id,
        nowMs: Date.now(),
      });
      existingMemoryContents.add(memory.content);
    }
  } catch (error) {
    console.error("Failed to extract agent memories", error);
  }
}

inboxChatRoute.post(
  "/",
  zValidator("json", InboxChatRequestSchema, (result, c) => {
    if (result.success) return;
    return c.json(
      buildFailure(
        {
          code: BizCode.COMMON_INVALID_REQUEST,
          message: "Invalid chat payload",
          details: { issues: result.error.issues },
        },
        createMeta(),
      ),
      400,
    );
  }),
  async (c) => {
    const env = getApiEnv(c.env);
    const payload = c.req.valid("json");
    const providerConfig = resolveChatProviderConfig({
      llmConfig: payload.llmConfig,
      env,
    });

    if (!providerConfig) {
      return c.json(
        buildFailure(
          {
            code: BizCode.SYSTEM_INTERNAL_ERROR,
            message: "LLM API key is not configured",
          },
          createMeta(),
        ),
        500,
      );
    }

    const lastMessage = payload.messages.at(-1);
    if (
      !lastMessage ||
      lastMessage.role !== "user" ||
      !extractText(lastMessage)
    ) {
      return c.json(
        buildFailure(
          {
            code: BizCode.COMMON_INVALID_REQUEST,
            message: "A user text message is required",
          },
          createMeta(),
        ),
        400,
      );
    }
    const agentId = payload.conversation?.id?.trim();
    const conversationId = payload.conversationId?.trim();

    if (Boolean(agentId) !== Boolean(conversationId)) {
      throw new HTTPException(400, {
        message: "conversation.id and conversationId must be provided together",
      });
    }

    let messages: OpenAIChatMessage[];
    let agentTurn: AgentTurnContext | null = null;
    if (agentId && conversationId) {
      const db = getDb(c.env.DB);
      const userId = c.get("auth").userId;
      const agent = await findUserAgentCompanionOwner(db, {
        userId,
        agentId,
      });

      if (!agent) {
        throw new HTTPException(404, { message: "Agent is not available" });
      }

      const conversation = await getOrCreateDefaultAgentConversation({
        db,
        id: crypto.randomUUID(),
        userId,
        agentId,
        title: agent.name,
        nowMs: Date.now(),
      });

      if (conversation.id !== conversationId) {
        throw new HTTPException(400, {
          message: "conversationId does not belong to this Agent",
        });
      }

      const latestUserText = extractText(lastMessage);
      const persistedUserMessage = await insertAgentConversationMessage({
        db,
        id: crypto.randomUUID(),
        conversationId,
        userId,
        agentId,
        role: "user",
        content: latestUserText,
        status: "completed",
        clientMessageId: lastMessage.id,
        nowMs: Date.now(),
      });

      const messageCountAfterUser =
        conversation.messageCount + (persistedUserMessage.inserted ? 1 : 0);

      if (persistedUserMessage.inserted) {
        await updateAgentConversationAfterMessage({
          db,
          userId,
          agentId,
          conversationId,
          summary: conversation.summary,
          messageCount: conversation.messageCount + 1,
          lastMessageAtMs: persistedUserMessage.row.createdAtMs,
          nowMs: Date.now(),
        });
      }

      const [storedRecentMessages, activeMemories] = await Promise.all([
        listAgentConversationMessages({
          db,
          userId,
          agentId,
          conversationId,
          limit: recentMessageLimit,
        }),
        listActiveAgentMemories({
          db,
          userId,
          agentId,
          limit: memoryInjectionLimit,
        }),
      ]);

      messages = buildAgentChatPrompt({
        agent,
        memories: activeMemories,
        summary: conversation.summary,
        history: storedRecentMessages.map((message) => ({
          role: message.role === "assistant" ? "assistant" : "user",
          content: message.content,
        })),
        latestUserText,
      });
      agentTurn = {
        db,
        userId,
        agentId,
        conversationId,
        sourceUserMessageId: persistedUserMessage.row.id,
        latestUserText,
        previousSummary: conversation.summary,
        messageCountAfterUser,
        recentMessages: storedRecentMessages
          .filter((message) => message.id !== persistedUserMessage.row.id)
          .map((message) => ({
            role: message.role === "assistant" ? "assistant" : "user",
            content: message.content,
          })),
      };
    } else {
      messages = [
        {
          role: "system",
          content: [
            "你是 AI Agent Web 控制台里的聊天助手。",
            "请基于当前聊天上下文，用简洁、自然的中文回答用户。",
            "如果用户要求起草回复，请直接给出可发送的回复内容。",
          ].join("\n"),
        },
        {
          role: "user",
          content: [
            `聊天主题：${payload.mail.subject}`,
            `发送方：${payload.mail.sender} <${payload.mail.senderEmail}>`,
            `聊天摘要：${payload.mail.teaser}`,
          ].join("\n"),
        },
      ];

      for (const message of payload.messages) {
        const text = extractText(message);
        if (text) {
          messages.push({ role: message.role, content: text });
        }
      }
    }

    let upstream: Response;
    try {
      upstream = await fetch(
        `${providerConfig.baseURL.replace(/\/$/, "")}/chat/completions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${providerConfig.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: providerConfig.model,
            messages,
            stream: true,
          }),
          signal: c.req.raw.signal,
        },
      );
    } catch {
      return c.json(
        buildFailure(
          {
            code: BizCode.SYSTEM_INTERNAL_ERROR,
            message: "Chat completion stream failed",
          },
          createMeta(),
        ),
        500,
      );
    }

    if (!upstream.ok || !upstream.body) {
      console.warn("Chat completion stream failed", {
        status: upstream.status,
      });
      return c.json(
        buildFailure(
          {
            code: BizCode.SYSTEM_INTERNAL_ERROR,
            message: "Chat completion stream failed",
          },
          createMeta(),
        ),
        500,
      );
    }

    const textStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = upstream.body!.getReader();
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        let buffer = "";
        let closed = false;
        let assistantMessageText = "";

        try {
          while (!closed) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;

              const data = trimmed.slice(5).trim();
              if (!data) continue;
              if (data === "[DONE]") {
                closed = true;
                break;
              }

              let parsed: DeepSeekChunk;
              try {
                parsed = JSON.parse(data) as DeepSeekChunk;
              } catch {
                continue;
              }
              const content = parsed.choices?.[0]?.delta?.content;
              if (typeof content === "string" && content) {
                assistantMessageText += content;
                controller.enqueue(encoder.encode(content));
              }
            }
          }

          try {
            await saveAssistantTurn({
              turn: agentTurn,
              assistantText: assistantMessageText,
            });
          } catch (error) {
            console.error("Failed to persist completed assistant turn", error);
          }

          controller.close();
        } catch (error) {
          controller.error(error);
        } finally {
          reader.releaseLock();
        }
      },
      cancel() {
        return upstream.body?.cancel();
      },
    });

    return new Response(textStream, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      },
    });
  },
);

export default inboxChatRoute;
