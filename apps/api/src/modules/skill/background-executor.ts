import type { ApiDb } from "@/db/client";
import {
  claimDueBackgroundJobs,
  markBackgroundJobCompleted,
  markBackgroundJobFailure,
} from "./background-repository";
import { getBackgroundDefinition } from "./background-registry";
import { checkSkillPermission, recordSkillAudit } from "./policy-gate";
import { isSkillEnabledForScope, recordSkillRun } from "./run-repository";

export async function processBackgroundJobs(params: {
  db: ApiDb;
  nowMs?: number;
  limit?: number;
  signal?: AbortSignal;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const jobs = await claimDueBackgroundJobs({
    db: params.db,
    nowMs,
    limit: Math.min(params.limit ?? 20, 20),
  });
  let completed = 0;
  for (const job of jobs) {
    if (params.signal?.aborted) break;
    const definition = getBackgroundDefinition(job.skillId, job.skillVersion);
    if (!definition) {
      await markBackgroundJobFailure({
        db: params.db,
        id: job.id,
        revision: job.revision,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        errorCode: "BACKGROUND_VERSION_UNAVAILABLE",
        permanent: true,
      });
      continue;
    }
    if (!await isSkillEnabledForScope({
      db: params.db,
      skillId: job.skillId,
      userId: job.userId,
      agentId: job.agentId,
      conversationId: job.conversationId,
    })) {
      await markBackgroundJobFailure({
        db: params.db,
        id: job.id,
        revision: job.revision,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        errorCode: "SKILL_DISABLED",
        permanent: true,
      });
      await recordSkillRun({
        db: params.db,
        userId: job.userId,
        conversationId: job.conversationId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        skillKind: "background",
        trigger: "schedule",
        selectionReason: "Background Skill 当前 Binding 已禁用。",
        status: "failed",
        metadata: { jobId: job.id, errorCode: "SKILL_DISABLED" },
      });
      continue;
    }
    const policy = await checkSkillPermission({
      db: params.db,
      userId: job.userId,
      skillId: job.skillId,
      skillVersion: job.skillVersion,
      requirement: definition.permission,
      agentId: job.agentId,
      action: "background.execute",
      targetId: job.id,
    });
    if (!policy.allowed) {
      await markBackgroundJobFailure({
        db: params.db,
        id: job.id,
        revision: job.revision,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        errorCode: "PERMISSION_DENIED",
        permanent: true,
      });
      await recordSkillRun({
        db: params.db,
        userId: job.userId,
        conversationId: job.conversationId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        skillKind: "background",
        trigger: "schedule",
        selectionReason: policy.reason,
        status: "failed",
        metadata: { jobId: job.id, errorCode: "PERMISSION_DENIED" },
      });
      continue;
    }
    try {
      const payload = definition.payloadSchema.parse(JSON.parse(job.payloadJson));
      await definition.execute({
        db: params.db,
        userId: job.userId,
        jobId: job.id,
        agentId: job.agentId,
        conversationId: job.conversationId,
        signal: params.signal ?? new AbortController().signal,
      }, payload);
      await markBackgroundJobCompleted({
        db: params.db,
        id: job.id,
        revision: job.revision,
      });
      await recordSkillAudit({
        db: params.db,
        userId: job.userId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        action: "background.execute",
        decision: "succeeded",
        targetId: job.id,
      });
      await recordSkillRun({
        db: params.db,
        userId: job.userId,
        conversationId: job.conversationId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        skillKind: "background",
        trigger: "schedule",
        selectionReason: "后台任务执行完成。",
        status: "completed",
        metadata: { jobId: job.id },
      });
      completed++;
    } catch (error) {
      const errorCode = error instanceof Error ? error.message.slice(0, 80) : "BACKGROUND_FAILED";
      await markBackgroundJobFailure({
        db: params.db,
        id: job.id,
        revision: job.revision,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        errorCode,
        permanent: errorCode === "PERMISSION_DENIED" || errorCode === "BACKGROUND_VERSION_UNAVAILABLE",
      });
      await recordSkillAudit({
        db: params.db,
        userId: job.userId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        action: "background.execute",
        decision: "failed",
        targetId: job.id,
        metadata: { errorCode },
      });
      await recordSkillRun({
        db: params.db,
        userId: job.userId,
        conversationId: job.conversationId,
        skillId: job.skillId,
        skillVersion: job.skillVersion,
        skillKind: "background",
        trigger: "schedule",
        selectionReason: "后台任务执行失败。",
        status: "failed",
        metadata: { jobId: job.id, errorCode },
      });
    }
  }
  return { claimed: jobs.length, completed };
}
