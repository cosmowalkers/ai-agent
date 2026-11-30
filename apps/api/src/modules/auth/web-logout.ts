import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import { refreshTokenInvalidError } from "./errors";
import { verifyRefreshToken } from "./jwt";
import { findRefreshTokenForSession, revokeSession } from "./repository";
import { hashTokenJti } from "./token-hash";
import { getRequestCookie, WEB_REFRESH_TOKEN_COOKIE } from "./web-cookies";

export async function handleWebLogout(params: {
  c: Context<{ Bindings: ApiBindings }>;
}) {
  const { c } = params;
  const db = getDb(c.env.DB);
  const env = getApiEnv(c.env);

  const refreshToken = getRequestCookie(c, WEB_REFRESH_TOKEN_COOKIE);
  if (!refreshToken) return { success: true as const };

  let claims;
  try {
    claims = await verifyRefreshToken({
      token: refreshToken,
      secret: env.JWT_REFRESH_SECRET,
      expectedApp: "web",
    });
  } catch {
    throw refreshTokenInvalidError();
  }

  const currentToken = await findRefreshTokenForSession({
    db,
    jtiHash: await hashTokenJti(claims.jti),
    sessionId: claims.sid,
  });
  if (!currentToken || currentToken.applicationCode !== "web" || currentToken.userId !== claims.sub) {
    throw refreshTokenInvalidError();
  }

  await revokeSession({
    db,
    sessionId: currentToken.sessionId,
    revokedAtMs: Date.now(),
    reason: "logout",
  });

  return { success: true as const };
}
