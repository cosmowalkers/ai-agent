import { zValidator } from "@hono/zod-validator";
import { ChatRequestSchema } from "@repo/contracts";
import { Hono } from "hono";
import { getDb } from "@/db/client";
import { getApiEnv } from "@/env";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import { runChatTurn } from "@/modules/agent/chat-turn";
import type { ApiBindings } from "@/types";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));
route.post("/", zValidator("json", ChatRequestSchema), (c) => runChatTurn({
  db: getDb(c.env.DB), env: getApiEnv(c.env), userId: c.get("auth").userId,
  payload: c.req.valid("json"), signal: c.req.raw.signal,
  waitUntil: (task) => c.executionCtx.waitUntil(task),
}));

export default route;
