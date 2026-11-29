import {
  AdminLogoutRequestSchema,
  AdminTokenRefreshRequestSchema,
  AdminPasswordLoginRequestSchema,
  BizCode,
  buildFailure,
  buildSuccess,
} from "@repo/contracts";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { createMeta } from "@/utils";
import type { ApiBindings } from "@/types";
import { handleAdminLogout } from "@/modules/auth/admin-logout";
import { handleAdminPasswordLogin } from "@/modules/auth/admin-password-login";
import { handleAdminTokenRefresh } from "@/modules/auth/admin-token-refresh";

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

const adminRoute = new Hono<{ Bindings: ApiBindings }>();

adminRoute.post(
  "/password/login",
  zValidator("json", AdminPasswordLoginRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleAdminPasswordLogin({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

adminRoute.post(
  "/token/refresh",
  zValidator("json", AdminTokenRefreshRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleAdminTokenRefresh({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

adminRoute.post(
  "/logout",
  zValidator("json", AdminLogoutRequestSchema, (result, c) =>
    result.success ? undefined : invalidPayload(result, c),
  ),
  async (c) => {
    const data = await handleAdminLogout({
      c,
      payload: c.req.valid("json"),
    });
    return c.json(buildSuccess(data, createMeta()));
  },
);

export default adminRoute;
