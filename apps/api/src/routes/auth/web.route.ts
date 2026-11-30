import {
  BizCode,
  WebPasswordLoginRequestSchema,
  buildFailure,
  buildSuccess,
  webClientAuthResponseSchema,
} from "@repo/contracts";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { Context } from "hono";
import { createMeta } from "@/utils";
import type { ApiBindings } from "@/types";
import { handleWebLogout } from "@/modules/auth/web-logout";
import { handleWebPasswordLogin } from "@/modules/auth/web-password-login";
import { handleWebTokenRefresh } from "@/modules/auth/web-token-refresh";
import { clearWebAuthCookies, setWebAuthCookies } from "@/modules/auth/web-cookies";
import { AuthError } from "@/modules/auth/errors";

const invalidPayload = (
  result: { error: { issues: readonly unknown[] } },
  c: Context,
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
    setWebAuthCookies(c, data);
    return c.json(buildSuccess(webClientAuthResponseSchema.parse(data), createMeta()));
  },
);

webRoute.post(
  "/token/refresh",
  async (c) => {
    try {
      const data = await handleWebTokenRefresh({ c });
      setWebAuthCookies(c, data);
      return c.json(buildSuccess(webClientAuthResponseSchema.parse(data), createMeta()));
    } catch (error) {
      if (error instanceof AuthError) clearWebAuthCookies(c);
      throw error;
    }
  },
);

webRoute.post(
  "/logout",
  async (c) => {
    try {
      const data = await handleWebLogout({ c });
      return c.json(buildSuccess(data, createMeta()));
    } finally {
      clearWebAuthCookies(c);
    }
  },
);

export default webRoute;
