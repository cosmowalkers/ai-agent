import {
  CreateRoleRequestSchema,
  RoleListResponseSchema,
  buildSuccess,
} from "@repo/contracts";
import { Hono } from "hono";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { uuidv7 } from "uuidv7";
import { getDb } from "@/db/client";
import type { ApiBindings } from "@/types";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import {
  deleteRole,
  disableRole,
  findApplicationIdByCode,
  findRoleByApplicationAndCode,
  findRoleById,
  findRoleList,
  insertRole,
} from "@/modules/auth/repository";
import {
  protectedRoleError,
  roleConflictError,
  roleManagementForbiddenError,
  roleNotFoundError,
} from "@/modules/auth/errors";
import { isProtectedRole } from "@/modules/auth/role-policy";
import { createMeta } from "@/utils";

type RoleContext = Context<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>;

const roleRoute = new Hono<{
  Bindings: ApiBindings;
  Variables: AuthVariables;
}>();

roleRoute.use("*", requireAuth({ application: "admin" }));

function requireAdminOwner(c: RoleContext): void {
  if (!c.get("auth").roles.includes("admin_owner")) {
    throw roleManagementForbiddenError();
  }
}

async function readJson<T>(
  c: RoleContext,
  schema: {
    safeParse: (value: unknown) => {
      success: boolean;
      data?: T;
      error?: unknown;
    };
  },
): Promise<T> {
  const result = schema.safeParse(await c.req.json());
  if (!result.success || result.data === undefined) {
    throw new HTTPException(400, { message: "Invalid request body" });
  }
  return result.data;
}

async function readManagedRole(c: RoleContext) {
  const roleId = c.req.param("roleId");
  if (!roleId) {
    throw roleNotFoundError();
  }

  const role = await findRoleById(getDb(c.env.ai_agent_local_auth), roleId);
  if (!role || role.status === "deleted") {
    throw roleNotFoundError();
  }
  if (isProtectedRole(role.code)) {
    throw protectedRoleError();
  }
  return role;
}

roleRoute.get("/list", async (c) => {
  requireAdminOwner(c);
  const items = await findRoleList(getDb(c.env.ai_agent_local_auth));

  const response = RoleListResponseSchema.parse({
    items: items.map((role) => ({
      ...role,
      isProtected: isProtectedRole(role.code),
    })),
  });

  return c.json(buildSuccess(response, createMeta()));
});

roleRoute.post("/create", async (c) => {
  requireAdminOwner(c);
  const input = await readJson(c, CreateRoleRequestSchema);
  const db = getDb(c.env.ai_agent_local_auth);
  const applicationId = await findApplicationIdByCode(
    db,
    input.applicationCode,
  );

  if (!applicationId) {
    throw roleNotFoundError();
  }

  const existing = await findRoleByApplicationAndCode(
    db,
    applicationId,
    input.code,
  );
  if (existing) {
    throw roleConflictError();
  }

  try {
    await insertRole({
      db,
      id: uuidv7(),
      applicationId,
      code: input.code,
      name: input.name,
      nowMs: Date.now(),
    });
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      throw roleConflictError();
    }
    throw error;
  }

  return c.json(buildSuccess({ success: true as const }, createMeta()), 201);
});

roleRoute.post("/disable/:roleId", async (c) => {
  requireAdminOwner(c);
  const role = await readManagedRole(c);
  await disableRole({
    db: getDb(c.env.ai_agent_local_auth),
    roleId: role.id,
    nowMs: Date.now(),
  });
  return c.json(buildSuccess({ success: true as const }, createMeta()));
});

roleRoute.post("/delete/:roleId", async (c) => {
  requireAdminOwner(c);
  const role = await readManagedRole(c);
  await deleteRole({
    db: getDb(c.env.ai_agent_local_auth),
    roleId: role.id,
    nowMs: Date.now(),
  });
  return c.json(buildSuccess({ success: true as const }, createMeta()));
});

export default roleRoute;
