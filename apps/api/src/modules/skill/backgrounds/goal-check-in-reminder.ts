import { SkillManifestSchema, type SkillManifest } from "@repo/contracts";
import { z } from "zod";
import type { BackgroundSkillDefinition } from "../background-types";
import { commitGoalCheckInMessage } from "../background-repository";

const PayloadSchema = z.object({
  agentId: z.string().min(1).max(160),
  agentName: z.string().min(1).max(120),
  conversationId: z.string().min(1).max(160),
  note: z.string().trim().max(500),
});

export type GoalCheckInPayload = z.infer<typeof PayloadSchema>;

export const goalCheckInReminder: BackgroundSkillDefinition<GoalCheckInPayload> = {
  manifest: SkillManifestSchema.parse({
    id: "goal-check-in-reminder",
    version: "1.0.0",
    name: "目标复盘提醒",
    description: "在约定时间提醒用户回顾目标进展。",
    kind: "background",
    riskLevel: "L2",
    scopes: ["background"],
    triggerExamples: ["提醒我下周复盘英语学习目标"],
    priority: 70,
    enabledByDefault: true,
    permissions: [{
      code: "proactive_message:write",
      riskLevel: "L2",
      approvalMode: "persistent",
    }],
  }) as SkillManifest & { kind: "background" },
  payloadSchema: PayloadSchema,
  permission: {
    code: "proactive_message:write",
    riskLevel: "L2",
    approvalMode: "persistent",
  },
  maxAttempts: 3,
  buildMessage: (payload) =>
    [
      "我们约定的目标复盘时间到了。",
      payload.note || "现在进展到哪里了？",
      "愿意的话，和我说说这段时间做到了什么、卡在哪里。",
    ].join("\n"),
  execute: async (context, payload) => {
    await commitGoalCheckInMessage({
      db: context.db,
      userId: context.userId,
      agentId: context.agentId,
      conversationId: context.conversationId,
      jobId: context.jobId,
      message: goalCheckInReminder.buildMessage(payload),
      nowMs: Date.now(),
    });
  },
};
