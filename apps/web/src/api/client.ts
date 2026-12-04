import { hc } from "hono/client";
import type { AppType } from "@repo/api";
import { getWebServerEnv } from "@/env.server";

/**
 * Type-safe Hono RPC entry point for server-side Web integrations.
 *
 * Browser requests should continue to use the authenticated HTTP helpers in
 * `@/http` and `@/lib/http-client`, because those helpers preserve the
 * same-origin Pages proxy and coordinate HttpOnly-cookie refresh.
 */
export function createApiClient(baseURL = getWebServerEnv().API_BASE_URL) {
  return hc<AppType>(baseURL);
}

export const apiClient = createApiClient();

export function serverURL(path: string) {
  return new URL(path, getWebServerEnv().API_BASE_URL).toString();
}

export function createJsonRequestInit(body?: unknown): RequestInit {
  if (body === undefined) {
    return { method: "GET" };
  }

  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}
