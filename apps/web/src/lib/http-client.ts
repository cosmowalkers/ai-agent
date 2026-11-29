import { refreshAccessToken } from "@/auth/auth-api";
import { clearClientSession, readClientSession } from "@/auth/client-session";

function hasExplicitAuthorization(headers: HeadersInit | undefined) {
  return headers ? new Headers(headers).has("authorization") : false;
}

function createHeaders(headers: HeadersInit | undefined, token: string | null) {
  const nextHeaders = new Headers(headers);
  if (token && !nextHeaders.has("authorization")) {
    nextHeaders.set("authorization", `Bearer ${token}`);
  }
  return nextHeaders;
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

let refreshPromise: Promise<string> | null = null;
let refreshForAccessToken: string | null = null;

async function ensureClientRefresh(failedAccessToken: string | null) {
  const latestSession = readClientSession();
  if (
    latestSession &&
    failedAccessToken &&
    latestSession.accessToken !== failedAccessToken
  ) {
    return latestSession.accessToken;
  }

  if (!refreshPromise) {
    refreshForAccessToken = failedAccessToken;
    refreshPromise = refreshAccessToken().finally(() => {
      refreshPromise = null;
      refreshForAccessToken = null;
    });
  } else if (refreshForAccessToken !== failedAccessToken) {
    return readClientSession()?.accessToken ?? refreshPromise;
  }

  return refreshPromise;
}

export const authFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
) => {
  const explicitAuthorization = hasExplicitAuthorization(init.headers);
  const accessToken = readClientSession()?.accessToken ?? null;
  const response = await fetch(input, {
    ...init,
    headers: createHeaders(init.headers, accessToken),
  });

  if (explicitAuthorization || !(await shouldRefresh(response, input))) {
    return response;
  }

  try {
    const nextAccessToken = await ensureClientRefresh(accessToken);
    return await fetch(input, {
      ...init,
      headers: createHeaders(init.headers, nextAccessToken),
    });
  } catch (error) {
    clearClientSession();
    throw error;
  }
};
