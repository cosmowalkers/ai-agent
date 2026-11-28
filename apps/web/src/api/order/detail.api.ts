import type { ApiResponse, OrderDetailResponse } from "@repo/contracts";
import { apiClient } from "@/api/client";
export async function getOrderDetail(): Promise<
  ApiResponse<OrderDetailResponse>
> {
  return (await apiClient.rpc.order.detail.$get()).json();
}
