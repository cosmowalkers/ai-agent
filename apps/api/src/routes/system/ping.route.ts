import { Hono } from "hono";
import { getApiEnv } from "../../env";
import {
  BizCode,
  buildFailure,
  buildSuccess,
  PingRequestSchema,
} from "@repo/contracts";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { createMeta } from "../../utils";

const pingRoute = new Hono().post(
  "/",
  zValidator("json", PingRequestSchema, (result, c) => {
    if (result.success) {
      return;
    }

    const res = {
      code: BizCode.COMMON_INVALID_REQUEST,
      message: "Invalid request payload",
      details: z.flattenError(result.error),
    };

    return c.json(buildFailure(res, createMeta()), 400);
  }),
  (c) => {
    const env = getApiEnv(c.env);
    const payload = c.req.valid("json");
    const successMsg = {
      service: "api",
      message: `pong，${payload.name}`,
      env: env.APP_ENV,
    };
    const res = buildSuccess(successMsg, createMeta());
    return c.json(res);
  },
);

export default pingRoute;
