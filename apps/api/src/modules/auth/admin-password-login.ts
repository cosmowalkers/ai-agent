import { adminPasswordLoginResponseSchema } from "@repo/contracts";
import type { AdminPasswordLoginRequest } from "@repo/contracts";
import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import {
  adminRoleRequiredError,
  authMethodDisabledError,
  invalidCredentialsError,
} from "./errors";
import { issueAdminTokenPair } from "./jwt";
import { verifyPasswordHash } from "./password";
import { getIp, getUserAgent, normalizeEmail } from "./request-context";
import {
  createAdminSession,
  findLoginUserByNormalizedEmail,
  getAdminApplicationId,
  getAdminRolesForUser,
  insertRefreshToken,
  isPasswordLoginEnabledForAdmin,
} from "./repository";
import { hashTokenJti } from "./token-hash";

export async function handleAdminPasswordLogin(params: {
  c: Context<{ Bindings: ApiBindings }>;
  payload: AdminPasswordLoginRequest;
}) {
  const { c, payload } = params;
  const db = getDb(c.env.ai_agent_local_auth);
  const env = getApiEnv(c.env);

  if (!(await isPasswordLoginEnabledForAdmin(db))) {
    throw authMethodDisabledError();
  }

  const loginUser = await findLoginUserByNormalizedEmail(
    db,
    normalizeEmail(payload.email),
  );

  if (!loginUser) {
    throw invalidCredentialsError();
  }

  const isPasswordValid = await verifyPasswordHash({
    password: payload.password,
    passwordHash: loginUser.passwordHash,
    passwordAlgo: loginUser.passwordAlgo,
  });

  if (!isPasswordValid || loginUser.userStatus !== "active") {
    throw invalidCredentialsError();
  }

  const roles = await getAdminRolesForUser(db, loginUser.userId);
  if (roles.length === 0) {
    throw adminRoleRequiredError();
  }

  const applicationId = await getAdminApplicationId(db);
  const nowMs = Date.now();
  const refreshExpiresAtMs = nowMs + env.REFRESH_TOKEN_TTL_SEC * 1000;
  const session = await createAdminSession({
    db,
    userId: loginUser.userId,
    applicationId,
    userAgent: getUserAgent(c),
    ip: getIp(c),
    nowMs,
    expiresAtMs: refreshExpiresAtMs,
    roles,
  });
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
    sessionId: session.sessionId,
    jtiHash: await hashTokenJti(tokenPair.refreshJti),
    parentTokenId: null,
    issuedAtMs: nowMs,
    expiresAtMs: refreshExpiresAtMs,
  });

  return adminPasswordLoginResponseSchema.parse({
    accessToken: tokenPair.accessToken,
    refreshToken: tokenPair.refreshToken,
    tokenType: "Bearer",
    expiresInSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshExpiresInSec: env.REFRESH_TOKEN_TTL_SEC,
    session,
  });
}
