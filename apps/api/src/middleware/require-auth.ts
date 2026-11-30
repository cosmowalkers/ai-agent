import { createMiddleware } from "hono/factory";
import { getDb } from "@/db/client";
import type { ApiBindings } from "@/types";
import { accessTokenInvalidError } from "@/modules/auth/errors";
import { verifyAccessToken } from "@/modules/auth/jwt";
import {
  getRolesForApplication,
  hasActiveSessionForApplication,
} from "@/modules/auth/repository";
import type { AuthApplication, AuthContext } from "@/modules/auth/types";
import { getRequestCookie, WEB_ACCESS_TOKEN_COOKIE } from "@/modules/auth/web-cookies";

export type AuthVariables = {
  auth: AuthContext;
};

export function requireAuth(
  options: {
    application?: AuthApplication | AuthApplication[];
  } = {},
) {
  return createMiddleware<{
    Bindings: ApiBindings;
    Variables: AuthVariables;
  }>(async (c, next) => {
    const authorization = c.req.header("authorization");
    const match = authorization?.match(/^Bearer\s+(.+)$/i);
    const allowedApplications = options.application
      ? Array.isArray(options.application)
        ? options.application
        : [options.application]
      : ["admin", "web"];
    const cookieToken = allowedApplications.includes("web")
      ? getRequestCookie(c, WEB_ACCESS_TOKEN_COOKIE)
      : null;
    const token = match?.[1] ?? cookieToken;

    if (!token) {
      throw accessTokenInvalidError();
    }

    try {
      const claims = await verifyAccessToken({
        token,
        secret: c.env.JWT_ACCESS_SECRET,
      });

      if (!match && claims.app !== "web") throw accessTokenInvalidError();
      if (!allowedApplications.includes(claims.app)) {
        throw accessTokenInvalidError();
      }

      const hasSession = await hasActiveSessionForApplication(
        getDb(c.env.DB),
        {
          sessionId: claims.sid,
          userId: claims.sub,
          application: claims.app,
        },
      );

      if (!hasSession) {
        throw accessTokenInvalidError();
      }

      const roles = await getRolesForApplication(
        getDb(c.env.DB),
        claims.sub,
        claims.app,
      );

      if (roles.length === 0) {
        throw accessTokenInvalidError();
      }

      c.set("auth", {
        userId: claims.sub,
        sessionId: claims.sid,
        application: claims.app,
        roles,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Access token is invalid"
      ) {
        throw error;
      }
      throw accessTokenInvalidError();
    }

    await next();
  });
}
