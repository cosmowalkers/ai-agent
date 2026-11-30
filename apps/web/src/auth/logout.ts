import { webApiUrl } from "@/lib/api-url";
import { clearClientSession } from "@/auth/client-session";

export const logout = async () => {
  const response = await fetch(
      webApiUrl("/auth/web/logout"),
      { method: "POST", credentials: "include" },
    );
  if (!response.ok && response.status !== 401) {
    throw new Error("退出失败，请检查网络后重试");
  }
  clearClientSession();
};
