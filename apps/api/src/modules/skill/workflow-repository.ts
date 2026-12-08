import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillArtifacts, skillRuns, skillSessions } from "@/db/schema";
import type { WorkflowSkillDefinition, LongTermGoalPlanningState } from "./workflow-types";

export type WorkflowSessionRow = typeof skillSessions.$inferSelect;

const openStatuses = ["active", "waiting_user"] as const;

async function expireSessions(db: ApiDb, params: { userId: string; conversationId?: string; nowMs: number }) {
  await db.update(skillSessions).set({
    status: "expired",
    currentStep: "expired",
    pendingQuestion: null,
    updatedAtMs: params.nowMs,
  }).where(and(
    eq(skillSessions.userId, params.userId),
    inArray(skillSessions.status, [...openStatuses]),
    lte(skillSessions.expiresAtMs, params.nowMs),
    params.conversationId ? eq(skillSessions.conversationId, params.conversationId) : undefined,
  )).run();
}

export async function findOpenWorkflowSession(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  await expireSessions(params.db, { ...params, nowMs });
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.userId, params.userId),
    eq(skillSessions.conversationId, params.conversationId),
    inArray(skillSessions.status, [...openStatuses]),
  )).orderBy(desc(skillSessions.updatedAtMs)).limit(1).get();
}

export async function findWorkflowSessionForMessage(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  sourceMessageId: string;
  nowMs?: number;
}) {
  await expireSessions(params.db, {
    userId: params.userId,
    conversationId: params.conversationId,
    nowMs: params.nowMs ?? Date.now(),
  });
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.userId, params.userId),
    eq(skillSessions.conversationId, params.conversationId),
    eq(skillSessions.lastSourceMessageId, params.sourceMessageId),
  )).orderBy(desc(skillSessions.updatedAtMs)).limit(1).get();
}

export async function findLatestPlanningSession(params: { db: ApiDb; userId: string; conversationId: string }) {
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.userId, params.userId),
    eq(skillSessions.conversationId, params.conversationId),
    eq(skillSessions.skillId, "long-term-goal-planning"),
  )).orderBy(desc(skillSessions.updatedAtMs)).limit(1).get();
}

export function parseWorkflowState(
  definition: WorkflowSkillDefinition,
  stateJson: string,
) {
  return definition.parseState(JSON.parse(stateJson)) as LongTermGoalPlanningState;
}

export async function cancelWorkflowSession(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  sessionId: string;
  expectedRevision: number;
  definition?: WorkflowSkillDefinition;
}) {
  const nowMs = Date.now();
  const prepare = (query: string, ...values: unknown[]) => params.db.$client.prepare(query).bind(...values);
  const statements = [
    prepare(`UPDATE skill_sessions SET status='cancelled', current_step='cancelled', pending_question=NULL,
      cancelled_at_ms=?, updated_at_ms=?, revision=?
      WHERE id=? AND user_id=? AND conversation_id=? AND revision=? AND status IN ('active','waiting_user')`,
    nowMs, nowMs, params.expectedRevision + 1, params.sessionId, params.userId,
    params.conversationId, params.expectedRevision),
  ];
  if (params.definition) {
    statements.push(prepare(`INSERT INTO skill_runs (
        id,skill_id,skill_version,skill_kind,session_id,user_id,conversation_id,trigger,
        selection_reason,candidate_count,selection_source,status,metadata_json,created_at_ms,completed_at_ms
      )
      SELECT ?,?,?, 'workflow', ?,?,?,?,?,1,?,'cancelled',NULL,?,?
      WHERE changes()=1`,
    crypto.randomUUID(), params.definition.manifest.id, params.definition.manifest.version,
    params.sessionId, params.userId, params.conversationId, "session",
    "用户主动取消当前 Workflow Session。", "session", nowMs, nowMs));
  }
  statements.push(prepare(`UPDATE skill_artifacts SET
      content_json=json_set(content_json, '$.status', 'cancelled', '$.updatedAtMs', ?)
    WHERE kind='goal_plan' AND skill_run_id IN (
      SELECT id FROM skill_runs WHERE session_id=? AND user_id=?
    ) AND EXISTS (
      SELECT 1 FROM skill_sessions
      WHERE id=? AND user_id=? AND revision=? AND status='cancelled'
    )`, nowMs, params.sessionId, params.userId, params.sessionId, params.userId, params.expectedRevision + 1));
  const results = await params.db.$client.batch(statements);
  if (results[0]?.meta.changes !== 1) return null;
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.id, params.sessionId),
    eq(skillSessions.userId, params.userId),
    eq(skillSessions.revision, params.expectedRevision + 1),
    eq(skillSessions.status, "cancelled"),
  )).get();
}

export async function failWorkflowSession(params: {
  db: ApiDb;
  userId: string;
  sessionId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  return params.db.update(skillSessions).set({
    status: "failed",
    currentStep: "failed",
    pendingQuestion: null,
    updatedAtMs: nowMs,
    revision: sql`${skillSessions.revision} + 1`,
  }).where(and(
    eq(skillSessions.id, params.sessionId),
    eq(skillSessions.userId, params.userId),
    inArray(skillSessions.status, [...openStatuses]),
  )).returning().get();
}

export async function recordPromptRun(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  skillId: string;
  skillVersion: string;
  trigger: "explicit" | "rule";
  selectionReason: string;
  sourceMessageId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  return params.db.insert(skillRuns).values({
    id: crypto.randomUUID(),
    skillId: params.skillId,
    skillVersion: params.skillVersion,
    skillKind: "prompt",
    sessionId: null,
    userId: params.userId,
    conversationId: params.conversationId,
    trigger: params.trigger,
    selectionReason: params.selectionReason,
    candidateCount: 1,
    selectionSource: params.trigger,
    status: "completed",
    metadataJson: JSON.stringify({ sourceMessageId: params.sourceMessageId }),
    createdAtMs: nowMs,
    completedAtMs: nowMs,
  }).returning().get();
}

export async function listWorkflowSessions(params: {
  db: ApiDb;
  userId: string;
  activeOnly: boolean;
  limit: number;
  conversationId?: string;
}) {
  await expireSessions(params.db, { userId: params.userId, nowMs: Date.now() });
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.userId, params.userId),
    params.conversationId ? eq(skillSessions.conversationId, params.conversationId) : undefined,
    params.activeOnly ? inArray(skillSessions.status, [...openStatuses]) : undefined,
  )).orderBy(desc(skillSessions.updatedAtMs)).limit(Math.min(params.limit, 50)).all();
}

export async function commitWorkflowTurn(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  sessionId: string;
  expectedRevision: number;
  sourceMessageId: string;
  definition: WorkflowSkillDefinition;
  trigger: "explicit" | "rule" | "session";
  reason: string;
  output: import("./workflow-types").WorkflowTurnOutput;
  createSession?: boolean;
}) {
  const nowMs = Date.now();
  const { state, completionStatus, pendingQuestion, systemInstruction, responseText } = params.output;
  const createSession = params.createSession ?? false;
  const revision = params.expectedRevision + 1;
  const runStatus = completionStatus === "active" ? "completed" : completionStatus;
  const runId = crypto.randomUUID();
  const prepare = (query: string, ...values: unknown[]) => params.db.$client.prepare(query).bind(...values);
  const statements = [
    createSession
      ? prepare(`INSERT INTO skill_sessions (
          id,user_id,skill_id,skill_version,conversation_id,chat_scope,binding_source,scope_type,scope_id,
          status,current_step,state_json,pending_question,last_source_message_id,last_system_instruction,
          revision,expires_at_ms,created_at_ms,updated_at_ms,completed_at_ms,cancelled_at_ms
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        params.sessionId, params.userId, params.definition.manifest.id, params.definition.manifest.version,
        params.conversationId, "single_chat", "system", "conversation", params.conversationId,
        completionStatus, state.currentStep, JSON.stringify(state), pendingQuestion,
        params.sourceMessageId, systemInstruction, revision,
        state.plan ? null : nowMs + params.definition.sessionTtlMs, nowMs, nowMs,
        completionStatus === "completed" ? nowMs : null, null)
      : prepare(`UPDATE skill_sessions SET status=?, current_step=?, state_json=?, pending_question=?,
          last_source_message_id=?, last_system_instruction=?, revision=?, expires_at_ms=?, updated_at_ms=?, completed_at_ms=?
        WHERE id=? AND user_id=? AND conversation_id=? AND revision=? AND status IN ('active','waiting_user')`,
        completionStatus, state.currentStep, JSON.stringify(state), pendingQuestion, params.sourceMessageId,
        systemInstruction, revision, state.plan ? null : nowMs + params.definition.sessionTtlMs, nowMs,
        completionStatus === "completed" ? nowMs : null, params.sessionId, params.userId,
        params.conversationId, params.expectedRevision),
    prepare(`INSERT INTO skill_runs (
        id,skill_id,skill_version,skill_kind,session_id,user_id,conversation_id,trigger,
        selection_reason,candidate_count,selection_source,status,metadata_json,created_at_ms,completed_at_ms
      )
      SELECT ?,?,?, 'workflow', ?,?,?,?,?,1,?,?,?,?,?
      WHERE changes()=1`,
      runId, params.definition.manifest.id, params.definition.manifest.version, params.sessionId,
      params.userId, params.conversationId, params.trigger, params.reason, params.trigger, runStatus,
      JSON.stringify({ sourceMessageId: params.sourceMessageId, responseText }), nowMs,
      runStatus === "completed" ? nowMs : null),
  ];
  if (state.plan) {
    statements.push(prepare(`INSERT INTO skill_artifacts (id,skill_run_id,kind,name,content_json,created_at_ms)
      SELECT ?,?,'goal_plan',?,?,?
      WHERE EXISTS (SELECT 1 FROM skill_runs WHERE id=? AND user_id=? AND session_id=?)
      ON CONFLICT(id) DO UPDATE SET skill_run_id=excluded.skill_run_id, content_json=excluded.content_json, name=excluded.name`,
    `${params.sessionId}:goal-plan:v${state.plan.version}`, runId, state.plan.title,
    JSON.stringify({ sessionId: params.sessionId, conversationId: params.conversationId,
      ...(state.plan.brief ?? { goal: state.goal, horizon: state.horizon, constraints: state.constraints, successCriteria: state.successCriteria }),
      plan: state.plan, reviews: state.reviews, status: completionStatus, updatedAtMs: nowMs }),
    nowMs, runId, params.userId, params.sessionId));
  }
  const results = await params.db.$client.batch(statements);
  if (results[0]?.meta.changes !== 1) throw new Error("WORKFLOW_SESSION_CONFLICT");
}

export async function listSkillRuns(db: ApiDb, userId: string, limit = 50, conversationId?: string) {
  return db.select().from(skillRuns).where(and(
    eq(skillRuns.userId, userId),
    conversationId ? eq(skillRuns.conversationId, conversationId) : undefined,
  )).orderBy(desc(skillRuns.createdAtMs)).limit(Math.min(limit, 100)).all();
}
