import type { Context } from "hono";
import type { ApiBindings } from "@/types";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getUserAgent(
  c: Context<{ Bindings: ApiBindings }>,
): string | null {
  return c.req.header("User-Agent") ?? null;
}

export function getIp(c: Context<{ Bindings: ApiBindings }>): string | null {
  return (
    c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? null
  );
}
