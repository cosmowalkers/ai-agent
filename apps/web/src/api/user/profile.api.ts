import type { ApiResponse, UserProfileResponse } from "@repo/contracts";
import { http } from "@/http";

export function getUserProfile(): Promise<ApiResponse<UserProfileResponse>> {
  return http.get<UserProfileResponse>("/rpc/user/profile");
}
