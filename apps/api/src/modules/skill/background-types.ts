import type { SkillManifest, SkillPermissionRequirement } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { z } from "zod";

export type BackgroundExecutionContext = {
  db: ApiDb;
  userId: string;
  jobId: string;
  agentId: string;
  conversationId: string;
  signal: AbortSignal;
};

export type BackgroundSkillDefinition<P = unknown> = {
  manifest: SkillManifest & { kind: "background" };
  payloadSchema: z.ZodType<P>;
  permission: SkillPermissionRequirement;
  maxAttempts: number;
  buildMessage: (payload: P) => string;
  execute: (context: BackgroundExecutionContext, payload: P) => Promise<void>;
};
