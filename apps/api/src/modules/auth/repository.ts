import { and, eq, isNull, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import type { ApiDb } from "@/db/client";
import {
  applicationAuthMethods,
  applications,
  authSessions,
  defaultAvatarVersions,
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
  return isPasswordLoginEnabledForApplication(db, "admin");
}

export async function recordLoginFailure(params: {
  db: ApiDb;
  attemptKey: string;
  nowMs: number;
  windowMs: number;
}): Promise<number> {
  const row = await params.db.$client.prepare(`
    INSERT INTO auth_login_attempts
      (attempt_key, failure_count, reset_at_ms, updated_at_ms)
    VALUES (?, 1, ?, ?)
    ON CONFLICT(attempt_key) DO UPDATE SET
      failure_count = CASE
        WHEN reset_at_ms <= ? THEN 1
        ELSE failure_count + 1
      END,
      reset_at_ms = CASE
        WHEN reset_at_ms <= ? THEN ?
        ELSE reset_at_ms
      END,
      updated_at_ms = ?
    RETURNING failure_count
  `).bind(
    params.attemptKey,
    params.nowMs + params.windowMs,
    params.nowMs,
    params.nowMs,
    params.nowMs,
    params.nowMs + params.windowMs,
    params.nowMs,
  ).first<{ failure_count: number }>();
  return row?.failure_count ?? 1;
}

export async function clearLoginFailures(params: {
  db: ApiDb;
  attemptKey: string;
}) {
  await params.db.$client.prepare(
    "DELETE FROM auth_login_attempts WHERE attempt_key = ?",
  ).bind(params.attemptKey).run();
}

export async function isPasswordLoginEnabledForWeb(
  db: ApiDb,
): Promise<boolean> {
  return isPasswordLoginEnabledForApplication(db, "web");
}

export async function isPasswordLoginEnabledForApplication(
  db: ApiDb,
  applicationCode: "admin" | "web",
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
        eq(applications.code, applicationCode),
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

export async function findUserProfile(
  db: ApiDb,
  userId: string,
): Promise<{ id: string; name: string; email: string } | null> {
  const row = await db
    .select({
      id: users.id,
      name: users.displayName,
      email: userEmails.email,
    })
    .from(users)
    .innerJoin(userEmails, eq(userEmails.id, users.primaryEmailId))
    .where(eq(users.id, userId))
    .limit(1)
    .get();

  if (!row || row.name === null) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
  };
}

export async function hasActiveAdminSession(
  db: ApiDb,
  params: { sessionId: string; userId: string },
): Promise<boolean> {
  return hasActiveSessionForApplication(db, {
    ...params,
    application: "admin",
  });
}

export async function hasActiveSessionForApplication(
  db: ApiDb,
  params: {
    sessionId: string;
    userId: string;
    application: "admin" | "web";
  },
): Promise<boolean> {
  const row = await db
    .select({ id: authSessions.id })
    .from(authSessions)
    .innerJoin(applications, eq(applications.id, authSessions.applicationId))
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(
      and(
        eq(authSessions.id, params.sessionId),
        eq(authSessions.userId, params.userId),
        eq(authSessions.sessionType, params.application),
        eq(applications.code, params.application),
        eq(users.status, "active"),
        isNull(authSessions.revokedAtMs),
        sql`${authSessions.expiresAtMs} > ${Date.now()}`,
      ),
    )
    .limit(1)
    .get();

  return row !== undefined && row !== null;
}

export async function getAdminRolesForUser(
  db: ApiDb,
  userId: string,
): Promise<string[]> {
  return getRolesForApplication(db, userId, "admin");
}

export async function getWebRolesForUser(
  db: ApiDb,
  userId: string,
): Promise<string[]> {
  return getRolesForApplication(db, userId, "web");
}

export async function getRolesForApplication(
  db: ApiDb,
  userId: string,
  applicationCode: "admin" | "web",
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
        eq(roles.status, "active"),
        eq(applications.code, applicationCode),
      ),
    );

  return rows.map((row) => row.code);
}

export async function findRoleList(db: ApiDb) {
  return db
    .select({
      id: roles.id,
      applicationCode: applications.code,
      code: roles.code,
      name: roles.name,
      status: roles.status,
      createdAtMs: roles.createdAtMs,
      updatedAtMs: roles.updatedAtMs,
      disabledAtMs: roles.disabledAtMs,
      deletedAtMs: roles.deletedAtMs,
    })
    .from(roles)
    .innerJoin(applications, eq(applications.id, roles.applicationId))
    .where(sql`${roles.status} != 'deleted'`)
    .orderBy(
      sql`${applications.code} asc, ${roles.createdAtMs} desc, ${roles.id} desc`,
    );
}

export async function findApplicationIdByCode(
  db: ApiDb,
  code: string,
): Promise<string | null> {
  const row = await db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.code, code), eq(applications.status, "active")))
    .limit(1)
    .get();

  return row?.id ?? null;
}

export async function findRoleById(db: ApiDb, roleId: string) {
  return db
    .select({
      id: roles.id,
      code: roles.code,
      status: roles.status,
    })
    .from(roles)
    .where(eq(roles.id, roleId))
    .limit(1)
    .get();
}

export async function findRoleByApplicationAndCode(
  db: ApiDb,
  applicationId: string,
  code: string,
) {
  return db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.applicationId, applicationId), eq(roles.code, code)))
    .limit(1)
    .get();
}

export async function insertRole(params: {
  db: ApiDb;
  id: string;
  applicationId: string;
  code: string;
  name: string;
  nowMs: number;
}): Promise<void> {
  await params.db.insert(roles).values({
    id: params.id,
    applicationId: params.applicationId,
    code: params.code,
    name: params.name,
    status: "active",
    createdAtMs: params.nowMs,
    updatedAtMs: params.nowMs,
    disabledAtMs: null,
    deletedAtMs: null,
  });
}

export async function disableRole(params: {
  db: ApiDb;
  roleId: string;
  nowMs: number;
}): Promise<void> {
  await params.db
    .update(roles)
    .set({
      status: "disabled",
      updatedAtMs: params.nowMs,
      disabledAtMs: params.nowMs,
    })
    .where(eq(roles.id, params.roleId));
}

export async function deleteRole(params: {
  db: ApiDb;
  roleId: string;
  nowMs: number;
}): Promise<void> {
  await params.db
    .update(roles)
    .set({
      status: "deleted",
      updatedAtMs: params.nowMs,
      deletedAtMs: params.nowMs,
    })
    .where(eq(roles.id, params.roleId));
}

export async function insertDefaultAvatarVersion(params: {
  db: ApiDb;
  id: string;
  key: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdByUserId: string;
  createdAtMs: number;
}): Promise<void> {
  await params.db.insert(defaultAvatarVersions).values({
    id: params.id,
    avatarKey: params.key,
    fileName: params.fileName,
    contentType: params.contentType,
    sizeBytes: params.sizeBytes,
    createdByUserId: params.createdByUserId,
    createdAtMs: params.createdAtMs,
  });
}

export async function getAdminApplicationId(db: ApiDb): Promise<string> {
  return getApplicationIdByCode(db, "admin");
}

export async function getWebApplicationId(db: ApiDb): Promise<string> {
  return getApplicationIdByCode(db, "web");
}

export async function getApplicationIdByCode(
  db: ApiDb,
  applicationCode: "admin" | "web",
): Promise<string> {
  const row = await db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.code, applicationCode))
    .limit(1)
    .get();

  if (!row) {
    throw new Error(`${applicationCode} application is missing`);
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
  return createSession({
    ...params,
    applicationCode: "admin",
  });
}

export async function createWebSession(params: {
  db: ApiDb;
  userId: string;
  applicationId: string;
  userAgent: string | null;
  ip: string | null;
  nowMs: number;
  expiresAtMs: number;
  roles: string[];
}): Promise<SessionContext> {
  return createSession({
    ...params,
    applicationCode: "web",
  });
}

async function createSession(params: {
  db: ApiDb;
  userId: string;
  applicationId: string;
  applicationCode: "admin" | "web";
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
      sessionType: params.applicationCode,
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
    app: params.applicationCode,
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

export async function rotateRefreshTokenAtomically(params: {
  db: ApiDb;
  oldTokenId: string;
  newTokenId: string;
  sessionId: string;
  jtiHash: string;
  issuedAtMs: number;
  expiresAtMs: number;
  usedAtMs: number;
}): Promise<boolean> {
  const results = await params.db.$client.batch([
    params.db.$client.prepare(`
      UPDATE refresh_tokens
      SET used_at_ms = ?
      WHERE id = ? AND used_at_ms IS NULL AND revoked_at_ms IS NULL
    `).bind(params.usedAtMs, params.oldTokenId),
    params.db.$client.prepare(`
      INSERT INTO refresh_tokens
        (id, session_id, jti_hash, parent_token_id, issued_at_ms, expires_at_ms)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM refresh_tokens
        WHERE id = ? AND used_at_ms = ?
      )
    `).bind(
      params.newTokenId,
      params.sessionId,
      params.jtiHash,
      params.oldTokenId,
      params.issuedAtMs,
      params.expiresAtMs,
      params.oldTokenId,
      params.usedAtMs,
    ),
    params.db.$client.prepare(`
      UPDATE refresh_tokens
      SET replaced_by_token_id = ?
      WHERE id = ? AND used_at_ms = ?
    `).bind(params.newTokenId, params.oldTokenId, params.usedAtMs),
    params.db.$client.prepare(`
      UPDATE auth_sessions
      SET last_seen_at_ms = ?, expires_at_ms = ?
      WHERE id = ?
    `).bind(params.usedAtMs, params.expiresAtMs, params.sessionId),
  ]);
  return (results[0]?.meta.changes ?? 0) === 1 &&
    (results[1]?.meta.changes ?? 0) === 1 &&
    (results[2]?.meta.changes ?? 0) === 1;
}

export async function updateRefreshRotation(params: {
  db: ApiDb;
  oldTokenId: string;
  newTokenId: string;
  sessionId: string;
  lastSeenAtMs: number;
  expiresAtMs: number;
}): Promise<void> {
  await params.db.batch([
    params.db
      .update(refreshTokens)
      .set({ replacedByTokenId: params.newTokenId })
      .where(eq(refreshTokens.id, params.oldTokenId)),
    params.db
      .update(authSessions)
      .set({ lastSeenAtMs: params.lastSeenAtMs, expiresAtMs: params.expiresAtMs })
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
