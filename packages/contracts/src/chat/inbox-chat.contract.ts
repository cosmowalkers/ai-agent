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

export const InboxChatRequestSchema = z
  .object({
    messages: z.array(InboxChatMessageSchema).min(1).max(20),
    mail: z.object({
      subject: z.string().min(1).max(200),
      sender: z.string().min(1).max(120),
      senderEmail: z.email(),
      teaser: z.string().min(1).max(2000),
    }),
  })
  .passthrough();

export type InboxChatRequest = z.infer<typeof InboxChatRequestSchema>;
