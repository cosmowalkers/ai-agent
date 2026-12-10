import { and, eq, sql } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { agentMemories, userAgentCompanions } from "@/db/schema";
import {
  groundMemoryAssertion,
  memoryCorrection,
  normalizeMemoryKey,
  normalizeBirthdayStatement,
  normalizeMemorySubject,
} from "./memory-admission";

type Scope = { db: ApiDb; userId: string; agentId: string };
export type MemoryWriteTicket = {
  revision: number;
  sourceMessageId: string;
  sourceCreatedAtMs: number;
  userText: string;
};

export async function beginMemoryWrite(
  params: Scope & {
    sourceMessageId: string;
    userText: string;
    expectedRevision?: number;
  },
): Promise<MemoryWriteTicket | null> {
  const row = await params.db.$client
    .prepare(
      `
    SELECT a.memory_revision AS revision, m.created_at_ms AS createdAtMs, m.content
    FROM user_agent_companions a JOIN agent_conversation_messages m
      ON m.user_id = a.user_id AND m.agent_id = a.id
    WHERE a.user_id = ? AND a.id = ? AND a.status = 'active' AND a.memory_enabled = 1
      AND m.id = ? AND m.role = 'user' AND m.status = 'completed'
      AND (? IS NULL OR a.memory_revision = ?)
  `,
    )
    .bind(
      params.userId,
      params.agentId,
      params.sourceMessageId,
      params.expectedRevision ?? null,
      params.expectedRevision ?? null,
    )
    .first<{ revision: number; createdAtMs: number; content: string }>();
  if (!row || row.content !== params.userText) return null;
  return {
    revision: row.revision,
    sourceMessageId: params.sourceMessageId,
    sourceCreatedAtMs: row.createdAtMs,
    userText: row.content,
  };
}

// Each candidate is a D1 transaction: retiring the old version, inserting the
// replacement and linking provenance either all succeed or all roll back.
export async function commitAgentMemory(
  params: Scope & {
    ticket: MemoryWriteTicket;
    type: string;
    content: string;
    importance: number;
  signal?: AbortSignal;
  },
): Promise<number> {
  const { db, userId, agentId, ticket } = params;
  const grounded = groundMemoryAssertion(ticket.userText, params.content, ticket.sourceCreatedAtMs);
  if (!grounded) return 0;
  const excerpt = normalizeMemorySubject(normalizeBirthdayStatement(grounded, ticket.sourceCreatedAtMs) ?? grounded);
  const key = normalizeMemoryKey(excerpt);
  if (!key) return 0;
  const correction = memoryCorrection(excerpt);
  const oppositeKey = correction?.oppositeKey ?? null;
  const id = crypto.randomUUID();
  const nowMs = Date.now();
  const gate = `EXISTS (
    SELECT 1 FROM user_agent_companions a JOIN agent_conversation_messages m
      ON m.user_id = a.user_id AND m.agent_id = a.id
    WHERE a.user_id = ? AND a.id = ? AND a.status = 'active' AND a.memory_enabled = 1 AND a.memory_revision = ?
      AND m.id = ? AND m.role = 'user' AND m.status = 'completed' AND m.content = ? AND m.created_at_ms = ?
  )`;
  const gateValues = [
    userId,
    agentId,
    ticket.revision,
    ticket.sourceMessageId,
    ticket.userText,
    ticket.sourceCreatedAtMs,
  ];
  const statements: D1PreparedStatement[] = [];
  if (correction) {
    statements.push(
      db.$client
        .prepare(
          `
      UPDATE agent_memories SET status = 'disabled', superseded_by_memory_id = ?, updated_at_ms = ?
      WHERE user_id = ? AND agent_id = ? AND status = 'active'
        AND ((correction_key = ? AND correction_polarity = ?)
          OR (correction_key IS NULL AND normalized_key = ?))
        AND normalized_key <> ?
        AND (coalesce(source_created_at_ms, created_at_ms) < ?
          OR (coalesce(source_created_at_ms, created_at_ms) = ?
            AND (source_message_id IS NULL OR source_message_id < ?)))
        AND ${gate}
        AND NOT EXISTS (SELECT 1 FROM agent_memories WHERE user_id = ? AND agent_id = ?
          AND normalized_key = ? AND status = 'active')
    `,
        )
        .bind(
          id,
          nowMs,
          userId,
          agentId,
          correction.key,
          -correction.polarity,
          oppositeKey,
          key,
          ticket.sourceCreatedAtMs,
          ticket.sourceCreatedAtMs,
          ticket.sourceMessageId,
          ...gateValues,
          userId,
          agentId,
          key,
        ),
    );
  }
  statements.push(
    db.$client
      .prepare(
        `
    INSERT INTO agent_memories
      (id,user_id,agent_id,type,content,normalized_key,correction_key,correction_polarity,
       importance,status,source_message_id,source_excerpt,source_created_at_ms,created_at_ms,updated_at_ms)
    SELECT ?,?,?,?,?,?,?,?,?, 'active',?,?,?,?,? WHERE ${gate}
      AND NOT EXISTS (SELECT 1 FROM agent_memories WHERE user_id = ? AND agent_id = ?
        AND status = 'active' AND (correction_key = ? OR normalized_key = ?))
    ON CONFLICT DO NOTHING
  `,
      )
      .bind(
        id,
        userId,
        agentId,
        params.type,
        excerpt,
        key,
        correction?.key ?? null,
        correction?.polarity ?? null,
        params.importance,
        ticket.sourceMessageId,
        ticket.userText,
        ticket.sourceCreatedAtMs,
        nowMs,
        nowMs,
        ...gateValues,
        userId,
        agentId,
        correction?.key ?? null,
        oppositeKey,
      ),
  );
  if (correction) {
    statements.push(
      db.$client
        .prepare(
          `
      UPDATE agent_memories SET supersedes_memory_id = (
        SELECT id FROM agent_memories WHERE user_id = ? AND agent_id = ?
          AND superseded_by_memory_id = ? LIMIT 1
      ) WHERE id = ? AND user_id = ? AND agent_id = ?
    `,
        )
        .bind(userId, agentId, id, id, userId, agentId),
    );
  }
  params.signal?.throwIfAborted();
  const results = await db.$client.batch(statements);
  const insertIndex = correction ? 1 : 0;
  return results[insertIndex]?.meta.changes ?? 0;
}

function owner(params: Scope) {
  return and(
    eq(userAgentCompanions.userId, params.userId),
    eq(userAgentCompanions.id, params.agentId),
  );
}
function memoryOwner(params: Scope) {
  return and(
    eq(agentMemories.userId, params.userId),
    eq(agentMemories.agentId, params.agentId),
  );
}
function advanceRevision(params: Scope) {
  return params.db
    .update(userAgentCompanions)
    .set({
      memoryRevision: sql`${userAgentCompanions.memoryRevision} + 1`,
      updatedAtMs: Date.now(),
    })
    .where(owner(params));
}

export async function setAgentMemoryEnabled(
  params: Scope & { enabled: boolean },
) {
  await params.db
    .update(userAgentCompanions)
    .set({
      memoryEnabled: params.enabled,
      memoryRevision: sql`${userAgentCompanions.memoryRevision} + 1`,
      updatedAtMs: Date.now(),
    })
    .where(owner(params))
    .run();
}

export async function clearAgentMemories(params: Scope) {
  await params.db.batch([
    advanceRevision(params),
    params.db.delete(agentMemories).where(memoryOwner(params)),
  ]);
}

export async function deleteAgentMemory(params: Scope & { memoryId: string }) {
  const [, rows] = await params.db.batch([
    advanceRevision(params),
    params.db
      .delete(agentMemories)
      .where(and(memoryOwner(params), eq(agentMemories.id, params.memoryId)))
      .returning({ id: agentMemories.id }),
  ]);
  return rows.length > 0;
}

export async function updateAgentMemory(
  params: Scope & {
    memoryId: string;
    changes: {
      type?: string;
      content?: string;
      importance?: number;
      status?: "active" | "disabled";
    };
  },
) {
  const content = params.changes.content === undefined
    ? undefined : normalizeMemorySubject(params.changes.content);
  const correction =
    content === undefined ? undefined : memoryCorrection(content);
  const [, rows] = await params.db.batch([
    advanceRevision(params),
    params.db
      .update(agentMemories)
      .set({
        ...params.changes,
        ...(content === undefined
          ? {}
          : {
              content,
              normalizedKey: normalizeMemoryKey(content),
              correctionKey: correction?.key ?? null,
              correctionPolarity: correction?.polarity ?? null,
            }),
        updatedAtMs: Date.now(),
      })
      .where(and(memoryOwner(params), eq(agentMemories.id, params.memoryId)))
      .returning({ id: agentMemories.id }),
  ]);
  return rows.length > 0;
}
