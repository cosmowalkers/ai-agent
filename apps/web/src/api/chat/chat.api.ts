import type {
  AgentMemory,
  ApiResponse,
  ChatWorkspace,
  ConversationHistory,
  ConversationItem,
  ConversationList,
  SubmitAgentMessageFeedbackRequest,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";

export async function chatRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authFetch(webApiUrl(`/rpc/chat${path}`), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = await response.json() as ApiResponse<T>;
  if (!response.ok || !payload.ok) {
    throw new Error(!payload.ok ? payload.error.message : "请求失败，请重试");
  }
  return payload.data;
}

function query(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  return search.size ? `?${search}` : "";
}
export const getWorkspace = () => chatRequest<ChatWorkspace>("/workspace");
export const getConversations = (q?: string, cursor?: string, signal?: AbortSignal) =>
  chatRequest<ConversationList>(`/conversations${query({ q, cursor })}`, { signal });
export const createConversation = () => chatRequest<ConversationItem>("/conversations", { method: "POST" });
export const getConversation = (id: string, cursor?: string, signal?: AbortSignal) =>
  chatRequest<ConversationHistory>(`/conversations/${encodeURIComponent(id)}${query({ cursor })}`, { signal });
export const submitMessageFeedback = (
  agentId: string,
  messageId: string,
  payload: SubmitAgentMessageFeedbackRequest,
) =>
  chatRequest<{
    feedback: NonNullable<ConversationHistory["messages"][number]["feedback"]>;
  }>(
    `/inbox/${encodeURIComponent(agentId)}/messages/${encodeURIComponent(messageId)}/feedback`,
    { method: "POST", body: JSON.stringify(payload) },
  );
export const deleteMessageFeedback = (agentId: string, messageId: string) =>
  chatRequest<{ deleted: true }>(
    `/inbox/${encodeURIComponent(agentId)}/messages/${encodeURIComponent(messageId)}/feedback`,
    { method: "DELETE" },
  );
export const renameConversation = (id: string, title: string) =>
  chatRequest<ConversationItem>(`/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) });
export const deleteConversation = (id: string) =>
  chatRequest(`/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
export const updateMemoryEnabled = (memoryEnabled: boolean) =>
  chatRequest<ChatWorkspace>("/preferences", { method: "PATCH", body: JSON.stringify({ memoryEnabled }) });
export const getMemories = (cursor?: string, signal?: AbortSignal) =>
  chatRequest<{ memories: AgentMemory[]; nextCursor: string | null }>(`/memories${query({ cursor })}`, { signal });
export const deleteMemory = (id?: string) =>
  chatRequest(`/memories${id ? `/${encodeURIComponent(id)}` : ""}`, { method: "DELETE" });
