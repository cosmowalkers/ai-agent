import type {
  AgentCareEvent,
  AgentCarePlan,
  ApiResponse,
  GenerateAgentCareEventRequest,
  UpsertAgentCarePlanRequest,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";

async function agentRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await authFetch(webApiUrl(`/rpc/agent/my${path}`), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !payload.ok) {
    throw new Error(!payload.ok ? payload.error.message : "请求失败，请重试");
  }
  return payload.data;
}

export const getAgentCarePlan = (agentId: string) =>
  agentRequest<{ plan: AgentCarePlan }>(
    `/${encodeURIComponent(agentId)}/care-plan`,
  );

export const updateAgentCarePlan = (
  agentId: string,
  input: UpsertAgentCarePlanRequest,
) =>
  agentRequest<{ plan: AgentCarePlan }>(
    `/${encodeURIComponent(agentId)}/care-plan`,
    { method: "PATCH", body: JSON.stringify(input) },
  );

export const getAgentCareEvents = (agentId: string) =>
  agentRequest<{ events: AgentCareEvent[] }>(
    `/${encodeURIComponent(agentId)}/care-events`,
  );

export const generateAgentCareEvent = (
  agentId: string,
  input: GenerateAgentCareEventRequest = {},
) =>
  agentRequest<{ event: AgentCareEvent }>(
    `/${encodeURIComponent(agentId)}/care-events/generate`,
    { method: "POST", body: JSON.stringify(input) },
  );
