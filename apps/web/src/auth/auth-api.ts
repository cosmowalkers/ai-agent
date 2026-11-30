import type {
  ApiResponse,
  WebClientAuthResponse,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import {
  clearClientSession,
  saveClientSessionMetadata,
} from "@/auth/client-session";

export async function refreshAccessToken() {
  const response = await fetch(webApiUrl("/auth/web/token/refresh"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
  });
  const payload = (await response.json()) as ApiResponse<WebClientAuthResponse>;

  if (!response.ok || !payload.ok) {
    if (response.status === 401 || response.status === 403) clearClientSession();
    if (payload.ok) throw new Error("Session refresh failed");
    throw new Error(payload.error.message);
  }

  saveClientSessionMetadata(payload.data.session);
  return payload.data;
}

export async function loginByPassword(email: string, password: string) {
  const response = await fetch(webApiUrl("/auth/web/password/login"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
    credentials: "include",
  });
  const payload = (await response.json()) as ApiResponse<WebClientAuthResponse>;

  if (!response.ok || !payload.ok) throw new Error(!payload.ok ? payload.error.message : "登录失败，请重试");
  saveClientSessionMetadata(payload.data.session);
  return payload.data;
}
