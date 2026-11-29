import {
  type WebTokenRefreshRequest,
  webTokenRefreshResponseSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import {
  refreshTokenInvalidError,
  refreshTokenReplayedError,
  sessionRevokedError,
  webRoleRequiredError,
} from "./errors";
import { issueTokenPair, verifyRefreshToken } from "./jwt";
import {
  findRefreshTokenForSession,
  getWebRolesForUser,
  insertRefreshToken,
  markRefreshTokenUsed,
  revokeSession,
  updateRefreshRotation,
} from "./repository";
import { hashTokenJti } from "./token-hash";

export async function handleWebTokenRefresh(params: {
  c: Context<{ Bindings: ApiBindings }>;
  payload: WebTokenRefreshRequest;
}) {
  const { c, payload } = params;
  const db = getDb(c.env.ai_agent_local_auth);
  const env = getApiEnv(c.env);

  let claims;
  try {
    claims = await verifyRefreshToken({
      token: payload.refreshToken,
      secret: env.JWT_REFRESH_SECRET,
      expectedApp: "web",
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

  if (!currentToken || currentToken.applicationCode !== "web") {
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

  const roles = await getWebRolesForUser(db, claims.sub);
  if (!roles.includes("web_user")) {
    await revokeSession({
      db,
      sessionId: currentToken.sessionId,
      revokedAtMs: nowMs,
      reason: "web_role_missing",
    });
    throw webRoleRequiredError();
  }

  const refreshExpiresAtMs = nowMs + env.REFRESH_TOKEN_TTL_SEC * 1000;
  const session = {
    sessionId: currentToken.sessionId,
    userId: claims.sub,
    app: "web" as const,
    roles,
    expiresAtMs: refreshExpiresAtMs,
  };
  const tokenPair = await issueTokenPair({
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
  });

  return webTokenRefreshResponseSchema.parse({
    accessToken: tokenPair.accessToken,
    refreshToken: tokenPair.refreshToken,
    tokenType: "Bearer",
    expiresInSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshExpiresInSec: env.REFRESH_TOKEN_TTL_SEC,
    session,
  });
}
