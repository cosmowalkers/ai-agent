import { eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillRuns } from "@/db/schema";
import { resolveSkillCandidates } from "./binding-resolver";
import { executeSkill, skillExecutionTimeoutMs } from "./executor";
import { SkillExecutionError } from "./errors";
import { checkSkillPolicy } from "./policy-gate";
import { selectPrimarySkill, shouldInspectSkill } from "./selector";
import {
  ensureSkillSession,
  findOpenSkillSession,
  readSkillSessionState,
  updateSkillSession,
} from "./session-store";
import {
  completeSkillRun,
  createSkillRun,
  markSkillRunRunning,
  recordSkillArtifacts,
} from "./run-recorder";
import type {
  PreparedSkillTurn,
  SkillExecutionContext,
  SkillRuntimeContext,
  SkillSelectionMetadata,
} from "./types";
import { skillInstructions } from "./runners";

export async function prepareSkillTurn(params: {
  db: ApiDb;
  context: SkillRuntimeContext;
}): Promise<PreparedSkillTurn | null> {
  const openSession = await findOpenSkillSession({
    db: params.db,
    conversationId: params.context.conversationId,
  });
  if (!shouldInspectSkill(
    params.context.userText,
    params.context.intent,
    Boolean(openSession),
  )) {
    return null;
  }
  params.context.activeSkillId = openSession?.skillId ?? null;
  const candidates = await resolveSkillCandidates(params.db, params.context);
  const selection = selectPrimarySkill(candidates, params.context);
  if (!selection) return null;
  const run = await createSkillRun({
    db: params.db,
    userId: params.context.userId,
    conversationId: params.context.conversationId,
    selection,
    sessionId: null,
  });
  const policy = checkSkillPolicy(selection.candidate, params.context);
  if (!policy.allowed) {
    await completeSkillRun({
      db: params.db,
      runId: run.id,
      status: "skipped",
      startedAtMs: run.startedAtMs,
      errorCode: policy.code,
    });
    return null;
  }
  try {
    const session = await ensureSkillSession({
      db: params.db,
      candidate: selection.candidate,
      conversationId: params.context.conversationId,
    });
    const sessionId = session?.id ?? null;
    if (sessionId) {
      await params.db.update(skillRuns).set({ sessionId }).where(
        eq(skillRuns.id, run.id),
      ).run();
    }
    await markSkillRunRunning({ db: params.db, runId: run.id });
    const context: SkillExecutionContext = {
      userId: params.context.userId,
      conversationId: params.context.conversationId,
      scope: params.context.scope ?? "single_chat",
      agentIds: params.context.agentIds ?? [params.context.agentId],
      userText: params.context.userText,
      safety: params.context.safety,
      understanding: params.context.understanding ?? params.context.intent,
      memories: params.context.memories ?? [],
      signal: params.context.signal ?? new AbortController().signal,
    };
    const execution = await executeSkill({
      candidate: selection.candidate,
      context,
      timeoutMs: skillExecutionTimeoutMs(selection.candidate),
    });
    if (execution.artifacts?.length) {
      await recordSkillArtifacts({
        db: params.db,
        runId: run.id,
        artifacts: execution.artifacts,
      });
    }
    if (session) {
      const current = readSkillSessionState(
        session.stateJson,
        params.context.userText,
      );
      const state = {
        ...current,
        input: current.input ?? params.context.userText,
        currentStep:
          execution.completionStatus === "waiting_user"
            ? "waiting_user"
            : execution.completionStatus === "completed"
              ? "completed"
              : current.currentStep,
        ...(execution.statePatch &&
        typeof execution.statePatch === "object" &&
        !Array.isArray(execution.statePatch)
          ? execution.statePatch
          : {}),
      };
      const updated = await updateSkillSession({
        db: params.db,
        sessionId: session.id,
        expectedRevision: session.revision,
        status:
          execution.completionStatus === "waiting_user"
            ? "waiting_user"
            : execution.completionStatus === "completed"
              ? "completed"
              : "active",
        currentStep: state.currentStep,
        state,
      });
      if (!updated) {
        throw new SkillExecutionError(
          "SKILL_SESSION_CONFLICT",
          "Skill Session 已被其他运行更新",
        );
      }
    }
    return {
      selection,
      instruction: skillInstructions(execution),
      execution,
      sessionId,
      runId: run.id,
      startedAtMs: run.startedAtMs,
    };
  } catch (error) {
    const skillError = error instanceof SkillExecutionError
      ? error
      : new SkillExecutionError("SKILL_EXECUTION_FAILED", "Skill 执行失败", {
          cause: error,
        });
    await completeSkillRun({
      db: params.db,
      runId: run.id,
      status: "failed",
      startedAtMs: run.startedAtMs,
      errorCode: skillError.code,
    }).catch(() => {});
    return null;
  }
}

export function toSkillSelectionMetadata(
  prepared: PreparedSkillTurn | null,
): SkillSelectionMetadata | null {
  if (!prepared) return null;
  return {
    id: prepared.selection.candidate.definition.id,
    version: prepared.selection.candidate.version.version,
    trigger: prepared.selection.trigger,
    reason: prepared.selection.reason,
    sessionId: prepared.sessionId,
  };
}

export async function finishSkillTurn(params: {
  db: ApiDb;
  prepared: PreparedSkillTurn | null;
  status: "completed" | "skipped" | "failed";
  errorCode?: string;
}) {
  if (!params.prepared) return;
  await completeSkillRun({
    db: params.db,
    runId: params.prepared.runId,
    status: params.status,
    startedAtMs: params.prepared.startedAtMs,
    errorCode: params.errorCode,
  });
}

