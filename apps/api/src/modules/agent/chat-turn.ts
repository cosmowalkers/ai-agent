import type { ChatRequest } from "@repo/contracts";
import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { ApiDb } from "@/db/client";
import { agentConversations, agentConversationMessages } from "@/db/schema";
import type { ApiEnv } from "@/env";
import {
  acquireConversationTurn,
  findOwnedConversation,
  findUserAgentCompanionOwner,
  insertAgentConversationMessage,
  listActiveAgentMemories,
  listAgentConversationMessages,
  listRecentAgentMessageFeedbacks,
  releaseConversationTurn,
} from "@/modules/agent/repository";
import { rememberUserFacts } from "@/modules/agent/memory";
import {
  buildAgentChatPrompt,
  normalizeStoredMessage,
} from "@/modules/agent/prompt";
import { buildConversationSummary } from "@/modules/agent/summary";
import {
  createModelGateway,
  type ChatProviderConfig,
} from "@/modules/agent/provider-gateway";
import {
  analyzeConversationSafety,
  buildBoundaryResponse,
  type ConversationSafety,
} from "@/modules/agent/conversation-safety";
import {
  analyzeConversationIntent,
  hasMemorySafeAnalysis,
  type ConversationIntent,
} from "@/modules/agent/conversation-intent";
import {
  analyzeConversationEmotion,
  analyzeConversationUnderstanding,
  buildReplyPolicy,
  buildEmotionRoute,
  readConversationUnderstandingMetadata,
  toConversationUnderstandingMetadata,
  type ConversationEmotion,
  type EmotionRoute,
  type ReplyPolicy,
} from "@/modules/agent/conversation-understanding";
import {
  buildHeuristicRelationshipStage,
  normalizeRelationshipStage,
  type ConversationRelationshipStage,
} from "@/modules/agent/conversation-relationship";
import {
  evaluateReplyQuality,
  toAssistantReplyQualityMetadata,
} from "@/modules/agent/reply-quality";

export async function runChatTurn(params: {
  db: ApiDb;
  env: ApiEnv;
  userId: string;
  payload: ChatRequest;
  signal: AbortSignal;
  waitUntil: (task: Promise<unknown>) => void;
}): Promise<Response> {
  const { db, env, userId, payload } = params;
  const lastMessage = payload.messages.at(-1)!;
  const userText = normalizeStoredMessage(
    lastMessage.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("\n"),
  );
  if (lastMessage.role !== "user" || !userText) {
    throw new HTTPException(400, { message: "请输入想聊的内容" });
  }
  if (userText.length > 16_000)
    throw new HTTPException(400, { message: "单条消息不能超过 16000 字" });
  const conversation = await findOwnedConversation(
    db,
    userId,
    payload.conversationId,
  );
  if (!conversation) throw new HTTPException(404, { message: "对话不存在" });
  const agent = await findUserAgentCompanionOwner(db, {
    userId,
    agentId: conversation.agentId,
  });
  if (!agent) throw new HTTPException(404, { message: "Cow 暂时不可用" });
  const turnId = crypto.randomUUID();
  if (!(await acquireConversationTurn(db, userId, conversation.id, turnId))) {
    throw new HTTPException(409, { message: "这段对话正在回复，请稍后再发送" });
  }

  const assistantClientId = `${lastMessage.id}:assistant`;
  const abort = new AbortController();
  let canceled = params.signal.aborted;
  const onDisconnect = () => {
    canceled = true;
    abort.abort();
  };
  params.signal.addEventListener("abort", onDisconnect, { once: true });
  if (canceled) abort.abort();
  const timeout = setTimeout(
    () => abort.abort(new DOMException("Model timeout", "TimeoutError")),
    150_000,
  );
  const release = async () => {
    clearTimeout(timeout);
    params.signal.removeEventListener("abort", onDisconnect);
    await releaseConversationTurn(db, conversation.id, turnId);
  };
  let sourceMessageId: string;
  let previousAssistantId: string | undefined;
  let recentMessages: Array<{ role: "user" | "assistant"; content: string }> =
    [];
  let recentFeedbacks: Array<{
    rating: "positive" | "negative";
    reason: string | null;
    note: string | null;
    messageContent: string;
  }> = [];
  let summaryMessages: typeof recentMessages = [];
  let safety: ConversationSafety;
  let intent: ConversationIntent | null;
  let emotion: ConversationEmotion | null;
  let relationshipStage: ConversationRelationshipStage | null;
  let route: EmotionRoute | null;
  let replyPolicy: ReplyPolicy | null;
  let analysisMetadata: string;
  let responsesProtocol = false;
  let upstream: Response;
  let memoryProviderConfig: ChatProviderConfig;
  try {
    const previousAssistant = await db
      .select()
      .from(agentConversationMessages)
      .where(
        and(
          eq(agentConversationMessages.conversationId, conversation.id),
          eq(agentConversationMessages.clientMessageId, assistantClientId),
        ),
      )
      .get();
    previousAssistantId = previousAssistant?.id;
    if (previousAssistant?.status === "completed") {
      const originalUser = await db
        .select()
        .from(agentConversationMessages)
        .where(
          and(
            eq(agentConversationMessages.conversationId, conversation.id),
            eq(agentConversationMessages.clientMessageId, lastMessage.id),
          ),
        )
        .get();
      if (originalUser?.content !== userText)
        throw new HTTPException(409, {
          message: "同一消息标识不能用于不同内容",
        });
      await release();
      return new Response(previousAssistant.content, {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    const modelGateway = createModelGateway({
      customConfig: payload.llmConfig,
      env,
    });
    memoryProviderConfig = modelGateway.providerConfig;
    const existingUser = await db
      .select()
      .from(agentConversationMessages)
      .where(and(
        eq(agentConversationMessages.conversationId, conversation.id),
        eq(agentConversationMessages.clientMessageId, lastMessage.id),
      ))
      .get();
    if (existingUser && (existingUser.content !== userText || existingUser.role !== "user")) {
      throw new HTTPException(409, { message: "同一消息标识不能用于不同内容" });
    }
    const [history, memories, feedbacks] = await Promise.all([
      listAgentConversationMessages({
        db, userId, agentId: agent.id, conversationId: conversation.id,
        completedOnly: true, limit: 18,
      }),
      agent.memoryEnabled
        ? listActiveAgentMemories({ db, userId, agentId: agent.id, limit: 8 })
        : [],
      listRecentAgentMessageFeedbacks({
        db,
        userId,
        agentId: agent.id,
        limit: 8,
      }),
    ]);
    recentFeedbacks = feedbacks;
    const priorMessages = history.filter(
      (message) => message.clientMessageId !== lastMessage.id,
    );
    recentMessages = priorMessages.map((message) => ({
      role: message.role as "user" | "assistant", content: message.content,
    }));
    // A subsequent safe turn must not copy an earlier blocked turn into memory.
    summaryMessages = priorMessages.filter((message) => {
      return hasMemorySafeAnalysis(message.metadataJson);
    }).map((message) => ({
      role: message.role as "user" | "assistant", content: message.content,
    }));
    const persistedAnalysis = readConversationUnderstandingMetadata(
      existingUser?.metadataJson ?? null,
    );
    if (persistedAnalysis) {
      safety = persistedAnalysis.safety;
      const persistedBoundaryResponse = buildBoundaryResponse(safety);
      if (persistedBoundaryResponse) {
        intent = null;
        emotion = null;
        relationshipStage = null;
        route = null;
        replyPolicy = null;
      } else {
        intent = persistedAnalysis.intent ?? await analyzeConversationIntent({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          activeMemories: memories,
          recentMessages,
          userText,
          signal: abort.signal,
        });
        emotion = persistedAnalysis.emotion ?? await analyzeConversationEmotion({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          intent,
          activeMemories: memories,
          recentMessages,
          userText,
          signal: abort.signal,
        });
        const persistedRelationshipStage = persistedAnalysis.relationshipStage;
        relationshipStage = persistedRelationshipStage
          ? normalizeRelationshipStage(persistedRelationshipStage, {
              messageCount: conversation.messageCount,
              safety,
              intent,
              emotion,
            })
          : buildHeuristicRelationshipStage({
              messageCount: conversation.messageCount,
              activeMemories: memories,
              intent,
              emotion,
            });
        route = persistedRelationshipStage && persistedAnalysis.route
          ? persistedAnalysis.route
          : buildEmotionRoute({
              safety,
              intent,
              emotion,
              relationshipStage,
            });
        replyPolicy = persistedRelationshipStage && persistedAnalysis.replyPolicy
          ? persistedAnalysis.replyPolicy
          : buildReplyPolicy({
              safety,
              intent,
              emotion,
              route,
              relationshipStage,
            });
      }
    } else {
      safety = await analyzeConversationSafety({
        providerConfig: modelGateway.providerConfig,
        agentName: agent.name,
        agentGuardrails: agent.guardrailsPrompt,
        activeMemories: memories,
        recentMessages,
        userText,
        signal: abort.signal,
      });
      const boundaryResponse = buildBoundaryResponse(safety);
      if (boundaryResponse) {
        intent = null;
        emotion = null;
        relationshipStage = null;
        route = null;
        replyPolicy = null;
      } else {
        const understanding = await analyzeConversationUnderstanding({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          activeMemories: memories,
          recentMessages,
          conversationSummary: conversation.summary,
          messageCount: conversation.messageCount,
          userText,
          signal: abort.signal,
        });
        intent = understanding.intent;
        emotion = understanding.emotion;
        relationshipStage = understanding.relationshipStage;
        route = understanding.route;
        replyPolicy = understanding.replyPolicy;
      }
    }
    abort.signal.throwIfAborted();
    analysisMetadata = toConversationUnderstandingMetadata({
      safety,
      intent,
      emotion,
      relationshipStage,
      route,
      replyPolicy,
    });
    const persistedUser = await insertAgentConversationMessage({
      db,
      id: crypto.randomUUID(),
      conversationId: conversation.id,
      userId,
      agentId: agent.id,
      role: "user",
      content: userText,
      status: "completed",
      clientMessageId: lastMessage.id,
      metadataJson: analysisMetadata,
      nowMs: Date.now(),
    });
    if (
      persistedUser.row.content !== userText ||
      persistedUser.row.role !== "user"
    ) {
      throw new HTTPException(409, { message: "同一消息标识不能用于不同内容" });
    }
    sourceMessageId = persistedUser.row.id;
    if (!persistedUser.inserted) {
      await db.update(agentConversationMessages)
        .set({ metadataJson: analysisMetadata })
        .where(and(
          eq(agentConversationMessages.id, sourceMessageId),
          eq(agentConversationMessages.userId, userId),
        )).run();
    }
    // The count is derived from stored messages, including interrupted/retried turns.
    await db
      .update(agentConversations)
      .set({
        messageCount: sql`(SELECT COUNT(*) FROM agent_conversation_messages WHERE conversation_id = ${conversation.id})`,
        ...(conversation.messageCount === 0 && conversation.title === "新对话"
          ? { title: userText.replace(/\s+/g, " ").slice(0, 28) }
          : {}),
        updatedAtMs: Date.now(),
        lastMessageAtMs: Date.now(),
      })
      .where(eq(agentConversations.id, conversation.id))
      .run();
    const boundaryResponse = buildBoundaryResponse(safety);
    responsesProtocol = !boundaryResponse && modelGateway.providerConfig.wireApi === "responses";
    // Use the same stream/persistence lifecycle for fixed and generated replies.
    upstream = boundaryResponse
      ? new Response(`data: ${JSON.stringify({
          choices: [{ delta: { content: boundaryResponse }, finish_reason: "stop" }],
        })}\n\n`)
      : await modelGateway.streamChat({
      messages: buildAgentChatPrompt({
        agent,
        memories,
        safety,
        intent,
        emotion,
        relationshipStage,
        route,
        replyPolicy,
        summary: conversation.summary,
        history: recentMessages,
        latestUserText: userText,
        recentFeedbacks,
      }),
      signal: abort.signal,
    });
  } catch (error) {
    abort.abort();
    await release();
    throw error;
  }

  const reader = upstream.body!.getReader();
  let assistantText = "";
  let finished = false;
  const persist = async (completed: boolean) => {
    const content = normalizeStoredMessage(assistantText);
    if (!content || !(await findOwnedConversation(db, userId, conversation.id)))
      return;
    const replyQualityGuard = evaluateReplyQuality({
      assistantText: content,
      replyPolicy,
    });
    const assistantMetadata = toAssistantReplyQualityMetadata({
      safety,
      replyPolicy,
      guard: replyQualityGuard,
    });
    // Keep the last partial response until this attempt has replacement text.
    if (previousAssistantId) {
      await db
        .update(agentConversationMessages)
        .set({
          content,
          status: completed ? "completed" : "failed",
          createdAtMs: Date.now(),
          metadataJson: assistantMetadata,
        })
        .where(
          and(
            eq(agentConversationMessages.id, previousAssistantId),
            eq(agentConversationMessages.conversationId, conversation.id),
            eq(agentConversationMessages.userId, userId),
          ),
        )
        .run();
    } else {
      await insertAgentConversationMessage({
        db,
        id: crypto.randomUUID(),
        conversationId: conversation.id,
        userId,
        agentId: agent.id,
        role: "assistant",
        content,
        status: completed ? "completed" : "failed",
        clientMessageId: assistantClientId,
        metadataJson: assistantMetadata,
        nowMs: Date.now(),
      });
    }
    await db
      .update(agentConversations)
      .set({
        ...(completed && safety.allowMemoryExtraction
          ? {
              summary: buildConversationSummary({
                previousSummary: conversation.summary,
                recentMessages: summaryMessages,
                userText,
                assistantText: content,
              }),
            }
          : {}),
        messageCount: sql`(SELECT COUNT(*) FROM agent_conversation_messages WHERE conversation_id = ${conversation.id})`,
        updatedAtMs: Date.now(),
        lastMessageAtMs: Date.now(),
      })
      .where(eq(agentConversations.id, conversation.id))
      .run();
    if (completed && safety.allowMemoryExtraction && !canceled) {
      // Memory work runs after persistence without holding the reply stream or
      // turn lease open. Its lifetime is bounded independently of generation.
      params.waitUntil(
        rememberUserFacts({
          db,
          userId,
          agentId: agent.id,
          providerConfig: memoryProviderConfig,
          agentName: agent.name,
          conversationSummary: conversation.summary,
          userText,
          assistantText: content,
          sourceMessageId,
          signal: AbortSignal.any([
            params.signal,
            AbortSignal.timeout(25_000),
          ]),
        }).catch(() => {
          console.error("Unable to save agent memory");
        }),
      );
    }
  };
  let finalization: Promise<void> | undefined;
  const finalize = (completed: boolean) => {
    finalization ??= (async () => {
      try {
        await persist(completed);
      } finally {
        abort.abort();
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        await release();
      }
    })();
    return finalization;
  };
  let pumpTask: Promise<void> = Promise.resolve();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const pump = async () => {
        const decoder = new TextDecoder();
        const encoder = new TextEncoder();
        let buffer = "";
        let receivedBytes = 0;
        const processLine = (line: string) => {
          if (finished) return;
          if (!line.startsWith("data:")) return;
          const data = line.slice(5).trim();
          if (!data) return;
          if (data === "[DONE]") {
            if (!responsesProtocol) finished = true;
            return;
          }
          const chunk = JSON.parse(data) as {
            choices?: Array<{
              delta?: { content?: string };
              finish_reason?: string | null;
            }>;
            error?: unknown;
            type?: string;
            delta?: string;
            response?: { status?: string };
          };
          if (chunk.error) throw new Error("模型返回错误，请重试");
          if (responsesProtocol && (
            chunk.type === "response.failed" ||
            chunk.type === "response.incomplete" ||
            chunk.type === "error"
          )) throw new Error("回复未完整生成，请重试");
          const choice = chunk.choices?.[0];
          const delta = responsesProtocol
            ? (chunk.type === "response.output_text.delta" || chunk.type === "response.refusal.delta"
              ? chunk.delta : undefined)
            : choice?.delta?.content;
          if (typeof delta === "string") {
            if (assistantText.length + delta.length > 64_000) {
              throw new Error("模型回复过长，请缩短问题后重试");
            }
            assistantText += delta;
            if (!canceled)
              controller.enqueue(encoder.encode(delta));
          }
          if (!responsesProtocol && choice?.finish_reason && choice.finish_reason !== "stop") {
            throw new Error("回复未完整生成，请重试");
          }
          if (!responsesProtocol && choice?.finish_reason === "stop") finished = true;
          if (responsesProtocol && chunk.type === "response.completed") {
            if (chunk.response?.status !== "completed")
              throw new Error("回复未完整生成，请重试");
            finished = true;
          }
        };
        let streamError: unknown;
        try {
          while (!canceled && !finished) {
            const { value, done } = await reader.read();
            receivedBytes += value?.byteLength ?? 0;
            if (receivedBytes > 1024 * 1024)
              throw new Error("模型响应超过大小限制");
            buffer += done
              ? decoder.decode()
              : decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            if (buffer.length > 128_000) throw new Error("模型响应格式异常");
            for (const line of lines) processLine(line);
            if (done) {
              if (buffer) processLine(buffer);
              break;
            }
          }
          if (!canceled && (!finished || !assistantText.trim()))
            throw new Error("回复中断，请重试");
        } catch (error) {
          streamError = error;
        }
        try {
          await finalize(finished && !canceled && !streamError);
        } catch (error) {
          streamError = error;
        }
        if (!canceled) {
          if (streamError) controller.error(new Error("回复中断，请重试"));
          else controller.close();
        }
      };
      pumpTask = pump();
      params.waitUntil(pumpTask);
    },
    cancel() {
      canceled = true;
      abort.abort();
      void reader.cancel().catch(() => {});
      return pumpTask;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // Automatic compression can buffer small text chunks until the stream ends.
      "content-encoding": "identity",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
