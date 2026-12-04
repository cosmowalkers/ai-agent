import { refreshAccessToken } from "@/auth/auth-api";
import { webApiUrl } from "@/lib/api-url";

function hasExplicitAuthorization(headers: HeadersInit | undefined) {
  return headers ? new Headers(headers).has("authorization") : false;
}

async function shouldRefresh(response: Response, input: RequestInfo | URL) {
  if (
    response.status !== 401 ||
    String(input).includes("/auth/web/token/refresh")
  ) {
    return false;
  }

  try {
    const payload = (await response.clone().json()) as {
      ok?: boolean;
      error?: { code?: string; message?: string };
    };
    return (
      payload.ok === false &&
      payload.error?.code === "AUTH.UNAUTHORIZED" &&
      payload.error.message === "Access token is invalid"
    );
  } catch {
    return false;
  }
}

let refreshPromise: Promise<unknown> | null = null;
let refreshGeneration = 0;

async function ensureClientRefresh(generation: number) {
  if (generation !== refreshGeneration) return;
  if (!refreshPromise) {
    const refresh = async () => {
      // A different tab may have rotated the cookies while we waited for its
      // lock. Probe with the current cookie before rotating again.
      const response = await fetch(webApiUrl("/rpc/user/profile"), {
        credentials: "include", cache: "no-store",
      });
      if (response.status === 401) await refreshAccessToken();
      else if (!response.ok) throw new Error("Session check failed");
      refreshGeneration++;
    };
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    refreshPromise = (locks
      ? locks.request("cow-web-session-refresh", refresh)
      : refresh()).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export const authFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
) => {
  const request = new Request(input, { ...init, credentials: init.credentials ?? "include" });
  const explicitAuthorization = hasExplicitAuthorization(request.headers);
  const retry = request.clone();
  const generation = refreshGeneration;
  const response = await fetch(request);

  if (explicitAuthorization || !(await shouldRefresh(response, input))) {
    return response;
  }

  await ensureClientRefresh(generation);
  return fetch(retry as unknown as RequestInfo);
};
