import { getWebClientEnv } from "@/env.client";
import { getWebServerEnv } from "@/env.server";

export function webApiUrl(path: string) {
  if (typeof window === "undefined") {
    return new URL(path, getWebServerEnv().API_BASE_URL);
  }
  const env = getWebClientEnv();
  // Pages' Worker forwards /api to the API so production auth cookies remain
  // first-party even when the API is deployed on workers.dev.
  return env.NEXT_PUBLIC_APP_ENV === "production"
    ? new URL(`/api${path}`, window.location.origin)
    : new URL(path, env.NEXT_PUBLIC_API_BASE_URL);
}
