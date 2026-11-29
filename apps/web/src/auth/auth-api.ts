import type {
  ApiResponse,
  WebPasswordLoginResponse,
  WebTokenRefreshResponse,
} from "@repo/contracts";
import { getWebClientEnv } from "@/env.client";
import {
  clearClientSession,
  readClientSession,
  saveClientRefreshSession,
  saveClientSession,
} from "@/auth/client-session";

function apiUrl(path: string) {
  return new URL(path, getWebClientEnv().NEXT_PUBLIC_API_BASE_URL);
}

export async function refreshAccessToken() {
  const storedSession = readClientSession();
  if (!storedSession) throw new Error("Session refresh failed");

  const response = await fetch(apiUrl("/auth/web/token/refresh"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: storedSession.refreshToken }),
  });
  const payload =
    (await response.json()) as ApiResponse<WebTokenRefreshResponse>;

  if (!payload.ok) {
    clearClientSession();
    throw new Error(payload.error.message);
  }

  saveClientRefreshSession(payload.data);
  return payload.data.accessToken;
}

export async function loginByPassword(email: string, password: string) {
  const response = await fetch(apiUrl("/auth/web/password/login"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const payload =
    (await response.json()) as ApiResponse<WebPasswordLoginResponse>;

  if (!payload.ok) throw new Error(payload.error.message);
  saveClientSession(payload.data);
  return payload.data;
}
