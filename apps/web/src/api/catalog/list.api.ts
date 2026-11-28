import type { ApiResponse, CatalogListResponse } from "@repo/contracts";
import { apiClient } from "@/api/client";
export async function getCatalogList(): Promise<
  ApiResponse<CatalogListResponse>
> {
  return (await apiClient.rpc.catalog.list.$get()).json();
}
