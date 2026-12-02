import type { ConversationHistory, ConversationItem, ConversationProcessEvent } from "@repo/contracts";
import type { UIMessage } from "ai";

export type StoredMessage = ConversationHistory["messages"][number];
export type ThreadMessage = UIMessage<StoredMessage, { process: ConversationProcessEvent }>;

// Updating the first page must leave previously loaded pages in place.
export function mergeConversations(current: ConversationItem[], incoming: ConversationItem[]) {
  const updates = new Map(incoming.map((item) => [item.id, item]));
  const known = new Set(current.map((item) => item.id));
  return [
    ...incoming.filter((item) => !known.has(item.id)),
    ...current.map((item) => updates.get(item.id) ?? item),
  ];
}

export function uiMessages(messages: StoredMessage[]): ThreadMessage[] {
  return messages.map((message) => ({
    id: message.role === "user" ? message.clientMessageId ?? message.id : message.id,
    role: message.role,
    parts: [{ type: "text", text: message.content }],
    metadata: message,
  }));
}

// The server keys a reply by its user's client ID. Keep the live UI ID so
// attaching persistence metadata does not remount the rendered reply.
export function mergeThreadMessages(current: ThreadMessage[], incoming: StoredMessage[]): ThreadMessage[] {
  const byId = new Map(incoming.map((message) => [message.id, message]));
  const byClientId = new Map(incoming.filter((message) => message.clientMessageId)
    .map((message) => [message.clientMessageId!, message]));
  const used = new Set<string>();
  let userId: string | undefined;
  const merged = current.flatMap((message) => {
    if (message.role === "user") userId = message.id;
    const saved = byId.get(message.metadata?.id ?? message.id) ??
      byClientId.get(message.metadata?.clientMessageId ?? (
        message.role === "user" ? message.id : !message.metadata && userId ? `${userId}:assistant` : ""
      ));
    if (!saved) return [message];
    if (used.has(saved.id)) return [];
    used.add(saved.id);
    return [{ ...uiMessages([saved])[0]!, id: message.id }];
  });
  const known = new Set(merged.map((message) => message.metadata?.id ?? message.id));
  merged.push(...uiMessages(incoming.filter((message) => !used.has(message.id) && !known.has(message.id))));
  return merged.sort((a, b) => (a.metadata?.createdAtMs ?? Infinity) - (b.metadata?.createdAtMs ?? Infinity));
}
