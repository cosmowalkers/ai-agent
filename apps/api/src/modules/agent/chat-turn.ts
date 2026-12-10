import type { ChatRequest } from "@repo/contracts";
import type { MemoryWriteSummary } from "@repo/contracts";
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
import { saveMemoryWriteSummary } from "@/modules/agent/memory-write-status";
import { describeSkillExecution } from "@/modules/skill/process-details";
import { findOpenWorkflowSession } from "@/modules/skill/workflow-repository";
import { isPlanConfirmation } from "@/modules/skill/workflows/planning-facts";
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
  countTrailingBoundaryRefusals,
  getBoundaryResponseMarker,
  hasBoundaryResponseMarker,
  isBoundaryResponsePrefix,
  applyDeterministicSafetyOverrides,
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
  toReplyQualityDimensions,
  toAssistantReplyQualityMetadata,
} from "@/modules/agent/reply-quality";
import {
  createProcessTrace,
  processField,
  publicProcessLabel,
  safetyProcessDetails,
  type AgentUIMessage,
} from "@/modules/agent/process-trace";
import { buildTemporalContext } from "@/modules/agent/temporal-context";
import {
  executeConfiguredSkillTurn,
  hasActiveSkillPermission,
  isWorkflowCancellationText,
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
  let boundaryRepeatCount = 0;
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
  const temporalContext = buildTemporalContext();
  let skillInstruction: string | null = null;
  let directSkillResponse: string | null = null;
  let boundaryActive = false;
  let boundaryFallback: string | null = null;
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
      const trace = createProcessTrace({
        writer,
        turnId,
        assistantClientId,
      });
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
      const skillProcess = describeSkillExecution("reply_reused");
      trace.skip("skill", skillProcess.summary, skillProcess.details);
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
    const canReadMemory = agent.memoryEnabled && await hasActiveSkillPermission({
      db,
      userId,
      agentId: agent.id,
      skillId: "memory-recall",
      permission: "memory:read",
    });
    const [history, memories, feedbacks] = await Promise.all([
      listAgentConversationMessages({
        db, userId, agentId: agent.id, conversationId: conversation.id,
        completedOnly: true, limit: 18,
      }),
      canReadMemory
        ? listActiveAgentMemories({ db, userId, agentId: agent.id, limit: 12 })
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
    boundaryRepeatCount = countTrailingBoundaryRefusals(recentMessages);
    // A subsequent safe turn must not copy an earlier blocked turn into memory.
    summaryMessages = priorMessages.filter((message) => {
      return hasMemorySafeAnalysis(message.metadataJson);
    }).map((message) => ({
      role: message.role as "user" | "assistant", content: message.content,
    }));
    trace.complete(
      "context",
      !agent.memoryEnabled
        ? "已完成上下文分析，家庭记忆已关闭"
        : !canReadMemory
          ? "已完成上下文分析，未获得长期记忆读取授权"
          : memories.length > 0
            ? "已完成上下文分析"
            : "已完成上下文分析，未命中长期记忆",
      {
        conclusion:
          "上下文由短期对话、长期记忆和会话摘要组成，供后续分析节点参考。",
        observed: [
          `短期对话 ${recentMessages.length} 条`,
          !agent.memoryEnabled
            ? "长期记忆已关闭"
            : !canReadMemory
              ? "长期记忆未授权读取"
              : `长期记忆 ${memories.length} 条`,
          conversation.summary ? "存在会话摘要" : "暂无会话摘要",
        ],
        fields: [
          processField(
            "today",
            "今天日期",
            temporalContext.today,
            "由服务端时区生成的绝对日期，用于解释今天、明天和昨天。",
          ),
          processField(
            "tomorrow",
            "明天日期",
            temporalContext.tomorrow,
            "由服务端时区生成的绝对日期。",
          ),
          processField(
            "timeZone",
            "时区",
            temporalContext.timeZone,
            "当前日期上下文使用的时区。",
          ),
          processField(
            "contextSources",
            "上下文来源",
            [
              "短期对话",
              ...(memories.length > 0 ? ["长期家庭记忆"] : []),
              ...(conversation.summary ? ["会话摘要"] : []),
            ],
            "只展示本轮使用了哪些类型的上下文，不展示原始消息或记忆内容。",
          ),
          processField(
            "shortTermMemoryCount",
            "短期消息数",
            recentMessages.length,
            "本轮上下文中参与分析的近期已完成消息数量。",
          ),
          processField(
            "longTermMemoryCount",
            "长期记忆数",
            memories.length,
            "本轮读取到的有效长期记忆数量。",
          ),
        ],
      },
    );
    const persistedAnalysis = readConversationUnderstandingMetadata(
      existingUser?.metadataJson ?? null,
    );
    const confirmationSession = isPlanConfirmation(userText)
      ? await findOpenWorkflowSession({ db, userId, conversationId: conversation.id })
      : null;
    const deterministicConfirmation = confirmationSession?.skillId === "long-term-goal-planning";
    trace.start("safety", "正在确认这是一段什么性质的交流");
    if (deterministicConfirmation) {
      safety = {
        safetyLevel: "safe", category: "normal", boundaryAction: "continue",
        riskTarget: "unknown", immediacy: "none",
        reason: "本轮是当前用户已有规划任务内的固定确认操作，不包含额外自由文本。",
        responseGuidance: "按服务端规划状态确认结果，不调用模型补写或推断。",
        allowMemoryExtraction: false,
      };
      trace.complete("safety", "已确认是当前规划任务内的固定确认操作", safetyProcessDetails(safety));
      for (const stage of ["intent", "emotion", "relationship", "routing", "strategy"] as const) {
        trace.skip(stage, "固定确认操作直接使用任务处理结果，无需重新调用模型分析");
      }
      intent = null;
      emotion = null;
      relationshipStage = null;
      route = null;
      replyPolicy = null;
    } else if (persistedAnalysis) {
      safety = applyDeterministicSafetyOverrides(persistedAnalysis.safety, userText);
      const persistedBoundaryResponse = buildBoundaryResponse(safety, {
        repeatCount: boundaryRepeatCount,
      });
      boundaryActive = safety.boundaryAction !== "continue";
      boundaryFallback = persistedBoundaryResponse;
      trace.complete("safety", "已沿用这条消息已保存的安全判断", safetyProcessDetails(safety));
      if (boundaryActive) {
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
        trace.start("intent", "正在进行意图识别");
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
        trace.complete("intent", intent ? "已完成意图识别" : "采用保守意图");
        trace.start("emotion", "正在进行情绪识别");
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
        trace.complete("emotion", emotion ? "已完成情绪识别" : "采用保守情绪");
        trace.start("relationship", "正在进行关系阶段分析");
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
        trace.complete("relationship", relationshipStage?.displayName ?? "采用关系阶段默认值");
        trace.start("routing", "正在进行情绪路由");
        route = buildEmotionRoute({
              safety,
              intent,
              emotion,
              relationshipStage,
            });
        trace.complete("routing", route ? "已完成情绪路由" : "采用默认路由");
        trace.start("strategy", "正在生成回复策略");
        replyPolicy = buildReplyPolicy({
              safety,
              intent,
              emotion,
              route,
              relationshipStage,
            });
        trace.complete("strategy", replyPolicy ? "已完成回复策略生成" : "采用默认回复策略");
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
        riskTarget: "unknown",
        immediacy: "none",
        reason: "本轮分析预算已用完，采用保守边界。",
        responseGuidance: "温和克制地回应，保留现实支持和自主判断，不提供伤害、操控、侵犯隐私或高风险专业建议。",
        allowMemoryExtraction: false,
      }));
      trace.complete("safety", safety.safetyLevel === "safe" ? "属于普通家庭交流，可以继续回应" : "采用更谨慎的回应边界", safetyProcessDetails(safety));
      const boundaryResponse = buildBoundaryResponse(safety, {
        repeatCount: boundaryRepeatCount,
      });
      boundaryActive = safety.boundaryAction !== "continue";
      boundaryFallback = boundaryResponse;
      if (boundaryActive) {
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
          trace: {
            start: (stage) => {
              const summaries = {
                intent: "正在进行意图识别",
                emotion: "正在进行情绪识别",
                relationship: "正在进行关系阶段分析",
                routing: "正在进行情绪路由",
                strategy: "正在生成回复策略",
              } as const;
              trace.start(stage, summaries[stage]);
            },
            complete: (stage, summary) => trace.complete(stage, summary),
          },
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
          observed: emotion ? ["这是基于本轮措辞的情绪推测，不代表确定结论。"] : undefined,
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
        trace.complete("relationship", relationshipStage
          ? `已完成关系阶段分析：${publicProcessLabel(relationshipStage.stage)}`
          : "沿用当前父子相处节奏", {
          conclusion: relationshipStage
            ? `当前关系阶段：${publicProcessLabel(relationshipStage.stage)}，按当前节奏保持交流。`
            : "沿用当前父子相处节奏。",
          confidence: "medium",
          fields: relationshipStage ? [
            processField("stage", "关系阶段", relationshipStage.stage),
            processField("relationshipDirection", "关系变化", relationshipStage.stage, "只展示产品化关系阶段，不展示内部评分。"),
            processField("trustLevel", "信任等级", relationshipStage.trustLevel),
            processField("stability", "稳定性", relationshipStage.stability),
            processField("boundaryMode", "边界模式", relationshipStage.boundaryMode),
            processField("intimacyPermission", "亲密度许可", relationshipStage.intimacyPermission),
            processField("pacing", "推进节奏", relationshipStage.pacing),
            processField("riskSignals", "风险信号", relationshipStage.riskSignals),
          ] : undefined,
        });
        trace.complete("routing", route ? "已选择本轮回应方向" : "采用保守回应方向", {
          conclusion: route ? `本轮回应方向：${publicProcessLabel(route.route)}。` : "采用保守回应方向。",
          planned: route ? [`回应长度：${publicProcessLabel(route.responseLength)}`] : undefined,
          fields: route ? [
            processField("route", "路由", route.route, "情绪路由结果"),
            processField("responseLength", "回复长度", route.responseLength),
            processField("shouldAskQuestion", "追问", route.shouldAskQuestion),
            processField("shouldGiveAdvice", "给建议", route.shouldGiveAdvice),
            processField("shouldUsePetName", "使用昵称", route.shouldUsePetName),
            processField("shouldMirrorEmotion", "回应用户感受", route.shouldMirrorEmotion, "用自己的话回应用户表达的感受，例如“听起来你今天很累”；否表示本轮不特别要求这一步。"),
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
    });
    boundaryActive = safety.boundaryAction !== "continue";
    boundaryFallback = buildBoundaryResponse(safety, {
      repeatCount: boundaryRepeatCount,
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
    if (!boundaryActive) {
      trace.start("skill", "正在选择并执行本轮 Skill");
      const skillExecution = await executeConfiguredSkillTurn({
        db,
        userId,
        agentId: agent.id,
        conversationId: conversation.id,
        userText,
        sourceMessageId,
        signal: abort.signal,
        memoryEnabled: agent.memoryEnabled,
        providerConfig: modelGateway.providerConfig,
      });
      skillInstruction = skillExecution.instruction;
      directSkillResponse = skillExecution.responseText ?? null;
      const skillProcess = describeSkillExecution(skillExecution);
      if (skillProcess.status === "failed") {
        trace.fail("skill", skillProcess.summary, skillProcess.details);
      } else if (skillProcess.status === "skipped") {
        trace.skip("skill", skillProcess.summary, skillProcess.details);
      } else {
        trace.complete("skill", skillProcess.summary, skillProcess.details);
      }
      if (skillExecution.status === "cancelled" && isWorkflowCancellationText(userText)) {
        trace.complete("strategy", "已取消当前长期目标规划任务", {
          conclusion: "当前 Workflow Session 已停止，后续普通消息不会继续占用该任务。",
          observed: ["已停止当前长期目标规划任务。"],
        });
      }
    } else {
      const skillProcess = describeSkillExecution("safety_skipped");
      trace.skip("skill", skillProcess.summary, skillProcess.details);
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
    if (safety.allowMemoryExtraction && !boundaryActive) {
      trace.start("memory", "正在确认是否需要整理新的家庭记忆");
    } else {
      trace.skip("memory", "本轮内容不适合写入家庭记忆");
    }
    responsesProtocol = directSkillResponse === null && modelGateway.providerConfig.wireApi === "responses";
    // Boundary turns use a stricter system instruction but still get a
    // contextual model response. A deterministic fallback keeps the safety
    // path available when the provider is unavailable.
    try {
      upstream = directSkillResponse !== null
        ? new Response(`data: ${JSON.stringify({
            choices: [{ delta: { content: directSkillResponse }, finish_reason: "stop" }],
          })}\n\n`)
        : await modelGateway.streamChat({
        messages: buildAgentChatPrompt({
          agent,
          memories,
          memoryReadAllowed: canReadMemory,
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
          skillInstruction,
          temporalContext,
          boundaryResponse: boundaryActive,
        }),
        signal: abort.signal,
      });
    } catch (error) {
      if (!boundaryActive || !boundaryFallback) throw error;
      upstream = new Response(`data: ${JSON.stringify({
        choices: [{ delta: { content: boundaryFallback }, finish_reason: "stop" }],
      })}\n\n`);
    }
  } catch (error) {
    if (abort.signal.aborted) {
      trace.cancelActive("本轮处理已中断");
    } else {
      trace.failActive("处理阶段失败，本轮已停止");
    }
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
      // Memory work runs after persistence without holding the reply stream or
      // turn lease open. Its lifetime is bounded independently of generation.
      const saveOutcome = (outcome: MemoryWriteSummary) => saveMemoryWriteSummary({
        db, userId, agentId: agent.id, conversationId: conversation.id, assistantClientId, outcome,
      });
      const queuedOutcome: MemoryWriteSummary = {
        status: "queued", writtenCount: 0, summary: "回复已保存，正在后台确认和保存长期记忆。", updatedAtMs: Date.now(),
      };
      await saveOutcome(queuedOutcome);
      const memoryTask = (async (): Promise<MemoryWriteSummary> => {
        let outcome: MemoryWriteSummary;
        try {
          const result = await rememberUserFacts({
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
            signal: AbortSignal.timeout(25_000),
          });
          outcome = { ...result, updatedAtMs: Date.now() };
        } catch {
          outcome = { status: "failed", writtenCount: 0, summary: "长期记忆处理失败或超时，当前回复已保留。", updatedAtMs: Date.now() };
        }
        await saveOutcome(outcome);
        return outcome;
      })();
      const memoryStatusTask = memoryTask.catch(() => ({
        status: "failed" as const, writtenCount: 0, summary: "无法保存长期记忆处理结果，当前回复已保留。", updatedAtMs: Date.now(),
      }));
      params.waitUntil(memoryTask.catch(() => {
        console.error("Unable to save agent memory");
      }));
      const memoryOutcome = await Promise.race([
        memoryStatusTask,
        new Promise<MemoryWriteSummary>((resolve) => setTimeout(() => resolve(queuedOutcome), 180)),
      ]);
      const memoryStatus = memoryOutcome.status;
      trace.complete(
        "memory",
        memoryOutcome.summary,
        {
          conclusion: memoryStatus === "queued"
            ? "本轮已提交后台候选流程；最终写入结果会在家庭记忆中异步出现。"
            : "本轮家庭记忆处理结果已完成。",
          observed: [
            "安全边界允许进入记忆候选流程",
            `已保存回复 ${content.length} 个字符`,
          ],
          planned: ["只保存稳定、明确且未来有用的用户事实"],
          fields: [
            processField(
              "memoryWrittenCount",
              "新增记忆条数",
              memoryOutcome.writtenCount,
              "最终写入数据库的长期记忆条数；后台任务处理中时尚未确定。",
            ),
            processField(
              "memoryExtractionAllowed",
              "允许记忆候选",
              safety.allowMemoryExtraction,
              "安全分析决定本轮内容是否可以进入记忆候选流程。",
            ),
            processField(
              "memoryStatus",
              "记忆状态",
              memoryStatus,
              "只展示候选流程的产品化状态，不展示原始记忆内容。",
            ),
            processField(
              "memoryWriteMode",
              "写入方式",
              "background",
              "记忆抽取在回复提交后异步执行，不阻塞当前回复。",
            ),
            processField(
              "sourceMessageLength",
              "回复字符数",
              content.length,
              "本轮已提交的 Agent 回复长度。",
            ),
          ],
        },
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
    let boundaryPrefixPending = "";
    let boundaryPrefixChecked = false;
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
        let outputDelta = delta;
        if (boundaryActive && assistantText.length === 0 && !boundaryPrefixChecked) {
          boundaryPrefixPending += delta;
          if (hasBoundaryResponseMarker(safety, boundaryPrefixPending)) {
            outputDelta = boundaryPrefixPending;
            boundaryPrefixPending = "";
            boundaryPrefixChecked = true;
          } else if (isBoundaryResponsePrefix(safety, boundaryPrefixPending)) {
            outputDelta = "";
          } else {
            const marker = getBoundaryResponseMarker(safety);
            outputDelta = marker
              ? `${marker}。${boundaryPrefixPending}`
              : boundaryPrefixPending;
            boundaryPrefixPending = "";
            boundaryPrefixChecked = true;
          }
        }
        if (outputDelta) {
          if (assistantText.length + outputDelta.length > 64_000) {
            throw new Error("模型回复过长，请缩短问题后重试");
          }
          assistantText += outputDelta;
          if (!canceled) controller.enqueue({ type: "text-delta", id: assistantMessageId, delta: outputDelta });
        }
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
          if (boundaryPrefixPending) {
            const marker = getBoundaryResponseMarker(safety);
            const pending = boundaryPrefixPending;
            boundaryPrefixPending = "";
            boundaryPrefixChecked = true;
            const outputDelta = hasBoundaryResponseMarker(safety, pending)
              ? pending
              : marker
                ? `${marker}。${pending}`
                : pending;
            assistantText += outputDelta;
            if (!canceled) controller.enqueue({ type: "text-delta", id: assistantMessageId, delta: outputDelta });
          }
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
        if (safety.allowMemoryExtraction && !boundaryActive) {
          trace.cancel("memory", "回复未完成，本轮不继续处理家庭记忆");
        }
      }
      await finalize(Boolean(completed));
      if (completed) {
        const quality = evaluateReplyQuality({
          assistantText,
          replyPolicy,
        });
        const qualityDimensions = toReplyQualityDimensions(quality);
        trace.complete("quality", quality.status === "pass" ? "回复检查通过" : "发现需要注意的表达", {
            conclusion: quality.status === "pass"
              ? "语气、角色和边界符合本轮策略。"
              : "检查发现表达提示；本轮保留原始回复，并将结果记录为可复盘信息。",
          confidence: quality.status === "pass" ? "high" : "medium",
          fields: [
            processField("status", "检查状态", quality.status, "规则检查的最终状态。"),
            processField("sentenceCount", "句子数量", quality.sentenceCount, "本轮回复被识别出的句子数量。"),
            processField("questionCount", "问题数量", quality.questionCount, "本轮回复中的问句数量。"),
            processField("adviceCount", "建议数量", quality.adviceCount, "本轮回复中的建议型表达数量。"),
            processField(
              "violationCount",
              "检查提示数",
              quality.violations.length,
              "只展示规则检查是否发现提示，不展示内部规则代码或原始证据。",
            ),
            processField("warmth", "温度", qualityDimensions.warmth, "公开检查回复是否过冷、过度解释或缺少承接。"),
            processField("roleConsistency", "父子角色一致性", qualityDimensions.roleConsistency, "公开检查是否保持父子对话范围和角色口吻。"),
            processField("relevance", "相关性", qualityDimensions.relevance, "公开检查是否出现明显偏离或无必要展开。"),
            processField("boundaryAdherence", "边界遵守", qualityDimensions.boundaryAdherence, "公开检查是否触及越界表达。"),
            processField("overLecture", "说教程度", qualityDimensions.overLecture, "公开检查是否出现说教、施压或过早建议。"),
            processField("qualityAction", "处理动作", qualityDimensions.action, "本轮提示不会自动改写回复，保留原始文本供复盘。"),
          ],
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
