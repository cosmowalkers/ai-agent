import { z } from "zod";

export const DEFAULT_CUSTOM_MODEL_HOSTS = [
  "api.deepseek.com",
  "api.openai.com",
  "openrouter.ai",
  "api.moonshot.cn",
  "api.moonshot.ai",
  "dashscope.aliyuncs.com",
] as const;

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

export const ConversationProcessDetailsSchema = z.object({
  conclusion: z.string().max(240).optional(),
  observed: z.array(z.string().max(160)).max(5).optional(),
  planned: z.array(z.string().max(160)).max(5).optional(),
  avoid: z.array(z.string().max(160)).max(5).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  fallback: z.boolean().optional(),
  fields: z.array(z.object({
    key: z.string().min(1).max(80),
    label: z.string().min(1).max(80),
    value: z.union([
      z.string().max(500),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(z.string().max(120)).max(12),
    ]),
    displayValue: z.union([z.string().max(500), z.array(z.string().max(120)).max(12)]).optional(),
    description: z.string().max(160).optional(),
  })).max(24).optional(),
});

export const ConversationProcessEventSchema = z.object({
  version: z.literal(1),
  turnId: z.string().min(1).max(160),
  sequence: z.number().int().nonnegative(),
  stage: ConversationProcessStageSchema,
  title: z.string().min(1).max(40),
  status: ConversationProcessStatusSchema,
  summary: z.string().min(1).max(240),
  details: ConversationProcessDetailsSchema.optional(),
  startedAtMs: z.number().int().nonnegative().optional(),
  completedAtMs: z.number().int().nonnegative().optional(),
  durationMs: z.number().int().nonnegative().optional(),
});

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
