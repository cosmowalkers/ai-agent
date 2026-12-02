import type { ApiDb } from "@/db/client";
import { resolveSkillCandidates } from "./binding-resolver";
import { loadSkillInstructions } from "./loader";
import { checkSkillPolicy } from "./policy-gate";
import { selectPrimarySkill, shouldInspectSkill } from "./selector";
import { ensureSkillSession } from "./session-store";
import { completeSkillRun, createSkillRun } from "./run-recorder";
import type {
  PreparedSkillTurn,
  SkillRuntimeContext,
  SkillSelectionMetadata,
} from "./types";

export async function prepareSkillTurn(params: {
  db: ApiDb;
  context: SkillRuntimeContext;
}): Promise<PreparedSkillTurn | null> {
  if (!shouldInspectSkill(params.context.userText, params.context.intent)) {
    return null;
  }
  const candidates = await resolveSkillCandidates(params.db, params.context);
  const selection = selectPrimarySkill(candidates, params.context);
  if (!selection) return null;
  const policy = checkSkillPolicy(selection.candidate, params.context);
  if (!policy.allowed) return null;
  const session = await ensureSkillSession({
    db: params.db,
    candidate: selection.candidate,
    conversationId: params.context.conversationId,
  });
  const run = await createSkillRun({
    db: params.db,
    userId: params.context.userId,
    conversationId: params.context.conversationId,
    selection,
    sessionId: session?.id ?? null,
  });
  return {
    selection,
    instruction: loadSkillInstructions(selection.candidate),
    sessionId: session?.id ?? null,
    runId: run.id,
    startedAtMs: run.startedAtMs,
  };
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

