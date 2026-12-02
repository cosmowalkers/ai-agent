import { z } from "zod";
import type { ConversationIntent } from "@/modules/agent/conversation-intent";
import type { ConversationSafety } from "@/modules/agent/conversation-safety";

export const SkillKindSchema = z.enum([
  "prompt",
  "workflow",
  "tool",
  "background",
]);
export type SkillKind = z.infer<typeof SkillKindSchema>;

export const SkillOwnerSchema = z.enum(["system", "user", "organization"]);
export type SkillOwner = z.infer<typeof SkillOwnerSchema>;

export const SkillDefinitionStatusSchema = z.enum([
  "draft",
  "published",
  "deprecated",
  "disabled",
]);
export type SkillDefinitionStatus = z.infer<
  typeof SkillDefinitionStatusSchema
>;

export const SkillScopeSchema = z.enum([
  "single_chat",
  "group_chat",
  "background",
]);
export type SkillScope = z.infer<typeof SkillScopeSchema>;

export const SkillPermissionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  reason: z.string().trim().max(240).optional(),
});
export type SkillPermission = z.infer<typeof SkillPermissionSchema>;

export const SkillManifestSchema = z.object({
  id: z.string().trim().min(1).max(120),
  version: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  kind: SkillKindSchema,
  scopes: z.array(SkillScopeSchema).min(1).max(3),
  triggerExamples: z.array(z.string().trim().min(1).max(160)).max(12),
  priority: z.number().int().min(-1000).max(1000),
  enabledByDefault: z.boolean(),
  inputSchema: z.unknown().optional(),
  outputSchema: z.unknown().optional(),
  permissions: z.array(SkillPermissionSchema).max(20).optional(),
  conflictsWith: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  canComposeWith: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  session: z.object({
    supported: z.boolean(),
    ttlSeconds: z.number().int().positive().max(31_536_000).optional(),
  }).optional(),
  resources: z.object({
    instructions: z.string().trim().min(1).max(160).optional(),
    references: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    scripts: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    tools: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  }).optional(),
});
export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export type SkillDefinition = {
  id: string;
  name: string;
  description: string;
  kind: SkillKind;
  owner: SkillOwner;
  status: SkillDefinitionStatus;
  currentVersion: string;
};

export type SkillVersion = {
  skillId: string;
  version: string;
  manifest: SkillManifest;
  contentDigest: string;
  runtimeEntry: string;
  releasedAtMs: number;
};

export type SkillBindingScopeType =
  | "system"
  | "user"
  | "agent"
  | "group"
  | "conversation";

export type SkillBinding = {
  skillId: string;
  skillVersion: string;
  scopeType: SkillBindingScopeType;
  scopeId: string | null;
  enabled: boolean;
  priorityOverride: number | null;
  config: Record<string, unknown>;
};

export type SkillSessionStatus =
  | "active"
  | "waiting_user"
  | "completed"
  | "cancelled"
  | "failed";

export type SkillRunTrigger =
  | "explicit"
  | "rule"
  | "semantic"
  | "event"
  | "schedule";

export type SkillRunStatus =
  | "selected"
  | "running"
  | "completed"
  | "skipped"
  | "failed";

export type SkillSelectionMetadata = {
  id: string;
  version: string;
  trigger: SkillRunTrigger;
  reason: string;
  sessionId: string | null;
};

export type SkillCandidate = {
  definition: SkillDefinition;
  version: SkillVersion;
  binding: SkillBinding;
  priority: number;
};

export type SkillSelection = {
  candidate: SkillCandidate;
  trigger: SkillRunTrigger;
  reason: string;
};

export type SkillRuntimeContext = {
  userId: string;
  agentId: string;
  conversationId: string;
  userText: string;
  explicitSkillId?: string | null;
  intent: ConversationIntent | null;
  safety: ConversationSafety;
};

export type PreparedSkillTurn = {
  selection: SkillSelection;
  instruction: string;
  sessionId: string | null;
  runId: string;
  startedAtMs: number;
};

