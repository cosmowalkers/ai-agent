import { and, desc, eq, isNull } from "drizzle-orm";
import type {
  AgentCareEvent,
  AgentCareFrequency,
  AgentCarePlan,
  AgentCareScene,
  AgentCareTone,
} from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import {
  agentCareEvents,
  agentCarePlans,
} from "@/db/schema";

const allowedScenes = new Set<AgentCareScene>([
  "morning",
  "night",
  "long_absence",
  "stress_support",
  "relationship_warmup",
  "anniversary",
]);

const defaultCarePlan = {
  enabled: false,
  frequency: "daily" as const,
  preferredTime: "21:30",
  scenes: ["long_absence", "night"] as AgentCareScene[],
  tone: "gentle" as const,
  customPrompt: null,
  nextRunAtMs: null,
};

function parseScenes(value: string): AgentCareScene[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (scene): scene is AgentCareScene =>
        typeof scene === "string" && allowedScenes.has(scene as AgentCareScene),
    );
  } catch {
    return [];
  }
}

export function toAgentCarePlan(row: {
  id: string;
  agentId: string;
  enabled: number;
  frequency: string;
  preferredTime: string | null;
  scenesJson: string;
  tone: string;
  customPrompt: string | null;
  nextRunAtMs: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}): AgentCarePlan {
  const scenes = parseScenes(row.scenesJson);
  return {
    id: row.id,
    agentId: row.agentId,
    enabled: row.enabled === 1,
    frequency:
      row.frequency === "weekly" || row.frequency === "custom"
        ? row.frequency
        : "daily",
    preferredTime: row.preferredTime,
    scenes: scenes.length > 0 ? scenes : defaultCarePlan.scenes,
    tone:
      row.tone === "light" || row.tone === "intimate" ? row.tone : "gentle",
    customPrompt: row.customPrompt,
    nextRunAtMs: row.nextRunAtMs,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
  };
}

export async function findAgentCarePlan(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
}): Promise<AgentCarePlan | null> {
  const row = await params.db
    .select()
    .from(agentCarePlans)
    .where(
      and(
        eq(agentCarePlans.userId, params.userId),
        eq(agentCarePlans.agentId, params.agentId),
      ),
    )
    .limit(1)
    .get();
  return row ? toAgentCarePlan(row) : null;
}

export async function upsertAgentCarePlan(params: {
  db: ApiDb;
  id: string;
  userId: string;
  agentId: string;
  enabled: boolean;
  frequency: AgentCareFrequency;
  preferredTime: string | null;
  scenes: AgentCareScene[];
  tone: AgentCareTone;
  customPrompt: string | null;
  nextRunAtMs: number | null;
  nowMs: number;
  createOnly?: boolean;
}): Promise<AgentCarePlan> {
  const insert = params.db
    .insert(agentCarePlans)
    .values({
      id: params.id,
      userId: params.userId,
      agentId: params.agentId,
      enabled: params.enabled ? 1 : 0,
      frequency: params.frequency,
      preferredTime: params.preferredTime,
      scenesJson: JSON.stringify(params.scenes),
      tone: params.tone,
      customPrompt: params.customPrompt,
      nextRunAtMs: params.nextRunAtMs,
      createdAtMs: params.nowMs,
      updatedAtMs: params.nowMs,
    });
  const row = await (params.createOnly
    ? insert.onConflictDoNothing()
    : insert.onConflictDoUpdate({
        target: [agentCarePlans.userId, agentCarePlans.agentId],
        set: {
          enabled: params.enabled ? 1 : 0,
          frequency: params.frequency,
          preferredTime: params.preferredTime,
          scenesJson: JSON.stringify(params.scenes),
          tone: params.tone,
          customPrompt: params.customPrompt,
          nextRunAtMs: params.nextRunAtMs,
          updatedAtMs: params.nowMs,
        },
      })).returning().get();
  if (!row && params.createOnly) {
    const existing = await findAgentCarePlan(params);
    if (existing) return existing;
  }
  if (!row) throw new Error("主动关怀计划创建失败");
  return toAgentCarePlan(row);
}

export function calculateNextCareRunAtMs(params: {
  enabled: boolean;
  frequency: AgentCareFrequency;
  preferredTime: string | null;
  nowMs: number;
}) {
  if (!params.enabled) return null;

  const next = new Date(params.nowMs);
  const match = /^(\d{1,2}):(\d{2})$/.exec(params.preferredTime ?? "");
  if (match) {
    next.setHours(
      Math.min(23, Math.max(0, Number(match[1]))),
      Math.min(59, Math.max(0, Number(match[2]))),
      0,
      0,
    );
  }

  if (next.getTime() <= params.nowMs) {
    next.setDate(next.getDate() + (params.frequency === "weekly" ? 7 : 1));
  }
  return next.getTime();
}

export async function listAgentCareEvents(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  limit: number;
}): Promise<AgentCareEvent[]> {
  const rows = await params.db
    .select()
    .from(agentCareEvents)
    .where(
      and(
        eq(agentCareEvents.userId, params.userId),
        eq(agentCareEvents.agentId, params.agentId),
      ),
    )
    .orderBy(desc(agentCareEvents.generatedAtMs), desc(agentCareEvents.id))
    .limit(Math.max(1, Math.min(params.limit, 50)))
    .all();

  return rows.map((row) => ({
    id: row.id,
    agentId: row.agentId,
    carePlanId: row.carePlanId,
    conversationId: row.conversationId,
    messageId: row.messageId,
    scene: allowedScenes.has(row.scene as AgentCareScene)
      ? (row.scene as AgentCareScene)
      : "long_absence",
    status: row.status === "read" ? "read" : "generated",
    message: row.message,
    generatedAtMs: row.generatedAtMs,
    readAtMs: row.readAtMs,
  }));
}

export async function markAgentCareEventsRead(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  nowMs: number;
}) {
  try {
    await params.db
      .update(agentCareEvents)
      .set({ status: "read", readAtMs: params.nowMs })
      .where(
        and(
          eq(agentCareEvents.userId, params.userId),
          eq(agentCareEvents.agentId, params.agentId),
          eq(agentCareEvents.conversationId, params.conversationId),
          eq(agentCareEvents.status, "generated"),
          isNull(agentCareEvents.readAtMs),
        ),
      )
      .run();
  } catch (error) {
    console.warn("Agent care read state is unavailable", error);
  }
}

export function getCareSceneLabel(scene: AgentCareScene) {
  return {
    morning: "早安",
    night: "晚安",
    long_absence: "久未聊天",
    stress_support: "压力陪伴",
    relationship_warmup: "关系升温",
    anniversary: "特别节点",
  }[scene];
}

export function buildProactiveCareMessage(params: {
  agentName: string;
  scene: AgentCareScene;
  tone: AgentCareTone;
  customPrompt: string | null;
}) {
  const prefix = {
    light: `嗨，我是${params.agentName}`,
    gentle: `想轻轻问候你一下，${params.agentName}在这里`,
    intimate: `刚刚又想起你了，${params.agentName}想来陪你一会儿`,
  }[params.tone];
  const custom = params.customPrompt?.trim();
  if (custom) return `${prefix}。${custom}`.slice(0, 1000);

  const templates: Record<AgentCareScene, string> = {
    morning: `${prefix}，早呀。今天不用一下子把自己推得太紧，先把眼前这一小步走好就可以。`,
    night: `${prefix}。今晚先把那些没处理完的事放一放吧，能好好休息，也是一件很重要的事。`,
    long_absence: `${prefix}，你有一会儿没来了。我没有催你，只是想确认一下你还好不好。`,
    stress_support: `${prefix}。如果今天压力有点满，先缓一缓，我可以陪你把事情拆小一点。`,
    relationship_warmup: `${prefix}。刚才想到你，想留一句话在这里：慢慢来，我会认真听你说。`,
    anniversary: `${prefix}。今天像是一个值得被记住的小节点，想陪你把这一刻轻轻收好。`,
  };
  return templates[params.scene];
}

export { defaultCarePlan };
