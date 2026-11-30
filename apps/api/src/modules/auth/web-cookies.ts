import type { Context } from "hono";
import type { ApiBindings } from "@/types";

export const WEB_ACCESS_TOKEN_COOKIE = "cow_web_access";
export const WEB_REFRESH_TOKEN_COOKIE = "cow_web_refresh";

type CookieOptions = {
  maxAge: number;
  secure: boolean;
  sameSite: "Lax";
};

function cookieOptions(
  c: Context<{ Bindings: ApiBindings }>,
  maxAge: number,
): CookieOptions {
  const production = c.env.APP_ENV === "production";
  return {
    maxAge,
    secure: production,
    sameSite: "Lax",
  };
}

function serializeCookie(name: string, value: string, options: CookieOptions) {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${Math.max(0, Math.floor(options.maxAge))}`,
    `SameSite=${options.sameSite}`,
    options.secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function getRequestCookie(c: Context, name: string) {
  const header = c.req.header("cookie");
  if (!header) return null;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }

  return null;
}

export function setWebAuthCookies(
  c: Context<{ Bindings: ApiBindings }>,
  tokens: {
    accessToken: string;
    refreshToken: string;
    expiresInSec: number;
    refreshExpiresInSec: number;
  },
) {
  c.header(
    "Set-Cookie",
    serializeCookie(
      WEB_ACCESS_TOKEN_COOKIE,
      tokens.accessToken,
      cookieOptions(c, tokens.expiresInSec),
    ),
    { append: true },
  );
  c.header(
    "Set-Cookie",
    serializeCookie(
      WEB_REFRESH_TOKEN_COOKIE,
      tokens.refreshToken,
      cookieOptions(c, tokens.refreshExpiresInSec),
    ),
    { append: true },
  );
}

export function clearWebAuthCookies(c: Context<{ Bindings: ApiBindings }>) {
  const options = cookieOptions(c, 0);
  c.header(
    "Set-Cookie",
    serializeCookie(WEB_ACCESS_TOKEN_COOKIE, "", options),
    { append: true },
  );
  c.header(
    "Set-Cookie",
    serializeCookie(WEB_REFRESH_TOKEN_COOKIE, "", options),
    { append: true },
  );
}
