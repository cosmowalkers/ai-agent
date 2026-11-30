import { z } from "zod";

const InboxChatPartSchema = z.looseObject({
  type: z.string().min(1),
  text: z.string().max(16_000).optional(),
});

export const InboxChatMessageSchema = z.object({
  id: z.string().optional(),
  role: z.enum(["user", "assistant"]),
  parts: z.array(InboxChatPartSchema).min(1).max(50),
});

export const InboxChatLlmConfigSchema = z.object({
  providerName: z.string().trim().min(1).max(80).optional(),
  baseURL: z.string().trim().url().max(300),
  apiKey: z.string().trim().min(1).max(400),
  model: z.string().trim().min(1).max(120),
});

export const InboxChatRequestSchema = z.looseObject({
  conversationId: z.string().min(1).optional(),
  messages: z.array(InboxChatMessageSchema).min(1).max(20),
  llmConfig: InboxChatLlmConfigSchema.optional(),
  conversation: z
    .object({
      id: z.string().min(1).optional(),
      name: z.string().min(1).max(120),
      handle: z.string().min(1).max(120),
      headline: z.string().min(1).max(200),
      lastActive: z.string().min(1).max(80),
      status: z.string().min(1).max(80),
      relationship: z.string().min(1).max(120),
      topic: z.string().min(1).max(120),
      chemistry: z.string().min(1).max(80),
      chemistryLabel: z.string().min(1).max(80),
      rhythm: z.string().min(1).max(80),
      profileNote: z.string().min(1).max(2000),
      imageKey: z.string().nullable().optional(),
    })
    .optional(),
  mail: z.object({
    subject: z.string().min(1).max(200),
    sender: z.string().min(1).max(120),
    senderEmail: z.email(),
    teaser: z.string().min(1).max(2000),
  }),
});

export type InboxChatMessage = z.infer<typeof InboxChatMessageSchema>;
export type InboxChatLlmConfig = z.infer<typeof InboxChatLlmConfigSchema>;
export type InboxChatRequest = z.infer<typeof InboxChatRequestSchema>;

export const AgentConversationMessageSchema = z.object({
  id: z.string().min(1),
  conversationId: z.string().min(1),
  agentId: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  status: z.enum(["completed", "failed"]),
  createdAtMs: z.number().int().nonnegative(),
});

export const AgentConversationResponseSchema = z.object({
  conversationId: z.string().min(1),
  agentId: z.string().min(1),
  title: z.string().nullable(),
  summary: z.string().nullable(),
  messageCount: z.number().int().nonnegative(),
  openingMessage: z.string().nullable(),
  messages: z.array(AgentConversationMessageSchema),
  nextCursor: z.string().nullable(),
});

export const AgentConversationMessagesPageSchema = z.object({
  conversationId: z.string().min(1),
  agentId: z.string().min(1),
  messages: z.array(AgentConversationMessageSchema),
  nextCursor: z.string().nullable(),
});

export type AgentConversationMessage = z.infer<
  typeof AgentConversationMessageSchema
>;
export type AgentConversationResponse = z.infer<
  typeof AgentConversationResponseSchema
>;
export type AgentConversationMessagesPage = z.infer<
  typeof AgentConversationMessagesPageSchema
>;
