import type { ApiResponse, OrderDetailResponse } from "@repo/contracts";
import { http } from "@/http";

export function getOrderDetail(): Promise<ApiResponse<OrderDetailResponse>> {
  return http.get<OrderDetailResponse>("/rpc/order/detail");
}
