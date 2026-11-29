import type { ApiResponse, AdminTokenRefreshResponse } from "@repo/contracts";
import { type NextRequest, NextResponse } from "next/server";
import { getAdminServerEnv } from "@/src/env.server";

const ACCESS_TOKEN_COOKIE = "admin_access_token";
const REFRESH_TOKEN_COOKIE = "admin_refresh_token";
const SESSION_COOKIE = "admin_session";

const PROTECTED_PATHS = ["/", "/profile"];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

function shouldTryRefresh(
  payload: ApiResponse<unknown> | null,
  status: number,
): boolean {
  return (
    status === 401 &&
    payload !== null &&
    !payload.ok &&
    payload.error.code === "AUTH.UNAUTHORIZED" &&
    payload.error.message === "Access token is invalid"
  );
}

function buildCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: false,
    path: "/",
    maxAge,
  };
}

async function fetchUserProfileStatus(accessToken: string, apiBaseUrl: string) {
  const response = await fetch(`${apiBaseUrl}/rpc/user/profile`, {
    headers: {
      authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });

  let payload: ApiResponse<unknown> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<unknown>;
  } catch {
    payload = null;
  }

  return {
    status: response.status,
    payload,
  };
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!isProtectedPath(pathname)) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
  const sessionCookie = request.cookies.get(SESSION_COOKIE)?.value;

  if (!accessToken || !refreshToken || !sessionCookie) {
    return NextResponse.next();
  }

  const env = getAdminServerEnv();
  const initial = await fetchUserProfileStatus(accessToken, env.API_BASE_URL);

  if (!shouldTryRefresh(initial.payload, initial.status)) {
    return NextResponse.next();
  }

  const refreshResponse = await fetch(
    `${env.API_BASE_URL}/auth/admin/token/refresh`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    },
  );

  let refreshPayload: ApiResponse<AdminTokenRefreshResponse> | null = null;
  try {
    refreshPayload =
      (await refreshResponse.json()) as ApiResponse<AdminTokenRefreshResponse>;
  } catch {
    refreshPayload = null;
  }

  if (!refreshPayload?.ok) {
    const response = NextResponse.next();
    response.cookies.delete(ACCESS_TOKEN_COOKIE);
    response.cookies.delete(REFRESH_TOKEN_COOKIE);
    response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  const refreshed = refreshPayload.data;
  const response = NextResponse.next();

  response.cookies.set(
    ACCESS_TOKEN_COOKIE,
    refreshed.accessToken,
    buildCookieOptions(60 * 15),
  );
  response.cookies.set(
    REFRESH_TOKEN_COOKIE,
    refreshed.refreshToken,
    buildCookieOptions(60 * 60 * 24 * 30),
  );
  response.cookies.set(
    SESSION_COOKIE,
    JSON.stringify(refreshed.session),
    buildCookieOptions(60 * 60 * 24 * 30),
  );

  return response;
}

export const config = {
  matcher: ["/", "/profile"],
};
