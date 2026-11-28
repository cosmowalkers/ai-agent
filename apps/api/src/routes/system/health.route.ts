import { Hono } from "hono";
import { getApiEnv } from "../../env";
import { buildSuccess } from "@repo/contracts";
import { createMeta } from "../../utils";

const healthRoute = new Hono().get("/", (c) => {
  const env = getApiEnv(c.env);
  const res = buildSuccess({ service: "api", env: env.APP_ENV }, createMeta());
  return c.json(res);
});

export default healthRoute;
