import type { ApiResponse, SystemHealthResponse } from "@repo/contracts";
import { http } from "@/http";

export function getHealth(): Promise<ApiResponse<SystemHealthResponse>> {
  return http.get<SystemHealthResponse>("/health");
}
