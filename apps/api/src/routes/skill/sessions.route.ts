import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, eq } from "drizzle-orm";
import { buildSuccess } from "@repo/contracts";
import { getDb } from "@/db/client";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import {
  cancelConfiguredSkillTurn,
  listWorkflowRuns,
  listWorkflowSessions,
} from "@/modules/skill";
import { getWorkflowDefinition } from "@/modules/skill/workflow-registry";
import { skillSessions } from "@/db/schema";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));

function publicSession(row: typeof skillSessions.$inferSelect) {
  return {
    id: row.id,
    skillId: row.skillId,
    skillVersion: row.skillVersion,
    status: row.status,
    chatScope: row.chatScope,
    scopeType: row.scopeType,
    currentStep: row.currentStep,
    pendingQuestion: row.pendingQuestion,
    revision: row.revision,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    expiresAtMs: row.expiresAtMs,
    completedAtMs: row.completedAtMs,
    cancelledAtMs: row.cancelledAtMs,
    skillName: getWorkflowDefinition(row.skillId, row.skillVersion)?.manifest.name ?? row.skillId,
  };
}

route.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const activeOnly = c.req.query("activeOnly") !== "false";
  const limit = Math.max(1, Math.min(Number(c.req.query("limit") ?? 20) || 20, 50));
  const [sessions, runs] = await Promise.all([
    listWorkflowSessions({ db, userId, activeOnly, limit }),
    listWorkflowRuns(db, userId, limit),
  ]);
  return c.json(buildSuccess({
    sessions: sessions.map(publicSession),
    runs: runs.map((run) => ({
      id: run.id,
      skillId: run.skillId,
      skillVersion: run.skillVersion,
      status: run.status,
      trigger: run.trigger,
      selectionReason: run.selectionReason,
      sessionId: run.sessionId,
      createdAtMs: run.createdAtMs,
      completedAtMs: run.completedAtMs,
    })),
  }, createMeta()));
});

route.post("/:sessionId/cancel", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const sessionId = c.req.param("sessionId");
  const session = await db.select().from(skillSessions).where(and(
    eq(skillSessions.id, sessionId),
    eq(skillSessions.userId, userId),
  )).get();
  if (!session) throw new HTTPException(404, { message: "Workflow Session 不存在" });
  const cancelled = await cancelConfiguredSkillTurn({
    db,
    userId,
    conversationId: session.conversationId,
  });
  if (!cancelled) throw new HTTPException(409, { message: "Workflow Session 已结束，无法取消" });
  return c.json(buildSuccess({ session: publicSession(cancelled) }, createMeta()));
});

export default route;
