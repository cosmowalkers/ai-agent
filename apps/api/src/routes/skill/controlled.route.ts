import { zValidator } from "@hono/zod-validator";
import {
  buildSuccess,
  SkillPermissionUpdateSchema,
} from "@repo/contracts";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getDb } from "@/db/client";
import { skillBackgroundJobs, skillPermissionGrants } from "@/db/schema";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import { findUserAgentCompanionOwner } from "@/modules/agent/repository";
import { recordSkillAudit } from "@/modules/skill/policy-gate";
import {
  ensureBackgroundCatalog,
  getBackgroundDefinition,
} from "@/modules/skill/background-registry";
import {
  ensureToolCatalog,
  getToolDefinition,
} from "@/modules/skill/tool-registry";
import { cancelBackgroundJob, listBackgroundJobs } from "@/modules/skill/background-repository";
import { builtinSkillRegistry } from "@/modules/skill/registry";
import { workflowRegistry } from "@/modules/skill/workflow-registry";
import { toolRegistry } from "@/modules/skill/tool-registry";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));
const backgroundSchedulingEnabled = false;

route.get("/catalog", async (c) => {
  const promptSkills = builtinSkillRegistry.map((definition) => definition.manifest);
  const workflowSkills = workflowRegistry.map((definition) => definition.manifest);
  const toolSkills = toolRegistry.map((definition) => definition.manifest);
  const skills = [...promptSkills, ...workflowSkills, ...toolSkills].map((manifest) => ({
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    kind: manifest.kind,
    scopes: manifest.scopes,
    triggerExamples: manifest.triggerExamples,
    enabled: manifest.enabledByDefault,
    available: manifest.kind !== "background",
    permissionCodes: (manifest.permissions ?? []).map((permission) => permission.code),
  }));
  return c.json(buildSuccess({ skills }, createMeta()));
});

function publicGrant(row: typeof skillPermissionGrants.$inferSelect) {
  return {
    id: row.id,
    skillId: row.skillId,
    skillVersion: row.skillVersion,
    permission: row.permission,
    scopeType: row.scopeType,
    scopeId: row.scopeId,
    status: row.status,
    grantedAtMs: row.grantedAtMs,
    revokedAtMs: row.revokedAtMs,
    updatedAtMs: row.updatedAtMs,
  };
}

function publicJob(row: typeof skillBackgroundJobs.$inferSelect) {
  return {
    id: row.id,
    skillId: row.skillId,
    skillVersion: row.skillVersion,
    agentId: row.agentId,
    conversationId: row.conversationId,
    status: row.status,
    scheduledAtMs: row.scheduledAtMs,
    nextAttemptAtMs: row.nextAttemptAtMs,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    lastErrorCode: row.lastErrorCode,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    cancelledAtMs: row.cancelledAtMs,
  };
}

route.get("/permissions", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const rows = await db.select().from(skillPermissionGrants).where(
    eq(skillPermissionGrants.userId, userId),
  ).orderBy(skillPermissionGrants.updatedAtMs).all();
  return c.json(buildSuccess({ grants: rows.map(publicGrant) }, createMeta()));
});

route.patch(
  "/permissions",
  zValidator("json", SkillPermissionUpdateSchema),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get("auth").userId;
    const payload = c.req.valid("json");
    if (payload.permission === "proactive_message:write" && !backgroundSchedulingEnabled) {
      throw new HTTPException(501, { message: "后台定时提醒暂未开放，后续版本再启用" });
    }
    const scopeId = payload.scopeType === "agent"
      ? payload.scopeId
      : userId;
    if (!scopeId) throw new HTTPException(400, { message: "Agent Scope 需要提供 Agent ID" });
    if (payload.scopeType === "agent") {
      const agent = await findUserAgentCompanionOwner(db, { userId, agentId: scopeId });
      if (!agent) throw new HTTPException(404, { message: "Agent 不存在" });
    }
    // Built-in Skill definitions live in the reviewed code registry. Keep the
    // database catalog synchronized before writing a grant because the grant
    // table intentionally references skill_definitions with a foreign key.
    await ensureToolCatalog(db);
    await ensureBackgroundCatalog(db);
    const definition =
      getToolDefinition(payload.skillId, "1.0.0") ??
      getBackgroundDefinition(payload.skillId, "1.0.0");
    const requirement = definition?.permission;
    if (!requirement || requirement.code !== payload.permission) {
      throw new HTTPException(400, { message: "该 Skill 未声明此权限" });
    }
    const nowMs = Date.now();
    const current = await db.select().from(skillPermissionGrants).where(and(
      eq(skillPermissionGrants.userId, userId),
      eq(skillPermissionGrants.skillId, payload.skillId),
      eq(skillPermissionGrants.permission, payload.permission),
      eq(skillPermissionGrants.scopeType, payload.scopeType),
      eq(skillPermissionGrants.scopeId, scopeId),
    )).get();
    let row;
    if (payload.enabled) {
      row = current
        ? await db.update(skillPermissionGrants).set({
            status: "active",
            revokedAtMs: null,
            grantedAtMs: current.grantedAtMs ?? nowMs,
            updatedAtMs: nowMs,
          }).where(eq(skillPermissionGrants.id, current.id)).returning().get()
        : await db.insert(skillPermissionGrants).values({
            id: crypto.randomUUID(),
            userId,
            skillId: payload.skillId,
            skillVersion: definition.manifest.version,
            permission: payload.permission,
            scopeType: payload.scopeType,
            scopeId,
            grantedByUserId: userId,
            status: "active",
            grantedAtMs: nowMs,
            revokedAtMs: null,
            expiresAtMs: null,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          }).returning().get();
    } else if (current) {
      row = await db.update(skillPermissionGrants).set({
        status: "revoked",
        revokedAtMs: nowMs,
        updatedAtMs: nowMs,
      }).where(eq(skillPermissionGrants.id, current.id)).returning().get();
    } else {
      row = null;
    }
    await recordSkillAudit({
      db,
      userId,
      skillId: payload.skillId,
      skillVersion: definition.manifest.version,
      action: payload.enabled ? "permission.grant" : "permission.revoke",
      decision: "succeeded",
      scopeType: payload.scopeType,
      scopeId,
      metadata: { permission: payload.permission },
    });
    return c.json(buildSuccess({ grant: row ? publicGrant(row) : null }, createMeta()));
  },
);

route.get("/background-jobs", async (c) => {
  if (!backgroundSchedulingEnabled) {
    return c.json(buildSuccess({ jobs: [] }, createMeta()));
  }
  const jobs = await listBackgroundJobs({
    db: getDb(c.env.DB),
    userId: c.get("auth").userId,
    limit: 100,
  });
  return c.json(buildSuccess({ jobs: jobs.map(publicJob) }, createMeta()));
});

route.post("/background-jobs", async (c) => {
  throw new HTTPException(501, { message: "后台定时任务暂未开放，后续版本再启用" });
});

route.post("/background-jobs/:jobId/cancel", async (c) => {
  if (!backgroundSchedulingEnabled) {
    throw new HTTPException(501, { message: "后台定时提醒暂未开放，后续版本再启用" });
  }
  const row = await cancelBackgroundJob({
    db: getDb(c.env.DB),
    userId: c.get("auth").userId,
    jobId: c.req.param("jobId"),
  });
  if (!row) throw new HTTPException(409, { message: "任务已开始或已经结束，无法取消" });
  return c.json(buildSuccess({ job: publicJob(row) }, createMeta()));
});

export default route;
