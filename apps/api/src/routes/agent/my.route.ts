import { zValidator } from "@hono/zod-validator";
import {
  buildSuccess,
  GenerateAgentCareEventRequestSchema,
  UpsertAgentCarePlanRequestSchema,
} from "@repo/contracts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { uuidv7 } from "uuidv7";
import { getDb } from "@/db/client";
import {
  insertAgentConversationMessage,
  saveLatestAgentAssistantMessage,
  updateAgentConversationAfterMessage,
  findUserAgentCompanionOwner,
} from "@/modules/agent/repository";
import { agentConversations } from "@/db/schema";
import {
  buildProactiveCareMessage,
  calculateNextCareRunAtMs,
  defaultCarePlan,
  findAgentCarePlan,
  findLatestAgentConversation,
  getCareSceneLabel,
  insertAgentCareEvent,
  listAgentCareEvents,
  upsertAgentCarePlan,
} from "@/modules/agent/proactive-care";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));

async function findOwnedAgent(
  db: ReturnType<typeof getDb>,
  userId: string,
  agentId: string,
) {
  const agent = await findUserAgentCompanionOwner(db, { userId, agentId });
  if (!agent) throw new HTTPException(404, { message: "Agent 不存在" });
  return agent;
}

async function ensureCarePlan(params: {
  db: ReturnType<typeof getDb>;
  userId: string;
  agentId: string;
}) {
  const existing = await findAgentCarePlan(params);
  if (existing) return existing;
  const nowMs = Date.now();
  return upsertAgentCarePlan({
    ...params,
    id: uuidv7(),
    ...defaultCarePlan,
    nowMs,
  });
}

route.get("/:agentId/care-plan", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agentId = c.req.param("agentId");
  await findOwnedAgent(db, userId, agentId);
  const plan = await ensureCarePlan({ db, userId, agentId });
  return c.json(buildSuccess({ plan }, createMeta()));
});

route.patch(
  "/:agentId/care-plan",
  zValidator("json", UpsertAgentCarePlanRequestSchema),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get("auth").userId;
    const agentId = c.req.param("agentId");
    await findOwnedAgent(db, userId, agentId);
    const payload = c.req.valid("json");
    const nowMs = Date.now();
    const preferredTime = payload.preferredTime?.trim() || null;
    const plan = await upsertAgentCarePlan({
      db,
      id: uuidv7(),
      userId,
      agentId,
      enabled: payload.enabled,
      frequency: payload.frequency,
      preferredTime,
      scenes: payload.scenes,
      tone: payload.tone,
      customPrompt: payload.customPrompt?.trim() || null,
      nextRunAtMs: calculateNextCareRunAtMs({
        enabled: payload.enabled,
        frequency: payload.frequency,
        preferredTime,
        nowMs,
      }),
      nowMs,
    });
    return c.json(buildSuccess({ plan }, createMeta()));
  },
);

route.get("/:agentId/care-events", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("auth").userId;
  const agentId = c.req.param("agentId");
  await findOwnedAgent(db, userId, agentId);
  const events = await listAgentCareEvents({
    db,
    userId,
    agentId,
    limit: 30,
  });
  return c.json(buildSuccess({ events }, createMeta()));
});

route.post(
  "/:agentId/care-events/generate",
  zValidator("json", GenerateAgentCareEventRequestSchema),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get("auth").userId;
    const agentId = c.req.param("agentId");
    const agent = await findOwnedAgent(db, userId, agentId);
    const plan = await ensureCarePlan({ db, userId, agentId });
    const requestedScene = c.req.valid("json").scene;
    const scene = requestedScene ?? plan.scenes[0] ?? "long_absence";
    const conversation = await findLatestAgentConversation({
      db,
      userId,
      agentId,
    });
    const nowMs = Date.now();
    const conversationRow = conversation ?? (await db
      .insert(agentConversations)
      .values({
        id: uuidv7(),
        userId,
        agentId,
        title: "主动关怀",
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      })
      .returning()
      .get());
    if (!conversationRow) {
      throw new HTTPException(500, { message: "无法创建聊天会话" });
    }
    const message = buildProactiveCareMessage({
      agentName: agent.name,
      scene,
      tone: plan.tone,
      customPrompt: plan.customPrompt,
    });
    const messageId = uuidv7();
    await insertAgentConversationMessage({
      db,
      id: messageId,
      conversationId: conversationRow.id,
      userId,
      agentId,
      role: "assistant",
      content: message,
      status: "completed",
      metadataJson: JSON.stringify({
        source: "proactive_care",
        scene,
        sceneLabel: getCareSceneLabel(scene),
        tone: plan.tone,
      }),
      nowMs,
    });
    const eventId = uuidv7();
    await insertAgentCareEvent({
      db,
      id: eventId,
      userId,
      agentId,
      carePlanId: plan.id,
      conversationId: conversationRow.id,
      messageId,
      scene,
      message,
      metadataJson: JSON.stringify({
        frequency: plan.frequency,
        preferredTime: plan.preferredTime,
      }),
      nowMs,
    });
    await saveLatestAgentAssistantMessage({
      db,
      userId,
      agentId,
      text: message,
      nowMs,
    });
    await updateAgentConversationAfterMessage({
      db,
      userId,
      agentId,
      conversationId: conversationRow.id,
      summary: conversationRow.summary,
      messageCount: conversationRow.messageCount + 1,
      lastMessageAtMs: nowMs,
      nowMs,
    });
    return c.json(
      buildSuccess(
        {
          event: (await listAgentCareEvents({
            db,
            userId,
            agentId,
            limit: 1,
          }))[0],
        },
        createMeta(),
      ),
      201,
    );
  },
);

export default route;
