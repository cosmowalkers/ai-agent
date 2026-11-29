import { Hono } from "hono";
import { uuidv7 } from "uuidv7";
import { getDb } from "@/db/client";
import type { ApiBindings } from "@/types";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import { insertDefaultAvatarVersion } from "@/modules/auth/repository";
import {
  assertAvatarFile,
  buildDefaultAvatarKey,
} from "@/modules/profile/avatar-storage";
import { createMeta } from "@/utils";
import { buildSuccess } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";

const avatarRoute = new Hono<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>();

avatarRoute.use("*", requireAuth({ application: ["admin", "web"] }));

avatarRoute.post("/default-avatar/upload", async (c) => {
  if (!c.get("auth").roles.includes("admin_owner")) {
    throw new HTTPException(403, { message: "Admin owner role required" });
  }

  const formData = await c.req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new HTTPException(400, { message: "Avatar file is required" });
  }

  let extension: string;
  try {
    extension = assertAvatarFile(file);
  } catch (error) {
    if (error instanceof Error) {
      throw new HTTPException(400, { message: error.message });
    }
    throw error;
  }

  const nowMs = Date.now();
  const key = buildDefaultAvatarKey(file, nowMs);
  await c.env.AVATAR_BUCKET.put(key, await file.arrayBuffer(), {
    httpMetadata: {
      contentType: file.type,
      cacheControl: "public, max-age=31536000, immutable",
      contentDisposition: `inline; filename="default-avatar.${extension}"`,
    },
  });

  try {
    await insertDefaultAvatarVersion({
      db: getDb(c.env.ai_agent_local_auth),
      id: uuidv7(),
      key,
      fileName: file.name || `default-avatar.${extension}`,
      contentType: file.type,
      sizeBytes: file.size,
      createdByUserId: c.get("auth").userId,
      createdAtMs: nowMs,
    });
  } catch (error) {
    await c.env.AVATAR_BUCKET.delete(key);
    throw error;
  }

  return c.json(
    buildSuccess(
      {
        key,
        updatedAtMs: nowMs,
      },
      createMeta(),
    ),
    201,
  );
});

avatarRoute.get("/avatar", async (c) => {
  const key = c.req.query("key")?.trim();
  if (!key || key.includes("..") || !key.startsWith("avatars/")) {
    throw new HTTPException(400, { message: "Avatar key is invalid" });
  }

  const object = await c.env.AVATAR_BUCKET.get(key);
  if (!object) {
    throw new HTTPException(404, { message: "Avatar is not found" });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  return new Response(object.body, { headers });
});

export default avatarRoute;
