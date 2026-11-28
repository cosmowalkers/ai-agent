import { z } from "zod";

export const SystemHealthResponseSchema = z.object({
  service: z.literal("api"),
  env: z.enum(["development", "test", "production"]),
});

export type SystemHealthResponse = z.infer<typeof SystemHealthResponseSchema>;
