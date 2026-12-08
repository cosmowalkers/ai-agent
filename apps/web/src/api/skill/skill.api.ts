import type {
  ApiResponse,
  SkillBackgroundJob,
  SkillPermissionGrant,
  SkillPermissionUpdate,
  SkillCatalogResponse,
  SkillSessionsResponse,
  SkillSessionSummary,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";

async function request<T>(basePath: string, path: string, init?: RequestInit) {
  const response = await authFetch(webApiUrl(`${basePath}${path}`), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = await response.json() as ApiResponse<T>;
  if (!response.ok || !payload.ok) {
    throw new Error(!payload.ok ? payload.error.message : "请求失败，请重试");
  }
  return payload.data;
}

export const getSkillSessions = (activeOnly = true, signal?: AbortSignal, conversationId?: string) =>
  request<SkillSessionsResponse>("/rpc/skills/sessions", `?activeOnly=${activeOnly ? "true" : "false"}${conversationId ? `&conversationId=${encodeURIComponent(conversationId)}` : ""}`, { signal });

export const cancelSkillSession = (sessionId: string) =>
  request<{ session: SkillSessionSummary }>("/rpc/skills/sessions", `/${encodeURIComponent(sessionId)}/cancel`, {
    method: "POST",
  });

export const getSkillPermissions = (signal?: AbortSignal) =>
  request<{ grants: SkillPermissionGrant[] }>("/rpc/skills", "/permissions", { signal });

export const getSkillCatalog = () =>
  authFetch(webApiUrl("/rpc/skills/catalog"), {
    headers: { "content-type": "application/json" },
  }).then(async (response) => {
    const payload = await response.json() as ApiResponse<SkillCatalogResponse>;
    if (!response.ok || !payload.ok) {
      throw new Error(!payload.ok ? payload.error.message : "读取技能目录失败");
    }
    return payload.data;
  });

export const updateSkillPermission = (payload: SkillPermissionUpdate) =>
  request<{ grant: SkillPermissionGrant | null }>("/rpc/skills", "/permissions", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });

export const getBackgroundJobs = () =>
  request<{ jobs: SkillBackgroundJob[] }>("/rpc/skills", "/background-jobs");

export const createBackgroundJob = (payload: {
  scheduledAtMs: number;
  agentId?: string;
  note?: string;
}) =>
  request<{ job: SkillBackgroundJob }>("/rpc/skills", "/background-jobs", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const cancelBackgroundJob = (jobId: string) =>
  request<{ job: SkillBackgroundJob }>(
    "/rpc/skills",
    `/background-jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
  );
