import { z } from "zod";

const apiEnvSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive(),
  REFRESH_TOKEN_TTL_SEC: z.coerce.number().int().positive(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function getApiEnv(bindings: Record<string, unknown> | unknown): ApiEnv {
  return apiEnvSchema.parse({
    APP_ENV: (bindings as Record<string, unknown>).APP_ENV,
    JWT_ACCESS_SECRET: (bindings as Record<string, unknown>).JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: (bindings as Record<string, unknown>)
      .JWT_REFRESH_SECRET,
    ACCESS_TOKEN_TTL_SEC: (bindings as Record<string, unknown>)
      .ACCESS_TOKEN_TTL_SEC,
    REFRESH_TOKEN_TTL_SEC: (bindings as Record<string, unknown>)
      .REFRESH_TOKEN_TTL_SEC,
  });
}
