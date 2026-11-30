import {
  adminTokenRefreshResponseSchema,
  type AdminTokenRefreshRequest,
} from "@repo/contracts";
import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import {
  adminRoleRequiredError,
  refreshTokenInvalidError,
  refreshTokenReplayedError,
  sessionRevokedError,
} from "./errors";
import { issueAdminTokenPair, verifyRefreshToken } from "./jwt";
import {
  findRefreshTokenForSession,
  getAdminRolesForUser,
  insertRefreshToken,
  markRefreshTokenUsed,
  revokeSession,
  updateRefreshRotation,
} from "./repository";
import { hashTokenJti } from "./token-hash";

export async function handleAdminTokenRefresh(params: {
  c: Context<{ Bindings: ApiBindings }>;
  payload: AdminTokenRefreshRequest;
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

  const nowMs = Date.now();
  const currentToken = await findRefreshTokenForSession({
    db,
    jtiHash: await hashTokenJti(claims.jti),
    sessionId: claims.sid,
  });

  if (!currentToken || currentToken.applicationCode !== "admin" || currentToken.userId !== claims.sub) {
    throw refreshTokenInvalidError();
  }

  if (currentToken.sessionRevokedAtMs !== null) {
    throw sessionRevokedError();
  }

  if (currentToken.revokedAtMs !== null || currentToken.expiresAtMs <= nowMs) {
    throw refreshTokenInvalidError();
  }

  if (currentToken.usedAtMs !== null) {
    await revokeSession({
      db,
      sessionId: currentToken.sessionId,
      revokedAtMs: nowMs,
      reason: "refresh_token_replay",
    });
    throw refreshTokenReplayedError();
  }

  const markedUsed = await markRefreshTokenUsed({
    db,
    tokenId: currentToken.tokenId,
    usedAtMs: nowMs,
  });

  if (!markedUsed) {
    await revokeSession({
      db,
      sessionId: currentToken.sessionId,
      revokedAtMs: nowMs,
      reason: "refresh_token_replay",
    });
    throw refreshTokenReplayedError();
  }

  const roles = await getAdminRolesForUser(db, claims.sub);
  if (roles.length === 0) {
    await revokeSession({
      db,
      sessionId: currentToken.sessionId,
      revokedAtMs: nowMs,
      reason: "admin_role_missing",
    });
    throw adminRoleRequiredError();
  }

  const refreshExpiresAtMs = nowMs + env.REFRESH_TOKEN_TTL_SEC * 1000;
  const session = {
    sessionId: currentToken.sessionId,
    userId: claims.sub,
    app: "admin" as const,
    roles,
    expiresAtMs: refreshExpiresAtMs,
  };
  const tokenPair = await issueAdminTokenPair({
    session,
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtlSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshTtlSec: env.REFRESH_TOKEN_TTL_SEC,
  });

  await insertRefreshToken({
    db,
    tokenId: tokenPair.refreshJti,
    sessionId: currentToken.sessionId,
    jtiHash: await hashTokenJti(tokenPair.refreshJti),
    parentTokenId: currentToken.tokenId,
    issuedAtMs: nowMs,
    expiresAtMs: refreshExpiresAtMs,
  });

  await updateRefreshRotation({
    db,
    oldTokenId: currentToken.tokenId,
    newTokenId: tokenPair.refreshJti,
    sessionId: currentToken.sessionId,
    lastSeenAtMs: nowMs,
    expiresAtMs: refreshExpiresAtMs,
  });

  return adminTokenRefreshResponseSchema.parse({
    accessToken: tokenPair.accessToken,
    refreshToken: tokenPair.refreshToken,
    tokenType: "Bearer",
    expiresInSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshExpiresInSec: env.REFRESH_TOKEN_TTL_SEC,
    session,
  });
}
