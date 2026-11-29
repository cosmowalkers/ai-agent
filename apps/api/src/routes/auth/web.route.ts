import {
  BizCode,
  WebLogoutRequestSchema,
  WebPasswordLoginRequestSchema,
  WebTokenRefreshRequestSchema,
  buildFailure,
  buildSuccess,
} from "@repo/contracts";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { createMeta } from "@/utils";
import type { ApiBindings } from "@/types";
import { handleWebLogout } from "@/modules/auth/web-logout";
import { handleWebPasswordLogin } from "@/modules/auth/web-password-login";
import { handleWebTokenRefresh } from "@/modules/auth/web-token-refresh";

const invalidPayload = (
  result: { error: { issues: readonly unknown[] } },
  c: { json: (body: unknown, status: 400) => Response },
) =>
  c.json(
    buildFailure(
      {
        code: BizCode.COMMON_INVALID_REQUEST,
        message: "Invalid request payload",
        details: { issues: result.error.issues },
      },
      createMeta(),
    ),
    400,
  );

const webRoute = new Hono<{ Bindings: ApiBindings }>();

webRoute.post(
  "/password/login",
  zValidator("json", WebPasswordLoginRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleWebPasswordLogin({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

webRoute.post(
  "/token/refresh",
  zValidator("json", WebTokenRefreshRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleWebTokenRefresh({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

webRoute.post(
  "/logout",
  zValidator("json", WebLogoutRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleWebLogout({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

export default webRoute;
