import { z } from "zod";

export const passwordLoginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  deviceName: z.string().trim().min(1).max(100).optional(),
});

export const authenticatedUserSchema = z.object({
  id: z.string(),
  displayName: z.string(),
});

export const accessTokenResponseSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: z.number().int(),
});

export const passwordLoginResponseSchema = accessTokenResponseSchema.extend({
  user: authenticatedUserSchema,
  session: z.object({
    id: z.string(),
    application: z.enum(["web", "admin"]),
  }),
});

export type PasswordLoginRequest = z.infer<typeof passwordLoginRequestSchema>;
export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;
export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;
export type PasswordLoginResponse = z.infer<typeof passwordLoginResponseSchema>;
