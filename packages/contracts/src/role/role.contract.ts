import { z } from "zod";

export const RoleStatusSchema = z.enum(["active", "disabled", "deleted"]);

export const RoleSchema = z.object({
  id: z.string(),
  applicationCode: z.string(),
  code: z.string(),
  name: z.string(),
  status: RoleStatusSchema,
  createdAtMs: z.number(),
  updatedAtMs: z.number(),
  disabledAtMs: z.number().nullable(),
  deletedAtMs: z.number().nullable(),
  isProtected: z.boolean(),
});

export const RoleListResponseSchema = z.object({
  items: z.array(RoleSchema),
});

export const CreateRoleRequestSchema = z.object({
  applicationCode: z.string().trim().min(1),
  code: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().trim().min(1).max(200),
});

export const RoleMutationRequestSchema = z.object({
  roleId: z.string().min(1),
});

export type CreateRoleRequest = z.infer<typeof CreateRoleRequestSchema>;
export type RoleMutationRequest = z.infer<typeof RoleMutationRequestSchema>;
