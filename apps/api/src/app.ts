import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { BizCode, ApiMeta, buildFailure } from "@repo/contracts";
import routes from "@/routes";
import type { ApiBindings } from "@/types";
import { AuthError } from "@/modules/auth/errors";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { cookieOrigin } from "@/middleware/cookie-origin";
import { ModelGatewayError } from "@/modules/agent/provider-gateway";
import { isAllowedWebOrigin } from "@/modules/auth/web-origins";

type AppErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 500 | 504;

class AppError extends Error {
  constructor(
    readonly code: BizCode,
    message: string,
    readonly status: AppErrorStatus,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const app = new Hono<{ Bindings: ApiBindings }>();

app.use(
  "*",
  cors({
    origin: (origin, c) =>
      isAllowedWebOrigin(origin, c.env) || origin === c.env.ADMIN_ORIGIN
        ? origin
        : undefined,
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  }),
);

app.use("*", cookieOrigin);
app.use("/rpc/chat/*", bodyLimit({ maxSize: 256 * 1024 }));
app.use("/auth/*", bodyLimit({ maxSize: 16 * 1024 }));
app.use("/auth/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

function createMeta(): ApiMeta {
  return {
    requestId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  };
}

app.onError((error, c) => {
  const meta = createMeta();
  if (error instanceof ModelGatewayError) {
    return c.json(buildFailure({
      code: error.timedOut ? BizCode.SYSTEM_UPSTREAM_TIMEOUT : BizCode.SYSTEM_INTERNAL_ERROR,
      message: error.message,
    }, meta), error.timedOut ? 504 : 502);
  }
  if (error instanceof AppError) {
    const errorMsg = {
      code: error.code,
      message: error.message,
      details: error.details,
    };
    const res = buildFailure(errorMsg, meta);
    return c.json(res, error.status);
  }
  if (error instanceof AuthError) {
    const errorMsg = {
      code: error.code,
      message: error.message,
    };
    const res = buildFailure(errorMsg, meta);
    return c.json(res, error.status);
  }
  if (error instanceof HTTPException) {
    const errorMsg = {
      code: BizCode.COMMON_INVALID_REQUEST,
      message: error.message,
    };
    const res = buildFailure(errorMsg, meta);
    return c.json(res, error.status);
  }

  console.error(error);

  const errorMsg = {
    code: BizCode.SYSTEM_INTERNAL_ERROR,
    message: "Internal server error",
  };
  const res = buildFailure(errorMsg, meta);
  return c.json(res, 500);
});

app.notFound((c) => {
  const errorMsg = { code: BizCode.COMMON_NOT_FOUND, message: "Not Found" };
  const res = buildFailure(errorMsg, createMeta());
  return c.json(res, 404);
});

app.route("/", routes);

export type AppType = typeof routes;

export default app;
