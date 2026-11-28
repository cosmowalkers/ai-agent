import type { ApiResponse, UserProfileResponse } from "@repo/contracts";
import { apiClient } from "@/api/client";
export async function getUserProfile(): Promise<
  ApiResponse<UserProfileResponse>
> {
  return (await apiClient.rpc.user.profile.$get()).json();
}
