import type { ApiResponse, WebPasswordLoginResponse } from "@repo/contracts";
import { saveClientSession } from "@/auth/client-session";
import { getWebClientEnv } from "@/env.client";

export type WebLoginInput = {
  email: string;
  password: string;
};

export async function loginByApi(input: WebLoginInput) {
  const response = await fetch(
    new URL(
      "/auth/web/password/login",
      getWebClientEnv().NEXT_PUBLIC_API_BASE_URL,
    ),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  const payload =
    (await response.json()) as ApiResponse<WebPasswordLoginResponse>;

  if (!payload.ok) throw new Error(payload.error.message);
  saveClientSession(payload.data);
  return payload.data;
}
