import { eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillRuns } from "@/db/schema";
import type { SkillSelection } from "./types";

export async function createSkillRun(params: {
  db: ApiDb;
  userId: string;
  conversationId: string;
  selection: SkillSelection;
  sessionId: string | null;
}) {
  const id = crypto.randomUUID();
  const nowMs = Date.now();
  await params.db.insert(skillRuns).values({
    id,
    skillId: params.selection.candidate.definition.id,
    skillVersion: params.selection.candidate.version.version,
    sessionId: params.sessionId,
    userId: params.userId,
    conversationId: params.conversationId,
    trigger: params.selection.trigger,
    selectionReason: params.selection.reason.slice(0, 500),
    status: "selected",
    metadataJson: JSON.stringify({ kind: params.selection.candidate.version.manifest.kind }),
    createdAtMs: nowMs,
  }).run();
  return { id, startedAtMs: nowMs };
}

export async function completeSkillRun(params: {
  db: ApiDb;
  runId: string;
  status: "completed" | "skipped" | "failed";
  startedAtMs: number;
  errorCode?: string;
}) {
  return params.db.update(skillRuns).set({
    status: params.status,
    errorCode: params.errorCode ?? null,
    latencyMs: Math.max(0, Date.now() - params.startedAtMs),
    completedAtMs: Date.now(),
  }).where(eq(skillRuns.id, params.runId)).run();
}

