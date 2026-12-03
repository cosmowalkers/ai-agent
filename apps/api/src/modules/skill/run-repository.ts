import { and, eq, inArray, or } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillBindings, skillDefinitions, skillRuns } from "@/db/schema";

export async function recordSkillRun(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  skillId: string;
  skillVersion: string;
  skillKind: "prompt" | "workflow" | "tool" | "background";
  trigger: "explicit" | "rule" | "session" | "event" | "schedule";
  selectionReason: string;
  status: "selected" | "running" | "waiting_user" | "completed" | "skipped" | "cancelled" | "expired" | "failed";
  sessionId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const nowMs = Date.now();
  return params.db.insert(skillRuns).values({
    id: crypto.randomUUID(),
    skillId: params.skillId,
    skillVersion: params.skillVersion,
    skillKind: params.skillKind,
    sessionId: params.sessionId ?? null,
    userId: params.userId,
    conversationId: params.conversationId,
    trigger: params.trigger,
    selectionReason: params.selectionReason,
    candidateCount: 1,
    selectionSource: params.trigger,
    status: params.status,
    metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    createdAtMs: nowMs,
    completedAtMs: ["completed", "skipped", "cancelled", "expired", "failed"].includes(params.status)
      ? nowMs
      : null,
  }).returning().get();
}

export async function isSkillEnabledForScope(params: {
  db: ApiDb;
  skillId: string;
  userId: string;
  agentId?: string;
  conversationId?: string;
}) {
  const definition = await params.db.select().from(skillDefinitions).where(
    eq(skillDefinitions.id, params.skillId),
  ).get();
  if (definition && !["published"].includes(definition.status)) return false;
  const rows = await params.db.select().from(skillBindings).where(and(
    eq(skillBindings.skillId, params.skillId),
    or(
      eq(skillBindings.scopeType, "system"),
      eq(skillBindings.scopeType, "user"),
      eq(skillBindings.scopeType, "agent"),
      eq(skillBindings.scopeType, "conversation"),
    ),
    inArray(skillBindings.scopeType, ["system", "user", "agent", "conversation"]),
  )).all();
  if (rows.length === 0) return true;
  const matching = rows
    .filter((row) =>
      (row.scopeType === "system" && row.scopeId === null) ||
      (row.scopeType === "user" && row.scopeId === params.userId) ||
      (row.scopeType === "agent" && row.scopeId === params.agentId) ||
      (row.scopeType === "conversation" && row.scopeId === params.conversationId),
    )
    .sort((left, right) => {
      const weight = (scope: string) =>
        scope === "conversation" ? 4 :
          scope === "agent" ? 3 :
            scope === "user" ? 2 : 1;
      return weight(right.scopeType) - weight(left.scopeType);
    });
  return matching[0]?.enabled ?? true;
}
