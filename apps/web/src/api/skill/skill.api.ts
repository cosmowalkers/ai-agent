import type {
  ApiResponse,
  SkillBackgroundJob,
  SkillPermissionGrant,
  SkillPermissionUpdate,
  SkillSessionsResponse,
  SkillSessionSummary,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";

async function request<T>(path: string, init?: RequestInit) {
  const response = await authFetch(webApiUrl(`/rpc/skills/sessions${path}`), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = await response.json() as ApiResponse<T>;
  if (!response.ok || !payload.ok) {
    throw new Error(!payload.ok ? payload.error.message : "请求失败，请重试");
  }
  return payload.data;
}

export const getSkillSessions = (activeOnly = true, signal?: AbortSignal) =>
  request<SkillSessionsResponse>(`?activeOnly=${activeOnly ? "true" : "false"}`, { signal });

export const cancelSkillSession = (sessionId: string) =>
  request<{ session: SkillSessionSummary }>(`/${encodeURIComponent(sessionId)}/cancel`, {
    method: "POST",
  });

export const getSkillPermissions = () =>
  request<{ grants: SkillPermissionGrant[] }>("/permissions");

export const updateSkillPermission = (payload: SkillPermissionUpdate) =>
  request<{ grant: SkillPermissionGrant | null }>("/permissions", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });

export const getBackgroundJobs = () =>
  request<{ jobs: SkillBackgroundJob[] }>("/background-jobs");

export const createBackgroundJob = (payload: {
  scheduledAtMs: number;
  agentId?: string;
  note?: string;
}) =>
  request<{ job: SkillBackgroundJob }>("/background-jobs", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const cancelBackgroundJob = (jobId: string) =>
  request<{ job: SkillBackgroundJob }>(
    `/background-jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
  );
