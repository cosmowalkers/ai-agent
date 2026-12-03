import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import {
  agentConversationMessages,
  agentConversations,
  skillBackgroundJobs,
} from "@/db/schema";

const dueStatuses = ["scheduled", "retrying"] as const;

export async function commitGoalCheckInMessage(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  jobId: string;
  message: string;
  nowMs: number;
}) {
  const existing = await params.db.select({ id: agentConversationMessages.id })
    .from(agentConversationMessages)
    .where(and(
      eq(agentConversationMessages.id, params.jobId),
      eq(agentConversationMessages.userId, params.userId),
      eq(agentConversationMessages.conversationId, params.conversationId),
    )).get();
  if (existing) return existing.id;
  await params.db.$client.batch([
    params.db.$client.prepare(`
      INSERT INTO agent_conversation_messages
        (id, user_id, agent_id, conversation_id, role, content, status, metadata_json, created_at_ms)
      VALUES (?, ?, ?, ?, 'assistant', ?, 'completed', ?, ?)
      ON CONFLICT DO NOTHING
    `).bind(
      params.jobId,
      params.userId,
      params.agentId,
      params.conversationId,
      params.message,
      JSON.stringify({ source: "skill_background", jobId: params.jobId }),
      params.nowMs,
    ),
    params.db.$client.prepare(`
      UPDATE agent_conversations
      SET message_count = (
        SELECT COUNT(*) FROM agent_conversation_messages WHERE conversation_id = ?
      ), last_message_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND user_id = ?
    `).bind(
      params.conversationId,
      params.nowMs,
      params.nowMs,
      params.conversationId,
      params.userId,
    ),
    params.db.$client.prepare(`
      UPDATE user_agent_companions
      SET last_assistant_message = ?, last_active_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND user_id = ?
    `).bind(
      params.message,
      params.nowMs,
      params.nowMs,
      params.agentId,
      params.userId,
    ),
  ]);
  return params.jobId;
}

export async function createBackgroundJob(params: {
  db: ApiDb;
  id: string;
  skillId: string;
  skillVersion: string;
  userId: string;
  agentId: string;
  conversationId: string;
  payload: unknown;
  permissionGrantId: string;
  scheduledAtMs: number;
  maxAttempts: number;
}) {
  const nowMs = Date.now();
  return params.db.insert(skillBackgroundJobs).values({
    id: params.id,
    skillId: params.skillId,
    skillVersion: params.skillVersion,
    userId: params.userId,
    agentId: params.agentId,
    conversationId: params.conversationId,
    payloadJson: JSON.stringify(params.payload),
    permissionGrantId: params.permissionGrantId,
    status: "scheduled",
    scheduledAtMs: params.scheduledAtMs,
    nextAttemptAtMs: params.scheduledAtMs,
    attempts: 0,
    maxAttempts: params.maxAttempts,
    revision: 0,
    leaseUntilMs: null,
    lastErrorCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    completedAtMs: null,
    cancelledAtMs: null,
  }).returning().get();
}

export async function listBackgroundJobs(params: {
  db: ApiDb;
  userId: string;
  limit: number;
}) {
  return params.db.select().from(skillBackgroundJobs).where(
    eq(skillBackgroundJobs.userId, params.userId),
  ).orderBy(desc(skillBackgroundJobs.createdAtMs)).limit(Math.min(params.limit, 100)).all();
}

export async function cancelBackgroundJob(params: {
  db: ApiDb;
  userId: string;
  jobId: string;
}) {
  return params.db.update(skillBackgroundJobs).set({
    status: "cancelled",
    cancelledAtMs: Date.now(),
    updatedAtMs: Date.now(),
    revision: sql`${skillBackgroundJobs.revision} + 1`,
  }).where(and(
    eq(skillBackgroundJobs.id, params.jobId),
    eq(skillBackgroundJobs.userId, params.userId),
    inArray(skillBackgroundJobs.status, ["scheduled", "retrying"]),
  )).returning().get();
}

export async function claimDueBackgroundJobs(params: {
  db: ApiDb;
  nowMs: number;
  limit: number;
}) {
  await params.db.update(skillBackgroundJobs).set({
    status: "retrying",
    leaseUntilMs: null,
    updatedAtMs: params.nowMs,
  }).where(and(
    eq(skillBackgroundJobs.status, "running"),
    lte(skillBackgroundJobs.leaseUntilMs, params.nowMs),
  )).run();
  const candidates = await params.db.select().from(skillBackgroundJobs).where(and(
    inArray(skillBackgroundJobs.status, [...dueStatuses]),
    lte(skillBackgroundJobs.nextAttemptAtMs, params.nowMs),
  )).orderBy(skillBackgroundJobs.nextAttemptAtMs).limit(params.limit).all();
  const claimed = [];
  for (const candidate of candidates) {
    const row = await params.db.update(skillBackgroundJobs).set({
      status: "running",
      leaseUntilMs: params.nowMs + 120_000,
      attempts: candidate.attempts + 1,
      revision: candidate.revision + 1,
      updatedAtMs: params.nowMs,
    }).where(and(
      eq(skillBackgroundJobs.id, candidate.id),
      eq(skillBackgroundJobs.revision, candidate.revision),
      inArray(skillBackgroundJobs.status, [...dueStatuses]),
    )).returning().get();
    if (row) claimed.push(row);
  }
  return claimed;
}

export async function markBackgroundJobCompleted(params: {
  db: ApiDb;
  id: string;
  revision: number;
}) {
  return params.db.update(skillBackgroundJobs).set({
    status: "completed",
    leaseUntilMs: null,
    completedAtMs: Date.now(),
    updatedAtMs: Date.now(),
    revision: params.revision + 1,
  }).where(and(
    eq(skillBackgroundJobs.id, params.id),
    eq(skillBackgroundJobs.revision, params.revision),
    eq(skillBackgroundJobs.status, "running"),
  )).returning().get();
}

export async function markBackgroundJobFailure(params: {
  db: ApiDb;
  id: string;
  revision: number;
  attempts: number;
  maxAttempts: number;
  errorCode: string;
  permanent: boolean;
}) {
  const failed = params.permanent || params.attempts >= params.maxAttempts;
  const nextAttemptAtMs = Date.now() + Math.min(60 * 60_000, 5 * 60_000 * (2 ** Math.max(0, params.attempts - 1)));
  return params.db.update(skillBackgroundJobs).set({
    status: failed ? "failed" : "retrying",
    leaseUntilMs: null,
    lastErrorCode: params.errorCode,
    nextAttemptAtMs,
    updatedAtMs: Date.now(),
    revision: params.revision + 1,
  }).where(and(
    eq(skillBackgroundJobs.id, params.id),
    eq(skillBackgroundJobs.revision, params.revision),
    eq(skillBackgroundJobs.status, "running"),
  )).returning().get();
}
