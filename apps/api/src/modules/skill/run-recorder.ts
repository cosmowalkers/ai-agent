import { eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillArtifacts, skillRuns } from "@/db/schema";
import type { SkillArtifact, SkillSelection } from "./types";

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
    candidateCount: params.selection.candidateCount,
    selectionSource: params.selection.trigger,
    status: "selected",
    metadataJson: JSON.stringify({
      kind: params.selection.candidate.version.manifest.kind,
      riskLevel: params.selection.candidate.version.manifest.riskLevel,
    }),
    createdAtMs: nowMs,
  }).run();
  return { id, startedAtMs: nowMs };
}

export async function markSkillRunRunning(params: {
  db: ApiDb;
  runId: string;
}) {
  return params.db.update(skillRuns).set({
    status: "running",
  }).where(eq(skillRuns.id, params.runId)).run();
}

export async function recordSkillArtifacts(params: {
  db: ApiDb;
  runId: string;
  artifacts: SkillArtifact[];
}) {
  const nowMs = Date.now();
  for (const artifact of params.artifacts.slice(0, 20)) {
    const contentJson = JSON.stringify(artifact.content);
    if (contentJson.length > 64_000) {
      throw new Error("Skill artifact exceeds size limit");
    }
    await params.db.insert(skillArtifacts).values({
      id: artifact.id ?? crypto.randomUUID(),
      skillRunId: params.runId,
      kind: artifact.kind.slice(0, 80),
      name: artifact.name.slice(0, 160),
      contentJson,
      createdAtMs: nowMs,
    }).run();
  }
}

export async function completeSkillRun(params: {
  db: ApiDb;
  runId: string;
  status: "completed" | "skipped" | "failed";
  startedAtMs: number;
  errorCode?: string;
  toolCallCount?: number;
}) {
  return params.db.update(skillRuns).set({
    status: params.status,
    errorCode: params.errorCode ?? null,
    toolCallCount: params.toolCallCount ?? 0,
    latencyMs: Math.max(0, Date.now() - params.startedAtMs),
    completedAtMs: Date.now(),
  }).where(eq(skillRuns.id, params.runId)).run();
}

