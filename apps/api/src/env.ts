import { z } from "zod";

const apiEnvSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive(),
  REFRESH_TOKEN_TTL_SEC: z.coerce.number().int().positive(),
  DEEPSEEK_API_KEY: z.string().min(1).optional(),
  DEEPSEEK_BASE_URL: z.string().url().optional(),
  DEEPSEEK_MODEL: z.string().min(1).optional(),
  CUSTOM_MODEL_ALLOWED_HOSTS: z.string().optional(),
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
    DEEPSEEK_API_KEY:
      (bindings as Record<string, unknown>).DEEPSEEK_API_KEY || undefined,
    DEEPSEEK_BASE_URL: (bindings as Record<string, unknown>).DEEPSEEK_BASE_URL,
    DEEPSEEK_MODEL: (bindings as Record<string, unknown>).DEEPSEEK_MODEL,
    CUSTOM_MODEL_ALLOWED_HOSTS: (bindings as Record<string, unknown>).CUSTOM_MODEL_ALLOWED_HOSTS,
  });
}
