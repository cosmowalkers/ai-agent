import type { WebPasswordLoginRequest } from "@repo/contracts";
import type { Context } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import type { ApiBindings } from "@/types";
import {
  authMethodDisabledError,
  authRateLimitedError,
  invalidCredentialsError,
  webRoleRequiredError,
} from "./errors";
import { issueTokenPair } from "./jwt";
import { verifyPasswordHash } from "./password";
import { getIp, getUserAgent, normalizeEmail } from "./request-context";
import {
  createWebSession,
  findLoginUserByNormalizedEmail,
  getWebApplicationId,
  getWebRolesForUser,
  clearLoginFailures,
  insertRefreshToken,
  recordLoginFailure,
  isPasswordLoginEnabledForWeb,
} from "./repository";
import { hashTokenJti } from "./token-hash";
const loginLimitWindowMs = 5 * 60 * 1000;
const loginLimitMaxFailures = 10;

export async function handleWebPasswordLogin(params: {
  c: Context<{ Bindings: ApiBindings }>;
  payload: WebPasswordLoginRequest;
}) {
  const { c, payload } = params;
  const db = getDb(c.env.DB);
  const env = getApiEnv(c.env);
  const rateKey = `web:${normalizeEmail(payload.email)}:${getIp(c)}`;
  const fail = async (): Promise<never> => {
    if (await recordLoginFailure({ db, attemptKey: rateKey, nowMs: Date.now(), windowMs: loginLimitWindowMs }) > loginLimitMaxFailures) throw authRateLimitedError();
    throw invalidCredentialsError();
  };

  if (!(await isPasswordLoginEnabledForWeb(db))) {
    throw authMethodDisabledError();
  }

  const loginUser = await findLoginUserByNormalizedEmail(
    db,
    normalizeEmail(payload.email),
  );
  if (!loginUser) return fail();

  const isPasswordValid = await verifyPasswordHash({
    password: payload.password,
    passwordHash: loginUser.passwordHash,
    passwordAlgo: loginUser.passwordAlgo,
  });
  if (!isPasswordValid || loginUser.userStatus !== "active") {
    return fail();
  }

  const roles = await getWebRolesForUser(db, loginUser.userId);
  if (!roles.includes("web_user")) {
    throw webRoleRequiredError();
  }
  await clearLoginFailures({ db, attemptKey: rateKey });

  const nowMs = Date.now();
  const refreshExpiresAtMs = nowMs + env.REFRESH_TOKEN_TTL_SEC * 1000;
  const session = await createWebSession({
    db,
    userId: loginUser.userId,
    applicationId: await getWebApplicationId(db),
    userAgent: getUserAgent(c),
    ip: getIp(c),
    nowMs,
    expiresAtMs: refreshExpiresAtMs,
    roles,
  });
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
    sessionId: session.sessionId,
    jtiHash: await hashTokenJti(tokenPair.refreshJti),
    parentTokenId: null,
    issuedAtMs: nowMs,
    expiresAtMs: refreshExpiresAtMs,
  });

  return {
    accessToken: tokenPair.accessToken,
    refreshToken: tokenPair.refreshToken,
    tokenType: "Bearer" as const,
    expiresInSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshExpiresInSec: env.REFRESH_TOKEN_TTL_SEC,
    session,
  };
}
