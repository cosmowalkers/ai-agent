import type { ChatRequest } from "@repo/contracts";
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type InferUIMessageChunk,
} from "ai";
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
import { commitAssistantReply } from "@/modules/agent/message-commit";
import { createAnalysisBudget } from "@/modules/agent/analysis-budget";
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
  buildFallbackConversationUnderstanding,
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
import {
  createProcessTrace,
  processField,
  publicProcessLabel,
  safetyProcessDetails,
  type AgentUIMessage,
} from "@/modules/agent/process-trace";
import {
  finishSkillTurn,
  prepareSkillTurn,
  toSkillSelectionMetadata,
  type PreparedSkillTurn,
} from "@/modules/skill";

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
    const task = cancelUpstream();
    params.waitUntil(task);
    void task;
  };
  params.signal.addEventListener("abort", onDisconnect, { once: true });
  if (canceled) abort.abort();
  const analysisBudget = createAnalysisBudget(abort.signal);
  const timeout = setTimeout(
    () => abort.abort(new DOMException("Model timeout", "TimeoutError")),
    150_000,
  );
  let resolveTurnLifecycle!: () => void;
  const turnLifecycle = new Promise<void>((resolve) => {
    resolveTurnLifecycle = resolve;
  });
  params.waitUntil(turnLifecycle);
  let releasePromise: Promise<void> | null = null;
  const release = async () => {
    releasePromise ??= (async () => {
      try {
        analysisBudget.dispose();
        clearTimeout(timeout);
        params.signal.removeEventListener("abort", onDisconnect);
        await releaseConversationTurn(db, conversation.id, turnId);
      } finally {
        resolveTurnLifecycle();
      }
    })();
    await releasePromise;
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
  let cancelUpstream: () => Promise<void> = async () => {};
  let cancelPromise: Promise<void> | null = null;
  let modelGateway: ReturnType<typeof createModelGateway>;
  let preparedSkill: PreparedSkillTurn | null = null;
  try {
    modelGateway = createModelGateway({
      customConfig: payload.llmConfig,
      env,
    });
  } catch (error) {
    await release();
    throw error;
  }
  memoryProviderConfig = modelGateway.providerConfig;
  const preexistingUser = await db
    .select({ content: agentConversationMessages.content, role: agentConversationMessages.role })
    .from(agentConversationMessages)
    .where(and(
      eq(agentConversationMessages.conversationId, conversation.id),
      eq(agentConversationMessages.clientMessageId, lastMessage.id),
    ))
    .get();
  if (preexistingUser && (preexistingUser.content !== userText || preexistingUser.role !== "user")) {
    await release();
    throw new HTTPException(409, { message: "同一消息标识不能用于不同内容" });
  }
  const stream = createUIMessageStream<AgentUIMessage>({
    execute: async ({ writer }) => {
      const trace = createProcessTrace({ writer, turnId });
      const assistantMessageId = assistantClientId;
      writer.write({ type: "start", messageId: assistantMessageId });
      trace.start("receive", "正在接收这句话");
      trace.complete("receive", "已收到爸爸的消息");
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
    const existingUserForTurn = await db
      .select()
      .from(agentConversationMessages)
      .where(and(
        eq(agentConversationMessages.conversationId, conversation.id),
        eq(agentConversationMessages.clientMessageId, lastMessage.id),
      ))
      .get();
    if (existingUserForTurn && (existingUserForTurn.content !== userText || existingUserForTurn.role !== "user")) {
      throw new HTTPException(409, { message: "同一消息标识不能用于不同内容" });
    }
    previousAssistantId = previousAssistant?.id;
    if (previousAssistant?.status === "completed") {
      if (existingUserForTurn?.content !== userText)
        throw new HTTPException(409, {
          message: "同一消息标识不能用于不同内容",
        });
      writer.write({ type: "text-start", id: assistantMessageId });
      writer.write({ type: "text-delta", id: assistantMessageId, delta: previousAssistant.content });
      writer.write({ type: "text-end", id: assistantMessageId });
      trace.start("generation", "正在恢复已完成的回复");
      trace.complete("generation", "已从对话记录恢复回复");
      trace.complete("finish", "本轮回复已完成");
      writer.write({ type: "finish", finishReason: "stop" });
      await release();
      return;
    }
    const existingUser = existingUserForTurn;
    if (existingUser && (existingUser.content !== userText || existingUser.role !== "user")) {
      throw new HTTPException(409, { message: "同一消息标识不能用于不同内容" });
    }
    trace.start("context", "正在读取最近对话和家庭记忆");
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
    trace.complete("context", memories.length > 0 ? "已找到相关家庭上下文" : "没有需要补充的家庭上下文", {
      conclusion: memories.length > 0 ? "本轮会参考相关家庭记忆。" : "本轮直接根据当前对话回应。",
      observed: memories.length > 0 ? [`找到 ${memories.length} 条可用记忆`] : ["没有命中相关记忆"],
    });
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
    trace.start("safety", "正在确认这是一段什么性质的交流");
    if (persistedAnalysis) {
      safety = persistedAnalysis.safety;
      const persistedBoundaryResponse = buildBoundaryResponse(safety);
      if (persistedBoundaryResponse) {
        trace.skip("intent", "安全边界已决定本轮回应方式");
        trace.skip("emotion", "安全边界已决定本轮回应方式");
        trace.skip("relationship", "安全边界已决定本轮回应方式");
        trace.skip("routing", "安全边界已决定本轮回应方式");
        trace.skip("strategy", "安全边界已决定本轮回应方式");
        intent = null;
        emotion = null;
        relationshipStage = null;
        route = null;
        replyPolicy = null;
      } else {
        trace.start("intent", "正在理解爸爸这句话想聊什么");
        trace.start("emotion", "正在感受这句话的语气");
        trace.start("relationship", "正在结合当前父子关系");
        trace.start("routing", "正在选择回应方向");
        trace.start("strategy", "正在确定周野的说法");
        intent = persistedAnalysis.intent ?? await analysisBudget.run("intent", (signal) => analyzeConversationIntent({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          activeMemories: memories,
          recentMessages,
          userText,
          signal,
        }), () => buildFallbackConversationUnderstanding({ safety, activeMemories: memories, messageCount: conversation.messageCount }).intent);
        emotion = persistedAnalysis.emotion ?? await analysisBudget.run("emotion", (signal) => analyzeConversationEmotion({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          intent,
          activeMemories: memories,
          recentMessages,
          userText,
          signal,
        }), () => buildFallbackConversationUnderstanding({ safety, activeMemories: memories, messageCount: conversation.messageCount }).emotion);
        const persistedRelationshipStage = persistedAnalysis.relationshipStage;
        relationshipStage = normalizeRelationshipStage(
          persistedRelationshipStage ?? buildHeuristicRelationshipStage({
            messageCount: conversation.messageCount,
            activeMemories: memories,
            intent,
            emotion,
          }), {
              messageCount: conversation.messageCount,
              safety,
              intent,
              emotion,
            });
        route = buildEmotionRoute({
              safety,
              intent,
              emotion,
              relationshipStage,
            });
        replyPolicy = buildReplyPolicy({
              safety,
              intent,
              emotion,
              route,
              relationshipStage,
            });
      }
      trace.complete("safety", "已沿用这条消息已保存的安全判断", safetyProcessDetails(safety));
      if (!persistedBoundaryResponse) {
        trace.complete("intent", intent ? "已识别主要聊天意图" : "采用保守理解");
        trace.complete("emotion", emotion ? "已完成本轮语气推测" : "保持自然回应");
        trace.complete("relationship", relationshipStage?.displayName ?? "沿用当前父子相处节奏");
        trace.complete("routing", route ? "已选择本轮回应方向" : "采用保守回应方向");
        trace.complete("strategy", replyPolicy ? "已确定周野的回应方式" : "采用默认回应方式");
      }
    } else {
      safety = await analysisBudget.run("safety", (signal) => analyzeConversationSafety({
        providerConfig: modelGateway.providerConfig,
        agentName: agent.name,
        agentGuardrails: agent.guardrailsPrompt,
        activeMemories: memories,
        recentMessages,
        userText,
        signal,
      }), () => ({
        safetyLevel: "caution",
        category: "other",
        boundaryAction: "soft_boundary",
        reason: "本轮分析预算已用完，采用保守边界。",
        responseGuidance: "温和克制地回应，保留现实支持和自主判断，不提供伤害、操控、侵犯隐私或高风险专业建议。",
        allowMemoryExtraction: false,
      }));
      trace.complete("safety", safety.safetyLevel === "safe" ? "属于普通家庭交流，可以继续回应" : "采用更谨慎的回应边界", safetyProcessDetails(safety));
      const boundaryResponse = buildBoundaryResponse(safety);
      if (boundaryResponse) {
        trace.skip("intent", "安全边界已决定本轮回应方式");
        trace.skip("emotion", "安全边界已决定本轮回应方式");
        trace.skip("relationship", "安全边界已决定本轮回应方式");
        trace.skip("routing", "安全边界已决定本轮回应方式");
        trace.skip("strategy", "安全边界已决定本轮回应方式");
        intent = null;
        emotion = null;
        relationshipStage = null;
        route = null;
        replyPolicy = null;
      } else {
        trace.start("intent", "正在理解爸爸这句话想聊什么");
        trace.start("emotion", "正在感受这句话的语气");
        trace.start("relationship", "正在结合当前父子关系");
        trace.start("routing", "正在选择回应方向");
        trace.start("strategy", "正在确定周野的说法");
        const understanding = await analysisBudget.run("understanding", (signal) => analyzeConversationUnderstanding({
          providerConfig: modelGateway.providerConfig,
          agentName: agent.name,
          agentGuardrails: agent.guardrailsPrompt,
          safety,
          activeMemories: memories,
          recentMessages,
          conversationSummary: conversation.summary,
          messageCount: conversation.messageCount,
          userText,
          signal,
        }), () => buildFallbackConversationUnderstanding({ safety, activeMemories: memories, messageCount: conversation.messageCount }));
        intent = understanding.intent;
        emotion = understanding.emotion;
        relationshipStage = understanding.relationshipStage;
        route = understanding.route;
        replyPolicy = understanding.replyPolicy;
        trace.complete("intent", "已识别主要聊天意图", {
          conclusion: intent ? `主要是${intent.primary === "casual_chat" ? "日常聊天" : "继续了解当前话题"}` : "采用保守理解",
          observed: intent ? [`需要：${publicProcessLabel(intent.userNeed)}`] : undefined,
          planned: intent ? [`回复期待：${publicProcessLabel(intent.replyExpectation.depth)}`] : undefined,
          confidence: intent && intent.confidence >= 0.75 ? "high" : intent && intent.confidence >= 0.45 ? "medium" : "low",
          fields: intent ? [
            processField("primary", "主意图", intent.primary, "意图识别主分类"),
            processField("secondary", "次要意图", intent.secondary, "补充意图分类"),
            processField("confidence", "置信度", intent.confidence, "模型对主意图的置信度"),
            processField("userNeed", "用户需求", intent.userNeed, "希望 Agent 满足的需求"),
            processField("requestedAgentAction", "期望动作", intent.requestedAgentAction, "对 Agent 的行为要求"),
            processField("relationshipSignal", "关系信号", intent.relationshipSignal, "本轮关系互动信号"),
            processField("shouldClarify", "需要澄清", intent.shouldClarify, "是否需要先澄清问题"),
          ] : undefined,
        });
        trace.complete("emotion", emotion ? "已完成本轮语气推测" : "未形成明确情绪判断", {
          conclusion: emotion ? "将先照顾对话感受，再决定回应节奏。" : "保持自然、克制的回应。",
          observed: emotion ? [emotion.emotionalCue] : undefined,
          confidence: emotion && emotion.intensity >= 0.6 ? "high" : "medium",
          fields: emotion ? [
            processField("primaryEmotion", "主要情绪", emotion.primaryEmotion, "本轮文本的情绪分类"),
            processField("secondaryEmotions", "次要情绪", emotion.secondaryEmotions, "补充情绪标签"),
            processField("intensity", "强度", emotion.intensity, "情绪强度 0 到 1"),
            processField("valence", "效价", emotion.valence, "正向、中性、负向或混合"),
            processField("arousal", "唤醒度", emotion.arousal, "情绪激活程度"),
            processField("needsComfort", "需要安慰", emotion.needsComfort),
            processField("needsDeescalation", "需要降温", emotion.needsDeescalation),
            processField("replyTone", "回复语气", emotion.replyTone),
          ] : undefined,
        });
        trace.complete("relationship", relationshipStage?.displayName ?? "沿用当前父子相处节奏", {
          conclusion: relationshipStage?.relationshipGuidance.slice(0, 160),
          confidence: "medium",
          fields: relationshipStage ? [
            processField("stage", "关系阶段", relationshipStage.stage, relationshipStage.displayName),
            processField("closenessScore", "亲近度", relationshipStage.closenessScore, "关系亲近度评分"),
            processField("trustLevel", "信任等级", relationshipStage.trustLevel),
            processField("stability", "稳定性", relationshipStage.stability),
            processField("boundaryMode", "边界模式", relationshipStage.boundaryMode),
            processField("intimacyPermission", "亲密度许可", relationshipStage.intimacyPermission),
            processField("pacing", "推进节奏", relationshipStage.pacing),
            processField("riskSignals", "风险信号", relationshipStage.riskSignals),
          ] : undefined,
        });
        trace.complete("routing", route ? "已选择本轮回应方向" : "采用保守回应方向", {
          conclusion: route?.routeGuidance.slice(0, 160),
          planned: route ? [`回应长度：${route.responseLength}`] : undefined,
          fields: route ? [
            processField("route", "路由", route.route, "情绪路由结果"),
            processField("responseLength", "回复长度", route.responseLength),
            processField("shouldAskQuestion", "追问", route.shouldAskQuestion),
            processField("shouldGiveAdvice", "给建议", route.shouldGiveAdvice),
            processField("shouldUsePetName", "使用昵称", route.shouldUsePetName),
            processField("shouldMirrorEmotion", "镜像情绪", route.shouldMirrorEmotion),
          ] : undefined,
        });
        trace.complete("strategy", replyPolicy ? "已确定周野的回应方式" : "采用默认回应方式", {
          conclusion: replyPolicy ? `先${replyPolicy.openingMove === "acknowledge" ? "接住对方" : "回应当前话题"}，保持自然交流。` : "保持简短、自然和有边界。",
          avoid: replyPolicy?.forbiddenMoves.slice(0, 3).map((move) => `避免${publicProcessLabel(move)}`),
          fields: replyPolicy ? [
            processField("policy", "策略", replyPolicy.policy),
            processField("sentenceBudget", "句数范围", `${replyPolicy.sentenceBudget.min}-${replyPolicy.sentenceBudget.max}`),
            processField("rhythm", "节奏", replyPolicy.rhythm),
            processField("openingMove", "开场动作", replyPolicy.openingMove),
            processField("intimacyLevel", "亲密度", replyPolicy.intimacyLevel),
            processField("questionLimit", "最多追问", replyPolicy.questionLimit),
            processField("adviceLimit", "最多建议", replyPolicy.adviceLimit),
            processField("allowedMoves", "允许动作", replyPolicy.allowedMoves),
            processField("forbiddenMoves", "禁止动作", replyPolicy.forbiddenMoves),
          ] : undefined,
        });
      }
    }
    abort.signal.throwIfAborted();
    analysisBudget.dispose();
    analysisMetadata = toConversationUnderstandingMetadata({
      safety,
      intent,
      emotion,
      relationshipStage,
      route,
      replyPolicy,
      skill: null,
    });
    if (!buildBoundaryResponse(safety)) {
      preparedSkill = await prepareSkillTurn({
        db,
        context: {
          userId,
          agentId: agent.id,
          conversationId: conversation.id,
          userText,
          intent,
          safety,
          scope: "single_chat",
          agentIds: [agent.id],
          understanding: {
            intent,
            emotion,
            relationshipStage,
            route,
            replyPolicy,
          },
          memories,
          signal: abort.signal,
        },
      });
      const skillMetadata = toSkillSelectionMetadata(preparedSkill);
      analysisMetadata = toConversationUnderstandingMetadata({
        safety,
        intent,
        emotion,
        relationshipStage,
        route,
        replyPolicy,
        skill: skillMetadata,
      });
    }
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
    if (safety.allowMemoryExtraction && !boundaryResponse) {
      trace.start("memory", "正在确认是否需要整理新的家庭记忆");
    } else {
      trace.skip("memory", "本轮内容不适合写入家庭记忆");
    }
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
        skillInstruction: preparedSkill?.instruction ?? null,
      }),
      signal: abort.signal,
    });
  } catch (error) {
    abort.abort();
    await release();
    throw error;
  }

    const reader = upstream.body!.getReader();
    cancelUpstream = async () => {
      cancelPromise ??= (async () => {
        canceled = true;
        abort.abort();
        await reader.cancel().catch(() => {});
        await finalize(false).catch(() => {});
      })();
      await cancelPromise;
    };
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
    const committed = await commitAssistantReply({
      db, userId, agentId: agent.id, conversationId: conversation.id, turnId,
      messageId: previousAssistantId ?? crypto.randomUUID(),
      replaceExisting: Boolean(previousAssistantId),
      clientMessageId: assistantClientId,
      content,
      status: completed ? "completed" : "failed",
      metadataJson: assistantMetadata,
      ...(completed && safety.allowMemoryExtraction ? {
        summary: buildConversationSummary({
          previousSummary: conversation.summary,
          recentMessages: summaryMessages,
          userText, assistantText: content,
        }),
      } : {}),
      nowMs: Date.now(),
    });
    if (!committed) {
      throw new HTTPException(409, { message: "对话已变化，请重新发送" });
    }
    if (completed && safety.allowMemoryExtraction && !canceled) {
      trace.complete("memory", "已提交后台家庭记忆整理");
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
          expectedRevision: agent.memoryRevision,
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
        await release();
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        if (preparedSkill) {
          params.waitUntil(finishSkillTurn({
            db,
            prepared: preparedSkill,
            status: completed ? "completed" : "failed",
            errorCode: completed ? undefined : "REPLY_INCOMPLETE",
          }).catch(() => {}));
        }
      }
    })();
    return finalization;
  };
    const generationStream = new ReadableStream<InferUIMessageChunk<AgentUIMessage>>({
      start(controller) {
        void (async () => {
    writer.write({ type: "text-start", id: assistantMessageId });
    trace.start("generation", "正在组织周野的回复");
    const decoder = new TextDecoder();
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
        if (!canceled) controller.enqueue({ type: "text-delta", id: assistantMessageId, delta });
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
      const completed = finished && !canceled && !streamError;
      if (completed) {
        trace.complete("generation", "回复内容已生成");
        trace.start("quality", "正在检查回复是否自然、温和并符合边界");
      } else {
        trace.fail("generation", canceled ? "回复已中断" : "回复生成失败");
      }
      await finalize(Boolean(completed));
      if (completed) {
        const quality = evaluateReplyQuality({
          assistantText,
          replyPolicy,
        });
        trace.complete("quality", quality.status === "pass" ? "回复检查通过" : "已调整回复表达", {
          conclusion: quality.status === "pass" ? "语气、角色和边界符合本轮策略。" : "回复已按父子对话的温度和边界进行调整。",
          confidence: quality.status === "pass" ? "high" : "medium",
        });
        trace.complete("finish", "本轮回复已完成");
      } else {
        trace.cancel("finish", "本轮没有完成回复");
      }
    } catch (error) {
      streamError = error;
    }
    if (assistantText && !canceled) controller.enqueue({ type: "text-end", id: assistantMessageId });
    if (streamError) throw streamError;
    controller.enqueue({ type: "finish", finishReason: canceled ? "interrupted" : "stop" });
    controller.close();
        })().catch((error) => controller.error(error));
      },
      cancel() {
        return cancelUpstream();
      },
    });
    writer.merge(generationStream);
    },
    onFinish: async ({ isCancelled }) => {
      if (isCancelled) {
        const task = cancelUpstream();
        params.waitUntil(task);
        await task;
      }
    },
    onError: () => "回复中断，请重试",
  });
  return createUIMessageStreamResponse({ stream });
}
