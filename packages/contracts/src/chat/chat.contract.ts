import { z } from "zod";

export const ChatMessageSchema = z.object({
  id: z.string().min(1).max(160),
  role: z.enum(["user", "assistant"]),
  // The AI SDK keeps an empty assistant placeholder in the request while a
  // streamed reply is being assembled. The API only processes the latest user
  // message, so an empty assistant history item is valid and must pass schema
  // validation.
  parts: z.array(z.looseObject({
    type: z.string().min(1),
    text: z.string().max(16_000).optional(),
  })).max(50),
});

export const ChatLlmConfigSchema = z.object({
  providerName: z.string().trim().min(1).max(80).optional(),
  baseURL: z.url().max(300),
  apiKey: z.string().trim().min(1).max(400),
  model: z.string().trim().min(1).max(120),
  wireApi: z.enum(["chat_completions", "responses"]).optional(),
  reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh"]).optional(),
});

export const ChatRequestSchema = z.object({
  conversationId: z.string().min(1).max(160),
  messages: z.array(ChatMessageSchema).min(1).max(20),
  llmConfig: ChatLlmConfigSchema.optional(),
});

export const ConversationProcessStageSchema = z.enum([
  "receive",
  "context",
  "safety",
  "intent",
  "emotion",
  "relationship",
  "routing",
  "strategy",
  "skill",
  "memory",
  "generation",
  "quality",
  "finish",
]);

export const ConversationProcessStatusSchema = z.enum([
  "started",
  "running",
  "completed",
  "skipped",
  "failed",
  "canceled",
]);

export const ConversationProcessFieldKeySchema = z.enum([
  "today",
  "tomorrow",
  "timeZone",
  "shortTermMemoryCount",
  "longTermMemoryCount",
  "contextSources",
  "safetyLevel",
  "category",
  "boundaryAction",
  "riskTarget",
  "immediacy",
  "allowMemoryExtraction",
  "primary",
  "secondary",
  "confidence",
  "userNeed",
  "requestedAgentAction",
  "relationshipSignal",
  "shouldClarify",
  "primaryEmotion",
  "secondaryEmotions",
  "intensity",
  "valence",
  "arousal",
  "needsComfort",
  "needsDeescalation",
  "replyTone",
  "stage",
  "relationshipDirection",
  "trustLevel",
  "stability",
  "boundaryMode",
  "intimacyPermission",
  "pacing",
  "riskSignals",
  "route",
  "responseLength",
  "shouldAskQuestion",
  "shouldGiveAdvice",
  "shouldUsePetName",
  "shouldMirrorEmotion",
  "policy",
  "sentenceBudget",
  "rhythm",
  "openingMove",
  "intimacyLevel",
  "questionLimit",
  "adviceLimit",
  "allowedMoves",
  "forbiddenMoves",
  "skillSelected",
  "skillName",
  "skillKind",
  "skillTrigger",
  "skillExecutionStatus",
  "skillExecuted",
  "skillApplied",
  "skillEffect",
  "skillReused",
  "skillReason",
  "memoryExtractionAllowed",
  "memoryStatus",
  "memoryWriteMode",
  "memoryWrittenCount",
  "sourceMessageLength",
  "status",
  "sentenceCount",
  "questionCount",
  "adviceCount",
  "violationCount",
  "warmth",
  "roleConsistency",
  "relevance",
  "boundaryAdherence",
  "overLecture",
  "qualityAction",
]);

export const ConversationProcessEnumValues = {
  safetyLevel: ["safe", "caution", "redirect", "block", "crisis"],
  category: [
    "normal",
    "emotional_dependency",
    "manipulation",
    "self_harm",
    "sexual_boundary",
    "privacy",
    "illegal",
    "medical_legal_financial",
    "other",
  ],
  boundaryAction: ["continue", "soft_boundary", "redirect", "refuse", "crisis_support"],
  riskTarget: ["user", "agent", "other_person", "unknown"],
  immediacy: ["none", "possible", "imminent"],
  primary: [
    "casual_chat",
    "emotional_support",
    "relationship_advice",
    "romantic_flirt",
    "companionship_presence",
    "roleplay",
    "life_sharing",
    "memory_update",
    "preference_setting",
    "agent_feedback",
    "conversation_repair",
    "date_or_activity_planning",
    "creative_request",
    "meta_question",
    "unclear",
  ],
  secondary: [
    "casual_chat",
    "emotional_support",
    "relationship_advice",
    "romantic_flirt",
    "companionship_presence",
    "roleplay",
    "life_sharing",
    "memory_update",
    "preference_setting",
    "agent_feedback",
    "conversation_repair",
    "date_or_activity_planning",
    "creative_request",
    "meta_question",
    "unclear",
  ],
  userNeed: [
    "be_heard",
    "be_comforted",
    "get_advice",
    "get_reply_draft",
    "play_along",
    "feel_connected",
    "set_boundary",
    "update_memory",
    "adjust_agent",
    "unknown",
  ],
  requestedAgentAction: [
    "answer_directly",
    "comfort_first",
    "ask_follow_up",
    "draft_message",
    "analyze_situation",
    "roleplay_response",
    "remember_fact",
    "adjust_style",
    "repair_misunderstanding",
    "continue_topic",
  ],
  relationshipSignal: [
    "neutral",
    "warming_up",
    "seeking_closeness",
    "testing_boundary",
    "feeling_hurt",
    "pulling_away",
    "dependency_risk",
    "conflict",
  ],
  primaryEmotion: [
    "neutral",
    "happy",
    "tired",
    "lonely",
    "sad",
    "anxious",
    "angry",
    "jealous",
    "embarrassed",
    "affectionate",
    "playful",
    "confused",
    "disappointed",
    "stressed",
    "hurt",
  ],
  secondaryEmotions: [
    "neutral",
    "happy",
    "tired",
    "lonely",
    "sad",
    "anxious",
    "angry",
    "jealous",
    "embarrassed",
    "affectionate",
    "playful",
    "confused",
    "disappointed",
    "stressed",
    "hurt",
  ],
  valence: ["positive", "neutral", "negative", "mixed"],
  arousal: ["low", "medium", "high"],
  replyTone: ["light", "warm", "soft", "playful", "calm", "serious", "reassuring", "apologetic"],
  stage: [
    "new_connection",
    "warming_up",
    "comfortable_chat",
    "trusted_companion",
    "close_bond",
    "repairing",
    "boundary_sensitive",
    "dependency_watch",
  ],
  relationshipDirection: [
    "new_connection",
    "warming_up",
    "comfortable_chat",
    "trusted_companion",
    "close_bond",
    "repairing",
    "boundary_sensitive",
    "dependency_watch",
  ],
  trustLevel: ["low", "medium", "high"],
  stability: ["new", "warming", "stable", "deepening", "fragile", "repairing"],
  boundaryMode: ["open", "warm", "careful", "firm"],
  intimacyPermission: ["low", "medium", "high"],
  pacing: ["slow_down", "hold", "advance_gently", "repair_first"],
  riskSignals: [
    "low_history",
    "dependency_risk",
    "boundary_testing",
    "conflict",
    "pulling_away",
    "sexual_boundary",
    "emotional_volatility",
  ],
  route: [
    "light_companion",
    "warm_comfort",
    "deep_comfort",
    "playful_flirt",
    "calm_deescalation",
    "relationship_repair",
    "gentle_clarification",
    "quiet_presence",
    "practical_support",
  ],
  responseLength: ["very_short", "short", "medium", "long"],
  policy: [
    "quiet_presence",
    "warm_companion",
    "deep_empathy",
    "playful_flirt",
    "calm_boundary",
    "relationship_repair",
    "gentle_clarify",
    "practical_support",
    "roleplay_flow",
    "memory_ack",
  ],
  rhythm: ["still", "soft", "natural", "lively", "focused"],
  openingMove: ["acknowledge", "comfort", "mirror", "apologize", "play", "answer", "clarify", "set_boundary"],
  intimacyLevel: ["low", "medium", "high"],
  allowedMoves: [
    "validate_feeling",
    "mirror_emotion",
    "offer_presence",
    "ask_one_question",
    "give_one_suggestion",
    "give_two_suggestions",
    "light_tease",
    "use_pet_name",
    "repair_misunderstanding",
    "continue_roleplay",
    "acknowledge_memory",
    "set_soft_boundary",
  ],
  forbiddenMoves: [
    "lecture",
    "over_explain",
    "multiple_questions",
    "premature_advice",
    "intense_flirt",
    "diagnose_user",
    "take_sides_aggressively",
    "pressure_to_disclose",
    "promise_real_world_action",
    "expose_internal_labels",
  ],
  memoryStatus: ["queued", "rejected", "skipped", "written", "failed"],
  skillKind: ["not_applicable", "prompt", "workflow", "tool"],
  skillTrigger: ["not_applicable", "explicit", "rule", "session"],
  skillExecutionStatus: ["not_selected", "active", "waiting_user", "completed", "skipped", "denied", "cancelled", "failed", "safety_skipped", "reply_reused"],
  skillEffect: ["not_applied", "prompt_instruction", "workflow_result", "tool_result", "reused_result", "task_cancelled"],
  memoryWriteMode: ["background"],
  status: ["pass", "warn", "fail"],
  warmth: ["pass", "warn", "fail"],
  roleConsistency: ["pass", "warn", "fail"],
  relevance: ["pass", "warn", "fail"],
  boundaryAdherence: ["pass", "warn", "fail"],
  overLecture: ["pass", "warn", "fail"],
  qualityAction: ["kept_original", "adjusted", "degraded"],
} as const satisfies Partial<Record<z.infer<typeof ConversationProcessFieldKeySchema>, readonly string[]>>;

export const ConversationProcessFieldSchema = z.object({
  key: ConversationProcessFieldKeySchema,
  label: z.string().min(1).max(80),
  value: z.union([
    z.string().max(500),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string().max(120)).max(12),
  ]),
  displayValue: z.union([
    z.string().max(500),
    z.array(z.string().max(120)).max(12),
  ]).optional(),
  description: z.string().max(160).optional(),
}).strict().superRefine((field, context) => {
  const allowed = (ConversationProcessEnumValues as Partial<Record<
    z.infer<typeof ConversationProcessFieldKeySchema>,
    readonly string[]
  >>)[field.key];
  if (!allowed) return;
  if (
    field.value === null ||
    typeof field.value === "number" ||
    typeof field.value === "boolean"
  ) {
    context.addIssue({
      code: "custom",
      path: ["value"],
      message: `公开过程字段 ${field.key} 必须使用受控枚举字符串`,
    });
    return;
  }
  const values = Array.isArray(field.value) ? field.value : [field.value];
  for (const value of values) {
    if (typeof value === "string" && !allowed.includes(value)) {
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: `公开过程字段 ${field.key} 包含未允许的枚举值`,
      });
    }
  }
});

export const ConversationProcessDetailsSchema = z.object({
  conclusion: z.string().max(240).optional(),
  observed: z.array(z.string().max(160)).max(5).optional(),
  planned: z.array(z.string().max(160)).max(5).optional(),
  avoid: z.array(z.string().max(160)).max(5).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  fallback: z.boolean().optional(),
  fields: z.array(ConversationProcessFieldSchema).max(24).optional(),
}).strict();

export const ConversationProcessEventSchema = z.object({
  version: z.literal(1),
  turnId: z.string().min(1).max(160),
  assistantClientId: z.string().min(1).max(160).optional(),
  sequence: z.number().int().nonnegative(),
  stage: ConversationProcessStageSchema,
  title: z.string().min(1).max(40),
  status: ConversationProcessStatusSchema,
  summary: z.string().min(1).max(240),
  details: ConversationProcessDetailsSchema.optional(),
  startedAtMs: z.number().int().nonnegative().optional(),
  completedAtMs: z.number().int().nonnegative().optional(),
  durationMs: z.number().int().nonnegative().optional(),
}).strict();

export const RenameConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

export const ChatPreferencesRequestSchema = z.object({
  memoryEnabled: z.boolean(),
});

export const AgentMessageFeedbackRatingSchema = z.enum(["positive", "negative"]);

export const AgentMessageFeedbackReasonSchema = z.enum([
  "good_tone",
  "helpful",
  "warm",
  "remembered_context",
  "bad_tone",
  "too_long",
  "too_cold",
  "too_pushy",
  "wrong_memory",
  "unsafe",
  "other",
]);

export const AgentMessageFeedbackSchema = z.object({
  rating: AgentMessageFeedbackRatingSchema,
  reason: AgentMessageFeedbackReasonSchema.nullable(),
  note: z.string().nullable(),
  updatedAtMs: z.number().int().nonnegative(),
});

export const SubmitAgentMessageFeedbackRequestSchema = z.object({
  rating: AgentMessageFeedbackRatingSchema,
  reason: AgentMessageFeedbackReasonSchema.optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
});

export const ConversationItemSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  title: z.string(),
  messageCount: z.number(),
  updatedAtMs: z.number(),
  relationship: z.string(),
  lastMessage: z.string().nullable(),
  hasUnreadCareEvent: z.boolean(),
});

export const ConversationListSchema = z.object({
  conversations: z.array(ConversationItemSchema),
  nextCursor: z.string().nullable(),
});

export const MemoryWriteSummarySchema = z.object({
  status: z.enum(["queued", "rejected", "skipped", "written", "failed"]),
  writtenCount: z.number().int().nonnegative().max(2),
  summary: z.string().min(1).max(240),
  updatedAtMs: z.number().int().nonnegative(),
});
export type MemoryWriteSummary = z.infer<typeof MemoryWriteSummarySchema>;

export const ConversationMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  agentId: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  clientMessageId: z.string().nullable(),
  status: z.enum(["completed", "failed"]),
  createdAtMs: z.number(),
  feedback: AgentMessageFeedbackSchema.nullable(),
  memoryWrite: MemoryWriteSummarySchema.nullable().optional(),
});

export const ConversationHistorySchema = z.object({
  conversation: ConversationItemSchema,
  messages: z.array(ConversationMessageSchema),
  nextCursor: z.string().nullable(),
});

export const ChatWorkspaceSchema = z.object({
  agentId: z.string().min(1),
  memoryEnabled: z.boolean(),
});

export type ChatRequest = z.infer<typeof ChatRequestSchema>;
export type ChatLlmConfig = z.infer<typeof ChatLlmConfigSchema>;
export type ConversationProcessStage = z.infer<typeof ConversationProcessStageSchema>;
export type ConversationProcessStatus = z.infer<typeof ConversationProcessStatusSchema>;
export type ConversationProcessFieldKey = z.infer<typeof ConversationProcessFieldKeySchema>;
export type ConversationProcessField = z.infer<typeof ConversationProcessFieldSchema>;
export type ConversationProcessDetails = z.infer<typeof ConversationProcessDetailsSchema>;
export type ConversationProcessEvent = z.infer<typeof ConversationProcessEventSchema>;
export type ConversationItem = z.infer<typeof ConversationItemSchema>;
export type ConversationList = z.infer<typeof ConversationListSchema>;
export type ConversationHistory = z.infer<typeof ConversationHistorySchema>;
export type ChatWorkspace = z.infer<typeof ChatWorkspaceSchema>;
export type AgentMessageFeedback = z.infer<typeof AgentMessageFeedbackSchema>;
export type AgentMessageFeedbackRating = z.infer<typeof AgentMessageFeedbackRatingSchema>;
export type AgentMessageFeedbackReason = z.infer<typeof AgentMessageFeedbackReasonSchema>;
export type SubmitAgentMessageFeedbackRequest = z.infer<
  typeof SubmitAgentMessageFeedbackRequestSchema
>;
