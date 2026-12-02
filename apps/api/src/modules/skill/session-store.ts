import { and, desc, eq, inArray } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillSessions } from "@/db/schema";
import type {
  SkillCandidate,
  SkillSessionState,
  SkillSessionStatus,
} from "./types";

const emptyState = (input: string): SkillSessionState => ({
  input,
  slots: {},
  currentStep: "collect_context",
  pendingQuestion: null,
  artifacts: [],
  checkpoint: null,
});

export function readSkillSessionState(
  value: string,
  input: string,
): SkillSessionState {
  try {
    const parsed = JSON.parse(value) as Partial<SkillSessionState>;
    return {
      ...emptyState(input),
      ...parsed,
      slots: parsed.slots ?? {},
      artifacts: parsed.artifacts ?? [],
    };
  } catch {
    return emptyState(input);
  }
}

export async function findActiveSkillSession(params: {
  db: ApiDb;
  conversationId: string;
  skillId: string;
  skillVersion: string;
}) {
  const nowMs = Date.now();
  return params.db
    .select()
    .from(skillSessions)
    .where(and(
      eq(skillSessions.conversationId, params.conversationId),
      eq(skillSessions.skillId, params.skillId),
      eq(skillSessions.skillVersion, params.skillVersion),
      inArray(skillSessions.status, ["active", "waiting_user"]),
    ))
    .orderBy(desc(skillSessions.updatedAtMs))
    .all()
    .then((rows) =>
      rows.find((row) => row.expiresAtMs === null || row.expiresAtMs > nowMs) ??
      null,
    );
}

export async function findOpenSkillSession(params: {
  db: ApiDb;
  conversationId: string;
}) {
  const nowMs = Date.now();
  const rows = await params.db
    .select()
    .from(skillSessions)
    .where(and(
      eq(skillSessions.conversationId, params.conversationId),
      inArray(skillSessions.status, ["active", "waiting_user"]),
    ))
    .orderBy(desc(skillSessions.updatedAtMs))
    .all();
  return rows.find((row) => row.expiresAtMs === null || row.expiresAtMs > nowMs) ?? null;
}

export async function ensureSkillSession(params: {
  db: ApiDb;
  candidate: SkillCandidate;
  conversationId: string;
}) {
  if (!params.candidate.version.manifest.session?.supported) return null;
  const openSessions = await params.db
    .select()
    .from(skillSessions)
    .where(and(
      eq(skillSessions.conversationId, params.conversationId),
      eq(skillSessions.skillId, params.candidate.definition.id),
      inArray(skillSessions.status, ["active", "waiting_user"]),
    ))
    .all();
  const nowMs = Date.now();
  for (const open of openSessions) {
    if (open.expiresAtMs !== null && open.expiresAtMs <= nowMs) {
      await params.db.update(skillSessions).set({
        status: "cancelled",
        currentStep: "expired",
        stateJson: JSON.stringify({
          ...readSkillSessionState(open.stateJson, ""),
          pendingQuestion: null,
          checkpoint: { reason: "expired" },
        }),
        updatedAtMs: nowMs,
        revision: open.revision + 1,
      }).where(and(
        eq(skillSessions.id, open.id),
        eq(skillSessions.revision, open.revision),
      )).run();
    } else if (open.skillVersion !== params.candidate.version.version) {
      await params.db.update(skillSessions).set({
        status: "cancelled",
        currentStep: "version_replaced",
        stateJson: JSON.stringify({
          ...readSkillSessionState(open.stateJson, ""),
          pendingQuestion: null,
          checkpoint: { reason: "version_replaced" },
        }),
        updatedAtMs: nowMs,
        revision: open.revision + 1,
      }).where(and(
        eq(skillSessions.id, open.id),
        eq(skillSessions.revision, open.revision),
      )).run();
    }
  }
  const existing = await findActiveSkillSession({
    db: params.db,
    conversationId: params.conversationId,
    skillId: params.candidate.definition.id,
    skillVersion: params.candidate.version.version,
  });
  if (existing) return existing;
  const ttlSeconds = params.candidate.version.manifest.session.ttlSeconds ?? 86_400;
  const id = crypto.randomUUID();
  try {
    await params.db.insert(skillSessions).values({
      id,
      skillId: params.candidate.definition.id,
      skillVersion: params.candidate.version.version,
      conversationId: params.conversationId,
      status: "active",
      currentStep: "collect_context",
      stateJson: JSON.stringify(emptyState("")),
      revision: 0,
      expiresAtMs: nowMs + ttlSeconds * 1000,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    }).run();
  } catch (error) {
    if (!/UNIQUE constraint failed/iu.test(String(error))) throw error;
    const concurrent = await findActiveSkillSession({
      db: params.db,
      conversationId: params.conversationId,
      skillId: params.candidate.definition.id,
      skillVersion: params.candidate.version.version,
    });
    if (concurrent) return concurrent;
    throw error;
  }
  return params.db.select().from(skillSessions).where(eq(skillSessions.id, id)).get();
}

export async function updateSkillSession(params: {
  db: ApiDb;
  sessionId: string;
  expectedRevision: number;
  status: SkillSessionStatus;
  currentStep: string;
  state: SkillSessionState;
}) {
  const row = await params.db.update(skillSessions).set({
    status: params.status,
    currentStep: params.currentStep,
    stateJson: JSON.stringify(params.state),
    updatedAtMs: Date.now(),
    revision: params.expectedRevision + 1,
  }).where(and(
    eq(skillSessions.id, params.sessionId),
    eq(skillSessions.revision, params.expectedRevision),
  )).returning({ id: skillSessions.id }).get();
  return Boolean(row);
}

