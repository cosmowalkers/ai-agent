import { z } from "zod";

/**
 * Skill kinds are part of the long-term contract. The first runtime only
 * accepts `prompt`, but the other values keep the future catalog extensible
 * without granting those runtimes any execution capability today.
 */
export const SkillKindSchema = z.enum([
  "prompt",
  "workflow",
  "tool",
  "background",
]);
export type SkillKind = z.infer<typeof SkillKindSchema>;

export const SkillScopeSchema = z.enum(["single_chat", "group_chat"]);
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
});
export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export const SkillSelectionTriggerSchema = z.enum(["explicit", "rule"]);
export type SkillSelectionTrigger = z.infer<
  typeof SkillSelectionTriggerSchema
>;

export const SkillSelectionSchema = z.object({
  id: skillIdSchema,
  version: semanticVersionSchema,
  scope: SkillScopeSchema,
  score: z.number().int().nonnegative(),
  trigger: SkillSelectionTriggerSchema,
  reason: z.string().trim().min(1).max(240),
});
export type SkillSelection = z.infer<typeof SkillSelectionSchema>;
