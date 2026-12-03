import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillRuns, skillSessions } from "@/db/schema";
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

export function parseWorkflowState(
  definition: WorkflowSkillDefinition,
  stateJson: string,
) {
  return definition.parseState(JSON.parse(stateJson)) as LongTermGoalPlanningState;
}

export async function createWorkflowSession(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  definition: WorkflowSkillDefinition;
  state: LongTermGoalPlanningState;
  bindingSource?: string;
  scopeType?: string;
  scopeId?: string | null;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const row = await params.db.insert(skillSessions).values({
    id: crypto.randomUUID(),
    userId: params.userId,
    skillId: params.definition.manifest.id,
    skillVersion: params.definition.manifest.version,
    conversationId: params.conversationId,
    chatScope: "single_chat",
    bindingSource: params.bindingSource ?? "system",
    scopeType: params.scopeType ?? "conversation",
    scopeId: params.scopeId ?? params.conversationId,
    status: "active",
    currentStep: params.state.currentStep,
    stateJson: JSON.stringify(params.state),
    pendingQuestion: null,
    lastSourceMessageId: null,
    lastSystemInstruction: null,
    revision: 0,
    expiresAtMs: nowMs + params.definition.sessionTtlMs,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    completedAtMs: null,
    cancelledAtMs: null,
  }).returning().get();
  if (!row) throw new Error("Workflow Session 创建失败");
  return row;
}

export async function updateWorkflowSessionTurnOwned(params: {
  db: ApiDb;
  userId: string;
  sessionId: string;
  expectedRevision: number;
  sourceMessageId: string;
  state: LongTermGoalPlanningState;
  status: "waiting_user" | "completed";
  pendingQuestion: string | null;
  systemInstruction: string;
  expiresAtMs: number;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  return params.db.update(skillSessions).set({
    status: params.status,
    currentStep: params.state.currentStep,
    stateJson: JSON.stringify(params.state),
    pendingQuestion: params.pendingQuestion,
    lastSourceMessageId: params.sourceMessageId,
    lastSystemInstruction: params.systemInstruction,
    revision: params.expectedRevision + 1,
    expiresAtMs: params.expiresAtMs,
    updatedAtMs: nowMs,
    completedAtMs: params.status === "completed" ? nowMs : null,
  }).where(and(
    eq(skillSessions.id, params.sessionId),
    eq(skillSessions.userId, params.userId),
    eq(skillSessions.revision, params.expectedRevision),
    inArray(skillSessions.status, [...openStatuses]),
  )).returning().get();
}

export async function cancelWorkflowSession(params: {
  db: ApiDb;
  userId: string;
  sessionId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  return params.db.update(skillSessions).set({
    status: "cancelled",
    currentStep: "cancelled",
    pendingQuestion: null,
    cancelledAtMs: nowMs,
    updatedAtMs: nowMs,
    revision: sql`${skillSessions.revision} + 1`,
  }).where(and(
    eq(skillSessions.id, params.sessionId),
    eq(skillSessions.userId, params.userId),
    inArray(skillSessions.status, [...openStatuses]),
  )).returning().get();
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
}) {
  await expireSessions(params.db, { userId: params.userId, nowMs: Date.now() });
  return params.db.select().from(skillSessions).where(and(
    eq(skillSessions.userId, params.userId),
    params.activeOnly ? inArray(skillSessions.status, [...openStatuses]) : undefined,
  )).orderBy(desc(skillSessions.updatedAtMs)).limit(Math.min(params.limit, 50)).all();
}

export async function recordWorkflowRun(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  sessionId: string | null;
  definition: WorkflowSkillDefinition;
  trigger: "explicit" | "rule" | "session";
  selectionReason: string;
  status: "selected" | "running" | "waiting_user" | "completed" | "cancelled" | "expired" | "failed";
  sourceMessageId?: string | null;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  return params.db.insert(skillRuns).values({
    id: crypto.randomUUID(),
    skillId: params.definition.manifest.id,
    skillVersion: params.definition.manifest.version,
    skillKind: "workflow",
    sessionId: params.sessionId,
    userId: params.userId,
    conversationId: params.conversationId,
    trigger: params.trigger,
    selectionReason: params.selectionReason,
    candidateCount: 1,
    selectionSource: params.trigger,
    status: params.status,
    metadataJson: params.sourceMessageId ? JSON.stringify({ sourceMessageId: params.sourceMessageId }) : null,
    createdAtMs: nowMs,
    completedAtMs: ["completed", "cancelled", "expired", "failed"].includes(params.status) ? nowMs : null,
  }).returning().get();
}

export async function listWorkflowRuns(db: ApiDb, userId: string, limit = 50) {
  return db.select().from(skillRuns).where(and(
    eq(skillRuns.userId, userId),
    eq(skillRuns.skillKind, "workflow"),
  )).orderBy(desc(skillRuns.createdAtMs)).limit(Math.min(limit, 100)).all();
}
