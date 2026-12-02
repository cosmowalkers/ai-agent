import { and, desc, eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillSessions } from "@/db/schema";
import type { SkillCandidate, SkillSessionStatus } from "./types";

export async function findActiveSkillSession(params: {
  db: ApiDb;
  conversationId: string;
  skillId: string;
}) {
  const nowMs = Date.now();
  return params.db
    .select()
    .from(skillSessions)
    .where(and(
      eq(skillSessions.conversationId, params.conversationId),
      eq(skillSessions.skillId, params.skillId),
      eq(skillSessions.status, "active"),
    ))
    .orderBy(desc(skillSessions.updatedAtMs))
    .all()
    .then((rows) =>
      rows.find((row) => row.expiresAtMs === null || row.expiresAtMs > nowMs) ??
      null,
    );
}

export async function ensureSkillSession(params: {
  db: ApiDb;
  candidate: SkillCandidate;
  conversationId: string;
}) {
  if (!params.candidate.version.manifest.session?.supported) return null;
  const existing = await findActiveSkillSession({
    db: params.db,
    conversationId: params.conversationId,
    skillId: params.candidate.definition.id,
  });
  if (existing) return existing;
  const nowMs = Date.now();
  const ttlSeconds = params.candidate.version.manifest.session.ttlSeconds ?? 86_400;
  const id = crypto.randomUUID();
  await params.db.insert(skillSessions).values({
    id,
    skillId: params.candidate.definition.id,
    skillVersion: params.candidate.version.version,
    conversationId: params.conversationId,
    status: "active",
    currentStep: "collect_context",
    stateJson: "{}",
    expiresAtMs: nowMs + ttlSeconds * 1000,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  }).run();
  return params.db.select().from(skillSessions).where(eq(skillSessions.id, id)).get();
}

export async function updateSkillSession(params: {
  db: ApiDb;
  sessionId: string;
  status: SkillSessionStatus;
  currentStep: string;
  state: unknown;
}) {
  return params.db.update(skillSessions).set({
    status: params.status,
    currentStep: params.currentStep,
    stateJson: JSON.stringify(params.state),
    updatedAtMs: Date.now(),
  }).where(eq(skillSessions.id, params.sessionId)).run();
}

