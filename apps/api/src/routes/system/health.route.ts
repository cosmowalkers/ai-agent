import { Hono } from "hono";
import { getApiEnv } from "@/env";
import { buildSuccess } from "@repo/contracts";
import { createMeta } from "@/utils";
import type { ApiBindings } from "@/types";

const healthRoute = new Hono<{ Bindings: ApiBindings }>().get(
  "/",
  async (c) => {
    const env = getApiEnv(c.env);
    const database = await c.env.ai_agent_local_auth
      .prepare("SELECT 1 AS ok")
      .first<{ ok: number }>();
    const res = buildSuccess(
      { service: "api", env: env.APP_ENV, database },
      createMeta(),
    );
    return c.json(res);
  },
);

export default healthRoute;
