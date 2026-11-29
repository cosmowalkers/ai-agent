import type { ApiResponse, CatalogListResponse } from "@repo/contracts";
import { http } from "@/http";

export function getCatalogList(): Promise<ApiResponse<CatalogListResponse>> {
  return http.get<CatalogListResponse>("/rpc/catalog/list");
}
