import { getWebClientEnv } from "@/env.client";
import { clearClientSession, readClientSession } from "@/auth/client-session";

export const logout = async () => {
  const session = readClientSession();
  if (session) {
    await fetch(
      new URL("/auth/web/logout", getWebClientEnv().NEXT_PUBLIC_API_BASE_URL),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      },
    );
  }

  clearClientSession();
};
