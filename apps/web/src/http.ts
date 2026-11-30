import type { ApiResponse } from "@repo/contracts";
import { BizCode } from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";

export type HttpQuery = Record<string, string | number | boolean | undefined>;
export type HttpGetOptions = { query?: HttpQuery; init?: RequestInit };
export type HttpPostOptions = { init?: RequestInit };

function buildSearchParams(query?: HttpQuery) {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `?${search}` : "";
}

function createRequestInit(
  method: "GET" | "POST",
  payload: unknown,
  init?: RequestInit,
): RequestInit {
  if (method === "GET") return { method, ...init };
  return {
    method,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    body: JSON.stringify(payload),
    ...init,
  };
}

async function request<TData>(
  method: "GET" | "POST",
  path: string,
  options?: { payload?: unknown; query?: HttpQuery; init?: RequestInit },
): Promise<ApiResponse<TData>> {
  try {
    const url = webApiUrl(`${path}${buildSearchParams(options?.query)}`);
    const response = await authFetch(
      url,
      createRequestInit(method, options?.payload, options?.init),
    );
    return await response.json();
  } catch (error) {
    return {
      ok: false,
      error: {
        code: BizCode.SYSTEM_UPSTREAM_TIMEOUT,
        message: error instanceof Error ? error.message : "API request failed",
      },
      meta: { requestId: "unavailable", timestamp: new Date().toISOString() },
    };
  }
}

export const http = {
  get<TData>(path: string, options?: HttpGetOptions) {
    return request<TData>("GET", path, {
      query: options?.query,
      init: options?.init,
    });
  },
  post<TReq, TData>(path: string, payload: TReq, options?: HttpPostOptions) {
    return request<TData>("POST", path, { payload, init: options?.init });
  },
};
