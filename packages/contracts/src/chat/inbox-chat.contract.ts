import { z } from "zod";

const InboxChatPartSchema = z
  .object({
    type: z.string().min(1),
    text: z.string().max(16_000).optional(),
  })
  .passthrough();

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

export const InboxChatRequestSchema = z
  .object({
    messages: z.array(InboxChatMessageSchema).min(1).max(20),
    llmConfig: InboxChatLlmConfigSchema.optional(),
    mail: z.object({
      subject: z.string().min(1).max(200),
      sender: z.string().min(1).max(120),
      senderEmail: z.email(),
      teaser: z.string().min(1).max(2000),
    }),
  })
  .passthrough();

export type InboxChatMessage = z.infer<typeof InboxChatMessageSchema>;
export type InboxChatLlmConfig = z.infer<typeof InboxChatLlmConfigSchema>;
export type InboxChatRequest = z.infer<typeof InboxChatRequestSchema>;
