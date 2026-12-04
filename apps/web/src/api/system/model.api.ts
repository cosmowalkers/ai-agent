import type { ApiResponse, ChatLlmConfig } from "@repo/contracts";
import { authFetch } from "@/lib/http-client";
import { webApiUrl } from "@/lib/api-url";

export async function testModelConnection(config: ChatLlmConfig) {
  const response = await authFetch(webApiUrl("/rpc/chat/model-test"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(config),
  });
  const payload = await response.json() as ApiResponse<{
    connected: boolean;
    providerName: string;
    model: string;
  }>;
  if (!response.ok || !payload.ok) {
    throw new Error(!payload.ok ? payload.error.message : "连接测试失败，请重试");
  }
  return payload.data;
}
