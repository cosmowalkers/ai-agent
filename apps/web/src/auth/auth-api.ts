import type {
  ApiResponse,
  WebClientAuthResponse,
} from "@repo/contracts";
import { webApiUrl } from "@/lib/api-url";
import {
  clearClientSession,
  saveClientSessionMetadata,
} from "@/auth/client-session";
import { getAuthErrorMessage } from "@/auth/auth-messages";

export { getAuthErrorMessage };

export async function refreshAccessToken() {
  const response = await fetch(webApiUrl("/auth/web/token/refresh"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
  });
  const payload = (await response.json()) as ApiResponse<WebClientAuthResponse>;

  if (!response.ok || !payload.ok) {
    if (response.status === 401 || response.status === 403) clearClientSession();
    if (payload.ok) throw new Error("登录状态已失效，请重新登录。");
    throw new Error(
      getAuthErrorMessage(payload.error.code, "登录状态已失效，请重新登录。"),
    );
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

  if (!response.ok || !payload.ok) {
    throw new Error(
      payload.ok
        ? "登录失败，请稍后重试。"
        : getAuthErrorMessage(payload.error.code),
    );
  }
  saveClientSessionMetadata(payload.data.session);
  return payload.data;
}
