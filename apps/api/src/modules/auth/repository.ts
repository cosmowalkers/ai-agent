import { and, eq, isNull, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import type { ApiDb } from "@/db/client";
import {
  applicationAuthMethods,
  applications,
  authSessions,
  passwordCredentials,
  refreshTokens,
  roles,
  userEmails,
  userRoleBindings,
  users,
} from "@/db/schema";
import type {
  LoginUserRecord,
  RefreshTokenRecord,
  SessionContext,
} from "./types";

export async function isPasswordLoginEnabledForAdmin(
  db: ApiDb,
): Promise<boolean> {
  const row = await db
    .select({ enabled: applicationAuthMethods.enabled })
    .from(applicationAuthMethods)
    .innerJoin(
      applications,
      eq(applications.id, applicationAuthMethods.applicationId),
    )
    .where(
      and(
        eq(applications.code, "admin"),
        eq(applications.status, "active"),
        eq(applicationAuthMethods.provider, "password"),
      ),
    )
    .limit(1)
    .get();

  return row?.enabled === 1;
}

export async function findLoginUserByNormalizedEmail(
  db: ApiDb,
  normalizedEmail: string,
): Promise<LoginUserRecord | null> {
  const row = await db
    .select({
      userId: users.id,
      emailId: userEmails.id,
      email: userEmails.email,
      userStatus: users.status,
      passwordHash: passwordCredentials.passwordHash,
      passwordAlgo: passwordCredentials.passwordAlgo,
    })
    .from(userEmails)
    .innerJoin(users, eq(users.id, userEmails.userId))
    .innerJoin(
      passwordCredentials,
      and(
        eq(passwordCredentials.userId, users.id),
        eq(passwordCredentials.emailId, userEmails.id),
      ),
    )
    .where(eq(userEmails.normalizedEmail, normalizedEmail))
    .limit(1)
    .get();

  return row
    ? {
        ...row,
        userStatus: row.userStatus as LoginUserRecord["userStatus"],
        passwordAlgo: row.passwordAlgo as LoginUserRecord["passwordAlgo"],
      }
    : null;
}

export async function getAdminRolesForUser(
  db: ApiDb,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ code: roles.code })
    .from(userRoleBindings)
    .innerJoin(roles, eq(roles.id, userRoleBindings.roleId))
    .innerJoin(applications, eq(applications.id, roles.applicationId))
    .where(
      and(
        eq(userRoleBindings.userId, userId),
        eq(userRoleBindings.status, "active"),
        eq(applications.code, "admin"),
      ),
    );

  return rows.map((row) => row.code);
}

export async function getAdminApplicationId(db: ApiDb): Promise<string> {
  const row = await db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.code, "admin"))
    .limit(1)
    .get();

  if (!row) {
    throw new Error("Admin application is missing");
  }

  return row.id;
}

export async function createAdminSession(params: {
  db: ApiDb;
  userId: string;
  applicationId: string;
  userAgent: string | null;
  ip: string | null;
  nowMs: number;
  expiresAtMs: number;
  roles: string[];
}): Promise<SessionContext> {
  const sessionId = uuidv7();

  await params.db.batch([
    params.db.insert(authSessions).values({
      id: sessionId,
      userId: params.userId,
      applicationId: params.applicationId,
      sessionType: "admin",
      deviceName: null,
      userAgent: params.userAgent,
      ip: params.ip,
      lastSeenAtMs: params.nowMs,
      createdAtMs: params.nowMs,
      expiresAtMs: params.expiresAtMs,
      revokedAtMs: null,
      revokeReason: null,
    }),
    params.db
      .update(users)
      .set({
        lastLoginAtMs: params.nowMs,
        updatedAtMs: params.nowMs,
      })
      .where(eq(users.id, params.userId)),
  ]);

  return {
    sessionId,
    userId: params.userId,
    app: "admin",
    roles: params.roles,
    expiresAtMs: params.expiresAtMs,
  };
}

export async function insertRefreshToken(params: {
  db: ApiDb;
  tokenId: string;
  sessionId: string;
  jtiHash: string;
  parentTokenId: string | null;
  issuedAtMs: number;
  expiresAtMs: number;
}): Promise<void> {
  await params.db.insert(refreshTokens).values({
    id: params.tokenId,
    sessionId: params.sessionId,
    jtiHash: params.jtiHash,
    parentTokenId: params.parentTokenId,
    issuedAtMs: params.issuedAtMs,
    expiresAtMs: params.expiresAtMs,
    usedAtMs: null,
    revokedAtMs: null,
    replacedByTokenId: null,
  });
}

export async function findRefreshTokenForSession(params: {
  db: ApiDb;
  jtiHash: string;
  sessionId: string;
}): Promise<RefreshTokenRecord | null> {
  const row = await params.db
    .select({
      tokenId: refreshTokens.id,
      sessionId: refreshTokens.sessionId,
      userId: authSessions.userId,
      applicationCode: applications.code,
      expiresAtMs: refreshTokens.expiresAtMs,
      usedAtMs: refreshTokens.usedAtMs,
      revokedAtMs: refreshTokens.revokedAtMs,
      sessionRevokedAtMs: authSessions.revokedAtMs,
    })
    .from(refreshTokens)
    .innerJoin(authSessions, eq(authSessions.id, refreshTokens.sessionId))
    .innerJoin(applications, eq(applications.id, authSessions.applicationId))
    .where(
      and(
        eq(refreshTokens.jtiHash, params.jtiHash),
        eq(refreshTokens.sessionId, params.sessionId),
      ),
    )
    .limit(1)
    .get();

  return row ?? null;
}

export async function markRefreshTokenUsed(params: {
  db: ApiDb;
  tokenId: string;
  usedAtMs: number;
}): Promise<boolean> {
  const updated = await params.db
    .update(refreshTokens)
    .set({ usedAtMs: params.usedAtMs })
    .where(
      and(
        eq(refreshTokens.id, params.tokenId),
        isNull(refreshTokens.usedAtMs),
        isNull(refreshTokens.revokedAtMs),
      ),
    )
    .returning({ id: refreshTokens.id });

  return updated.length === 1;
}

export async function updateRefreshRotation(params: {
  db: ApiDb;
  oldTokenId: string;
  newTokenId: string;
  sessionId: string;
  lastSeenAtMs: number;
}): Promise<void> {
  await params.db.batch([
    params.db
      .update(refreshTokens)
      .set({ replacedByTokenId: params.newTokenId })
      .where(eq(refreshTokens.id, params.oldTokenId)),
    params.db
      .update(authSessions)
      .set({ lastSeenAtMs: params.lastSeenAtMs })
      .where(eq(authSessions.id, params.sessionId)),
  ]);
}

export async function revokeSession(params: {
  db: ApiDb;
  sessionId: string;
  revokedAtMs: number;
  reason: string;
}): Promise<void> {
  await params.db.batch([
    params.db
      .update(authSessions)
      .set({
        revokedAtMs: sql`COALESCE(${authSessions.revokedAtMs}, ${params.revokedAtMs})`,
        revokeReason: sql`COALESCE(${authSessions.revokeReason}, ${params.reason})`,
      })
      .where(eq(authSessions.id, params.sessionId)),
    params.db
      .update(refreshTokens)
      .set({
        revokedAtMs: sql`COALESCE(${refreshTokens.revokedAtMs}, ${params.revokedAtMs})`,
      })
      .where(
        and(
          eq(refreshTokens.sessionId, params.sessionId),
          isNull(refreshTokens.revokedAtMs),
        ),
      ),
  ]);
}
