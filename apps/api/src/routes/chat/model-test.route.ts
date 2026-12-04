import { zValidator } from "@hono/zod-validator";
import { ChatLlmConfigSchema, buildSuccess } from "@repo/contracts";
import { Hono } from "hono";
import { getApiEnv } from "@/env";
import { requireAuth, type AuthVariables } from "@/middleware/require-auth";
import { createModelGateway } from "@/modules/agent/provider-gateway";
import type { ApiBindings } from "@/types";
import { createMeta } from "@/utils";

const route = new Hono<{ Bindings: ApiBindings; Variables: AuthVariables }>();
route.use("*", requireAuth({ application: "web" }));

route.post("/", zValidator("json", ChatLlmConfigSchema), async (c) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new DOMException("Model connection test timeout", "TimeoutError"));
  }, 12_000);
  const disconnect = () => controller.abort();
  c.req.raw.signal.addEventListener("abort", disconnect, { once: true });

  try {
    const config = c.req.valid("json");
    const gateway = createModelGateway({
      customConfig: config,
      env: getApiEnv(c.env),
    });
    const response = await gateway.streamChat({
      messages: [{ role: "user", content: "Reply with OK." }],
      signal: controller.signal,
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Model response body is unavailable");
    try {
      const first = await reader.read();
      if (first.done || !first.value?.byteLength) {
        throw new Error("Model returned an empty response");
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    return c.json(buildSuccess({
      connected: true,
      providerName: config.providerName ?? "自定义服务",
      model: config.model,
    }, createMeta()));
  } finally {
    clearTimeout(timeout);
    c.req.raw.signal.removeEventListener("abort", disconnect);
    controller.abort();
  }
});

export default route;
