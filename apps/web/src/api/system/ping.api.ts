import type { ApiResponse, PingRequest, PingResponse } from "@repo/contracts";
import { http } from "@/http";

export const pingRequest: PingRequest = { name: "web" };

export function postPing(
  payload = pingRequest,
): Promise<ApiResponse<PingResponse>> {
  return http.post<PingRequest, PingResponse>("/rpc/system/ping", payload);
}
