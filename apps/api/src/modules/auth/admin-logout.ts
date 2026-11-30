import type { AdminLogoutRequest } from "@repo/contracts";
import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import { refreshTokenInvalidError } from "./errors";
import { verifyRefreshToken } from "./jwt";
import { findRefreshTokenForSession, revokeSession } from "./repository";
import { hashTokenJti } from "./token-hash";

export async function handleAdminLogout(params: {
  c: Context<{ Bindings: ApiBindings }>;
  payload: AdminLogoutRequest;
}) {
  const { c, payload } = params;
  const db = getDb(c.env.DB);
  const env = getApiEnv(c.env);

  let claims;
  try {
    claims = await verifyRefreshToken({
      token: payload.refreshToken,
      secret: env.JWT_REFRESH_SECRET,
    });
  } catch {
    throw refreshTokenInvalidError();
  }

  const currentToken = await findRefreshTokenForSession({
    db,
    jtiHash: await hashTokenJti(claims.jti),
    sessionId: claims.sid,
  });

  if (!currentToken || currentToken.applicationCode !== "admin" || currentToken.userId !== claims.sub) {
    throw refreshTokenInvalidError();
  }

  await revokeSession({
    db,
    sessionId: currentToken.sessionId,
    revokedAtMs: Date.now(),
    reason: "logout",
  });

  return {
    success: true as const,
  };
}
