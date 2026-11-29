import { Hono } from "hono";
import { buildSuccess } from "@repo/contracts";
import { getDb } from "@/db/client";
import { findUserProfile } from "@/modules/auth/repository";
import { accessTokenInvalidError } from "@/modules/auth/errors";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const userProfileRoute = new Hono<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>();

userProfileRoute.use("*", requireAuth({ application: ["admin", "web"] }));

userProfileRoute.get("/", async (c) => {
  const profile = await findUserProfile(
    getDb(c.env.ai_agent_local_auth),
    c.get("auth").userId,
  );

  if (!profile) {
    throw accessTokenInvalidError();
  }

  return c.json(buildSuccess(profile, createMeta()));
});

export default userProfileRoute;
