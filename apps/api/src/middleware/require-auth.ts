import { createMiddleware } from "hono/factory";
import { getDb } from "@/db/client";
import type { ApiBindings } from "@/types";
import { accessTokenInvalidError } from "@/modules/auth/errors";
import { verifyAccessToken } from "@/modules/auth/jwt";
import {
  getAdminRolesForUser,
  hasActiveAdminSession,
} from "@/modules/auth/repository";
import type { AuthContext } from "@/modules/auth/types";

export type AuthVariables = {
  auth: AuthContext;
};

export const requireAuth = createMiddleware<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>(async (c, next) => {
  const authorization = c.req.header("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    throw accessTokenInvalidError();
  }

  try {
    const claims = await verifyAccessToken({
      token: match[1],
      secret: c.env.JWT_ACCESS_SECRET,
    });

    if (claims.app !== "admin") {
      throw accessTokenInvalidError();
    }

    const hasSession = await hasActiveAdminSession(
      getDb(c.env.ai_agent_local_auth),
      {
        sessionId: claims.sid,
        userId: claims.sub,
      },
    );

    if (!hasSession) {
      throw accessTokenInvalidError();
    }

    const roles = await getAdminRolesForUser(
      getDb(c.env.ai_agent_local_auth),
      claims.sub,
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
    if (error instanceof Error && error.message === "Access token is invalid") {
      throw error;
    }
    throw accessTokenInvalidError();
  }

  await next();
});
