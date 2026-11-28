import type { ApiResponse, PingRequest, PingResponse } from "@repo/contracts";
import { BizCode } from "@repo/contracts";
import { apiClient } from "@/api/client";

export const pingRequest: PingRequest = { name: "web" };
export async function postPing(
  payload = pingRequest,
): Promise<ApiResponse<PingResponse>> {
  try {
    return (await (
      await apiClient.rpc.system.ping.$post({ json: payload })
    ).json()) as ApiResponse<PingResponse>;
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
