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
  parts: z.array(z.looseObject({
    type: z.string().min(1),
    text: z.string().max(16_000).optional(),
  })).min(1).max(50),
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
