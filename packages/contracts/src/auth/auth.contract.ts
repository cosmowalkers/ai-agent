import { z } from "zod";

export const passwordLoginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  deviceName: z.string().trim().min(1).max(100).optional(),
});

export const AdminPasswordLoginRequestSchema = passwordLoginRequestSchema;
export const AdminTokenRefreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export const AdminLogoutRequestSchema = z.object({
  refreshToken: z.string().min(1),
});

export const WebPasswordLoginRequestSchema = passwordLoginRequestSchema;
export const WebTokenRefreshRequestSchema = z.object({});
export const WebLogoutRequestSchema = z.object({});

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

export const adminPasswordLoginResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresInSec: z.number().int(),
  refreshExpiresInSec: z.number().int(),
  session: z.object({
    sessionId: z.string(),
    userId: z.string(),
    app: z.literal("admin"),
    roles: z.array(z.string()),
    expiresAtMs: z.number().int(),
  }),
});

export const adminTokenRefreshRequestSchema = AdminTokenRefreshRequestSchema;

export const adminTokenRefreshResponseSchema = adminPasswordLoginResponseSchema;

export const adminLogoutRequestSchema = AdminLogoutRequestSchema;

const webSessionSchema = z.object({
  sessionId: z.string(),
  userId: z.string(),
  app: z.literal("web"),
  roles: z.array(z.string()),
  expiresAtMs: z.number().int(),
});

export const webPasswordLoginResponseSchema = z.object({
  tokenType: z.literal("Bearer"),
  expiresInSec: z.number().int(),
  refreshExpiresInSec: z.number().int(),
  session: webSessionSchema,
});

export const webClientAuthResponseSchema = webPasswordLoginResponseSchema;
export const webTokenRefreshResponseSchema = webPasswordLoginResponseSchema;

export type PasswordLoginRequest = z.infer<typeof passwordLoginRequestSchema>;
export type AdminPasswordLoginRequest = PasswordLoginRequest;
export type AdminTokenRefreshRequest = z.infer<
  typeof adminTokenRefreshRequestSchema
>;
export type AdminLogoutRequest = z.infer<typeof adminLogoutRequestSchema>;
export type WebPasswordLoginRequest = z.infer<
  typeof WebPasswordLoginRequestSchema
>;
export type WebTokenRefreshRequest = z.infer<
  typeof WebTokenRefreshRequestSchema
>;
export type WebLogoutRequest = z.infer<typeof WebLogoutRequestSchema>;
export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;
export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;
export type PasswordLoginResponse = z.infer<typeof passwordLoginResponseSchema>;
export type AdminPasswordLoginResponse = z.infer<
  typeof adminPasswordLoginResponseSchema
>;
export type AdminTokenRefreshResponse = z.infer<
  typeof adminTokenRefreshResponseSchema
>;
export type WebPasswordLoginResponse = z.infer<
  typeof webPasswordLoginResponseSchema
>;
export type WebTokenRefreshResponse = z.infer<
  typeof webTokenRefreshResponseSchema
>;
export type WebClientAuthResponse = z.infer<
  typeof webClientAuthResponseSchema
>;
