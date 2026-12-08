import { eq } from "drizzle-orm";
import type { SkillPermissionRequirement } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { skillAuditEvents, skillPermissionGrants } from "@/db/schema";

export type PolicyDecision = {
  allowed: boolean;
  grantId: string | null;
  reason: string;
  missing: string[];
};

async function findActiveSkillGrant(params: {
  db: ApiDb;
  userId: string;
  skillId: string;
  permission: string;
  agentId?: string;
  nowMs?: number;
}) {
  const candidates = await params.db.select().from(skillPermissionGrants).where(
    eq(skillPermissionGrants.userId, params.userId),
  ).all();
  const nowMs = params.nowMs ?? Date.now();
  return candidates.find((row) =>
    row.skillId === params.skillId &&
    row.permission === params.permission &&
    row.status === "active" &&
    (row.expiresAtMs === null || row.expiresAtMs > nowMs) &&
    ((row.scopeType === "user" && row.scopeId === params.userId) ||
      (row.scopeType === "agent" && row.scopeId === params.agentId)),
  ) ?? null;
}

/**
 * Context assembly needs the same grant semantics as Tool execution, but it
 * must not create an audit row merely because a prompt is being prepared.
 * The Tool executor still performs its own check and audit before accessing
 * the protected resource.
 */
export async function hasActiveSkillPermission(params: {
  db: ApiDb;
  userId: string;
  skillId: string;
  permission: string;
  agentId?: string;
  nowMs?: number;
}) {
  return Boolean(await findActiveSkillGrant(params));
}

export async function checkSkillPermission(params: {
  db: ApiDb;
  userId: string;
  skillId: string;
  skillVersion: string;
  requirement: SkillPermissionRequirement;
  agentId?: string;
  action: string;
  targetId?: string;
}): Promise<PolicyDecision> {
  if (params.requirement.riskLevel === "L0" || params.requirement.approvalMode === "none") {
    return { allowed: true, grantId: null, reason: "L0 能力无需受保护资源授权。", missing: [] };
  }
  const grant = await findActiveSkillGrant({
    db: params.db,
    userId: params.userId,
    skillId: params.skillId,
    permission: params.requirement.code,
    agentId: params.agentId,
  });
  const allowed = Boolean(grant);
  await params.db.insert(skillAuditEvents).values({
    id: crypto.randomUUID(),
    userId: params.userId,
    skillId: params.skillId,
    skillVersion: params.skillVersion,
    action: params.action,
    decision: allowed ? "allowed" : "denied",
    scopeType: grant?.scopeType ?? null,
    scopeId: grant?.scopeId ?? params.targetId ?? null,
    targetId: params.targetId ?? null,
    metadataJson: JSON.stringify({ permission: params.requirement.code }),
    createdAtMs: Date.now(),
  }).run();
  return {
    allowed,
    grantId: grant?.id ?? null,
    reason: allowed
      ? `已获得 ${params.requirement.code} 授权。`
      : `需要先授权 ${params.requirement.code}。`,
    missing: allowed ? [] : [params.requirement.code],
  };
}

export async function recordSkillAudit(params: {
  db: ApiDb;
  userId: string;
  skillId: string;
  skillVersion: string;
  action: string;
  decision: string;
  scopeType?: string | null;
  scopeId?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  await params.db.insert(skillAuditEvents).values({
    id: crypto.randomUUID(),
    userId: params.userId,
    skillId: params.skillId,
    skillVersion: params.skillVersion,
    action: params.action,
    decision: params.decision,
    scopeType: params.scopeType ?? null,
    scopeId: params.scopeId ?? null,
    targetId: params.targetId ?? null,
    metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    createdAtMs: Date.now(),
  }).run();
}
