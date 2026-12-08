import { z } from "zod";

/**
 * Executable front-end kinds are backed by reviewed code registries.
 * Background remains modeled separately from the enabled chat runtimes.
 */
export const SkillKindSchema = z.enum([
  "prompt",
  "workflow",
  "tool",
  "background",
]);
export type SkillKind = z.infer<typeof SkillKindSchema>;

export const SkillRiskLevelSchema = z.enum(["L0", "L1", "L2", "L3", "L4"]);
export type SkillRiskLevel = z.infer<typeof SkillRiskLevelSchema>;

export const SkillPermissionCodeSchema = z.enum([
  "memory:read",
  "proactive_message:write",
]);
export type SkillPermissionCode = z.infer<typeof SkillPermissionCodeSchema>;

export const SkillPermissionRequirementSchema = z.object({
  code: SkillPermissionCodeSchema,
  riskLevel: SkillRiskLevelSchema,
  approvalMode: z.enum(["none", "persistent", "per_operation"]),
});
export type SkillPermissionRequirement = z.infer<
  typeof SkillPermissionRequirementSchema
>;

export const SkillScopeSchema = z.enum([
  "single_chat",
  "group_chat",
  "background",
]);
export type SkillScope = z.infer<typeof SkillScopeSchema>;

const skillIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Skill ID 必须使用短横线命名");

const semanticVersionSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u, "Skill Version 必须遵循语义化版本格式");

export const SkillManifestSchema = z.object({
  id: skillIdSchema,
  version: semanticVersionSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  kind: SkillKindSchema,
  scopes: z.array(SkillScopeSchema).min(1).max(2),
  triggerExamples: z.array(z.string().trim().min(1).max(160)).max(12),
  priority: z.number().int().min(-1000).max(1000),
  enabledByDefault: z.boolean(),
  riskLevel: SkillRiskLevelSchema.default("L0"),
  permissions: z.array(SkillPermissionRequirementSchema).max(8).optional(),
  session: z.object({
    supported: z.boolean(),
    ttlSeconds: z.number().int().positive().max(31_536_000).optional(),
  }).optional(),
});
export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export const SkillSelectionTriggerSchema = z.enum([
  "explicit",
  "rule",
  "session",
]);
export type SkillSelectionTrigger = z.infer<
  typeof SkillSelectionTriggerSchema
>;

export const SkillSelectionSchema = z.object({
  id: skillIdSchema,
  version: semanticVersionSchema,
  kind: SkillKindSchema.default("prompt"),
  scope: SkillScopeSchema,
  score: z.number().int().nonnegative(),
  trigger: SkillSelectionTriggerSchema,
  reason: z.string().trim().min(1).max(240),
});
export type SkillSelection = z.infer<typeof SkillSelectionSchema>;

export const SkillSessionStatusSchema = z.enum([
  "active",
  "waiting_user",
  "completed",
  "cancelled",
  "expired",
  "failed",
]);
export type SkillSessionStatus = z.infer<typeof SkillSessionStatusSchema>;

export const GoalMilestoneStatusSchema = z.enum(["pending", "in_progress", "done", "blocked"]);
export const GoalPlanDraftSchema = z.object({
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(600),
  milestones: z.array(z.object({
    title: z.string().trim().min(1).max(120),
    timeframe: z.string().trim().min(1).max(120),
    actions: z.array(z.string().trim().min(1).max(200)).min(1).max(4),
    successCriteria: z.string().trim().min(1).max(240),
  })).min(1).max(6),
  nextAction: z.string().trim().min(1).max(300),
  checkIn: z.string().trim().min(1).max(240),
  risks: z.array(z.string().trim().min(1).max(240)).max(4),
});
export type GoalPlanDraft = z.infer<typeof GoalPlanDraftSchema>;

export const GoalPlanSchema = GoalPlanDraftSchema.extend({
  version: z.number().int().positive(),
  confirmedAtMs: z.number().int().nonnegative().nullable(),
  brief: z.object({
    goal: z.string().min(1).max(1200),
    horizon: z.string().min(1).max(1200),
    constraints: z.string().min(1).max(1200),
    successCriteria: z.string().min(1).max(1200),
  }).optional(),
  milestones: z.array(GoalPlanDraftSchema.shape.milestones.element.extend({
    id: z.string().min(1).max(80),
    status: GoalMilestoneStatusSchema,
  })).min(1).max(6),
});
export type GoalPlan = z.infer<typeof GoalPlanSchema>;

export function getGoalPlanNextAction(plan: GoalPlan): string | null {
  const next = plan.milestones.find((milestone) => milestone.status !== "done");
  if (!next) return null;
  if (next.status === "blocked") return `先记录“${next.title}”遇到的阻碍，再复盘调整。`;
  return plan.milestones.every((milestone) => milestone.status === "pending") ? plan.nextAction : next.actions[0]!;
}

export const GoalPlanningSummarySchema = z.object({
  goal: z.string().max(1200).nullable(),
  horizon: z.string().max(1200).nullable(),
  constraints: z.string().max(1200).nullable(),
  successCriteria: z.string().max(1200).nullable(),
  draft: GoalPlanSchema.nullable(),
  plan: GoalPlanSchema.nullable(),
  reviews: z.array(z.object({
    note: z.string().min(1).max(1200),
    createdAtMs: z.number().int().nonnegative(),
  })).max(20),
  error: z.string().max(240).nullable(),
});
export type GoalPlanningSummary = z.infer<typeof GoalPlanningSummarySchema>;

export const SkillSessionSummarySchema = z.object({
  id: z.string().min(1).max(160),
  conversationId: z.string().min(1).max(160),
  skillId: skillIdSchema,
  skillVersion: semanticVersionSchema,
  status: SkillSessionStatusSchema,
  chatScope: SkillScopeSchema,
  scopeType: z.string().min(1),
  currentStep: z.string().min(1),
  pendingQuestion: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  createdAtMs: z.number().int().nonnegative(),
  updatedAtMs: z.number().int().nonnegative(),
  expiresAtMs: z.number().int().nonnegative().nullable(),
  completedAtMs: z.number().int().nonnegative().nullable(),
  cancelledAtMs: z.number().int().nonnegative().nullable(),
  skillName: z.string().min(1),
  planning: GoalPlanningSummarySchema.nullable().optional(),
});

export const SkillRunSummarySchema = z.object({
  id: z.string().min(1).max(160),
  skillId: skillIdSchema,
  skillVersion: semanticVersionSchema,
  skillKind: SkillKindSchema,
  status: z.string().min(1),
  trigger: z.string().min(1),
  selectionReason: z.string().min(1),
  sessionId: z.string().min(1).max(160).nullable(),
  createdAtMs: z.number().int().nonnegative(),
  completedAtMs: z.number().int().nonnegative().nullable(),
});

export const SkillSessionsResponseSchema = z.object({
  sessions: z.array(SkillSessionSummarySchema),
  runs: z.array(SkillRunSummarySchema),
});

export type SkillSessionSummary = z.infer<typeof SkillSessionSummarySchema>;
export type SkillRunSummary = z.infer<typeof SkillRunSummarySchema>;
export type SkillSessionsResponse = z.infer<typeof SkillSessionsResponseSchema>;

export const SkillPermissionGrantSchema = z.object({
  id: z.string().min(1).max(160),
  skillId: skillIdSchema,
  skillVersion: semanticVersionSchema,
  permission: SkillPermissionCodeSchema,
  scopeType: z.enum(["user", "agent"]),
  scopeId: z.string().min(1).max(160),
  status: z.enum(["active", "revoked"]),
  grantedAtMs: z.number().int().nonnegative(),
  revokedAtMs: z.number().int().nonnegative().nullable(),
  updatedAtMs: z.number().int().nonnegative(),
});
export type SkillPermissionGrant = z.infer<typeof SkillPermissionGrantSchema>;

export const SkillCatalogItemSchema = z.object({
  id: skillIdSchema,
  version: semanticVersionSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  kind: SkillKindSchema,
  scopes: z.array(SkillScopeSchema),
  triggerExamples: z.array(z.string()),
  enabled: z.boolean(),
  available: z.boolean(),
  permissionCodes: z.array(SkillPermissionCodeSchema),
});
export type SkillCatalogItem = z.infer<typeof SkillCatalogItemSchema>;

export const SkillCatalogResponseSchema = z.object({
  skills: z.array(SkillCatalogItemSchema),
});
export type SkillCatalogResponse = z.infer<typeof SkillCatalogResponseSchema>;

export const SkillPermissionUpdateSchema = z.object({
  skillId: skillIdSchema,
  permission: SkillPermissionCodeSchema,
  scopeType: z.enum(["user", "agent"]).default("user"),
  scopeId: z.string().min(1).max(160).optional(),
  enabled: z.boolean(),
});
export type SkillPermissionUpdate = z.infer<typeof SkillPermissionUpdateSchema>;

export const BackgroundJobStatusSchema = z.enum([
  "scheduled",
  "running",
  "retrying",
  "completed",
  "cancelled",
  "failed",
]);
export type BackgroundJobStatus = z.infer<typeof BackgroundJobStatusSchema>;

export const SkillBackgroundJobSchema = z.object({
  id: z.string().min(1).max(160),
  skillId: skillIdSchema,
  skillVersion: semanticVersionSchema,
  agentId: z.string().min(1).max(160),
  conversationId: z.string().min(1).max(160),
  status: BackgroundJobStatusSchema,
  scheduledAtMs: z.number().int().nonnegative(),
  nextAttemptAtMs: z.number().int().nonnegative(),
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  lastErrorCode: z.string().nullable(),
  createdAtMs: z.number().int().nonnegative(),
  updatedAtMs: z.number().int().nonnegative(),
  cancelledAtMs: z.number().int().nonnegative().nullable(),
});
export type SkillBackgroundJob = z.infer<typeof SkillBackgroundJobSchema>;
