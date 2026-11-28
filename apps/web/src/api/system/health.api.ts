import type { ApiResponse, SystemHealthResponse } from "@repo/contracts";
import { BizCode } from "@repo/contracts";
import { apiClient } from "@/api/client";

export async function getHealth(): Promise<ApiResponse<SystemHealthResponse>> {
  try {
    return (await apiClient.health.$get()).json() as Promise<
      ApiResponse<SystemHealthResponse>
    >;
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
