import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { ApiBindings } from "@/types";
import {
  getRequestCookie,
  WEB_ACCESS_TOKEN_COOKIE,
  WEB_REFRESH_TOKEN_COOKIE,
} from "@/modules/auth/web-cookies";

// CORS does not stop form POSTs or blind mutations. Cookie auth also needs CSRF
// protection, including login and refresh before a usable access token exists.
export const cookieOrigin = createMiddleware<{ Bindings: ApiBindings }>(
  async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const hasCookie =
        getRequestCookie(c, WEB_ACCESS_TOKEN_COOKIE) ||
        getRequestCookie(c, WEB_REFRESH_TOKEN_COOKIE);
      if (hasCookie || c.req.path.startsWith("/auth/web/")) {
        const origin = c.req.header("origin");
        if (!origin || origin !== c.env.WEB_ORIGIN) {
          throw new HTTPException(403, {
            message: "Request origin is not allowed",
          });
        }
      }
    }
    await next();
  },
);
