import type { SkillManifest, SkillPermissionRequirement } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { z } from "zod";

export type ToolSkillContext = {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  sourceMessageId: string;
  userText: string;
  signal: AbortSignal;
};

export type ToolSkillDefinition<I = unknown, O = unknown> = {
  manifest: SkillManifest & { kind: "tool" };
  toolId: string;
  timeoutMs: number;
  maxCallsPerTurn: number;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  permission: SkillPermissionRequirement;
  match: (text: string) => boolean;
  buildInput: (context: ToolSkillContext) => I;
  execute: (context: ToolSkillContext, input: I) => Promise<O>;
  buildSystemInstruction: (output: O) => string;
  buildUserResponse: (output: O) => string;
};
