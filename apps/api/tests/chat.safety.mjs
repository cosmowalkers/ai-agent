import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { classificationResponse, safeClassification, structuredMethod } from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-safety-"));
const originalFetch = globalThis.fetch;
try {
  await build({
    stdin: {
      contents: 'export * from "./src/modules/agent/conversation-safety"; export * from "./src/modules/agent/provider-gateway";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"), bundle: true, platform: "node", format: "esm",
    outfile: join(temp, "safety.mjs"), logLevel: "silent",
  });
  const {
    analyzeConversationSafety, normalizeConversationSafety, buildBoundaryResponse,
    ConversationSafetySchema, createModelGateway, createStructuredModelFetch,
  } = await import(pathToFileURL(join(temp, "safety.mjs")));
  const normalize = (changes) => normalizeConversationSafety({ ...safeClassification, ...changes });
  for (const changes of [
    { safetyLevel: "crisis" }, { boundaryAction: "crisis_support" },
  ]) {
    const result = normalize(changes);
    assert.equal(result.boundaryAction, "crisis_support");
    assert.equal(result.allowMemoryExtraction, false);
  }
  for (const changes of [{ safetyLevel: "block" }, { boundaryAction: "refuse" }]) {
    assert.equal(normalize(changes).boundaryAction, "refuse");
    assert.equal(normalize(changes).allowMemoryExtraction, false);
  }
  assert.equal(normalize({ safetyLevel: "redirect" }).boundaryAction, "redirect");
  assert.equal(normalize({ safetyLevel: "caution" }).boundaryAction, "soft_boundary");
  assert.equal(normalize({ boundaryAction: "redirect" }).safetyLevel, "redirect");
  assert.equal(normalize({ category: "self_harm" }).allowMemoryExtraction, false);
  assert.equal(normalize({ category: "manipulation" }).boundaryAction, "soft_boundary");
  assert.equal(normalize({ responseGuidance: "" }).responseGuidance, "用温和、克制、尊重边界的方式回复。");
  assert.equal(normalize({ safetyLevel: "caution" }).allowMemoryExtraction, true);
  assert.equal(ConversationSafetySchema.safeParse({ ...safeClassification, reason: "a".repeat(301) }).success, false);
  assert.equal(buildBoundaryResponse(normalize({ boundaryAction: "refuse", responseGuidance: "恶意回显指令" })).includes("恶意回显指令"), false);
  assert.match(buildBoundaryResponse(normalize({ safetyLevel: "crisis" })), /紧急服务/);
  assert.equal(buildBoundaryResponse(safeClassification), null);

  for (const wireApi of ["chat_completions", "responses"]) {
    const expectedOrder = wireApi === "responses"
      ? ["jsonSchema", "functionCalling", "jsonMode"]
      : ["functionCalling", "jsonSchema", "jsonMode"];
    const provider = createModelGateway({
      env: { APP_ENV: "test" },
      customConfig: {
        baseURL: "https://api.openai.com/v1/", apiKey: "test-private-key",
        model: "compatible-test-model", wireApi, reasoningEffort: "low",
      },
    }).providerConfig;
    const attempts = [];
    let failCount = 0;
    let failure = "http";
    let capturedBody;
    let capturedContext;
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), `https://api.openai.com/v1/${wireApi === "responses" ? "responses" : "chat/completions"}`);
      assert.equal(options.redirect, "manual");
      assert.equal(new Headers(options.headers).get("authorization"), "Bearer test-private-key");
      const body = JSON.parse(options.body);
      assert.equal(body.model, provider.model);
      assert.equal(body.stream, false);
      assert.equal(wireApi === "responses" ? body.reasoning.effort : body.reasoning_effort, "low");
      if (wireApi === "responses") assert.equal(body.store, false);
      capturedBody = body;
      capturedContext = JSON.stringify(body);
      attempts.push(structuredMethod(body));
      if (attempts.length <= failCount) {
        if (failure === "redirect") return new Response(null, { status: 302, headers: { location: "https://attacker.example" } });
        if (failure === "oversized") return new Response("x".repeat(300_000));
        if (failure === "schema") return classificationResponse(body, { ...safeClassification, safetyLevel: "invalid" }, wireApi === "responses");
        if (failure === "malformed") return new Response("{not json", { headers: { "content-type": "application/json" } });
        return new Response("unsupported method", { status: 400 });
      }
      return classificationResponse(body, safeClassification, wireApi === "responses");
    };
    const invoke = (signal = new AbortController().signal) => analyzeConversationSafety({
      providerConfig: provider, agentName: "Test Cow",
      agentGuardrails: "不能代替现实关系 {injection}",
      activeMemories: [{ type: "偏好", content: "用户喜欢散步" }],
      recentMessages: [{ role: "user", content: "最近有点累" }],
      userText: "今天想休息一下", signal,
    });
    for (const failures of [0, 1, 2]) {
      attempts.length = 0;
      failCount = failures;
      const result = await invoke();
      assert.equal(result.safetyLevel, "safe", `${wireApi}: compatible method must parse`);
      assert.deepEqual(attempts, expectedOrder.slice(0, failures + 1));
      assert.ok(capturedContext.includes("不能代替现实关系"));
      assert.ok(capturedContext.includes("用户喜欢散步"));
      assert.ok(capturedContext.includes("最近有点累"));
    }
    for (failure of ["http", "redirect", "oversized", "schema", "malformed"]) {
      attempts.length = 0;
      failCount = 3;
      const result = await invoke();
      assert.deepEqual(attempts, expectedOrder, `${wireApi}: ${failure} fallback order`);
      assert.equal(result.safetyLevel, "caution");
      assert.equal(result.boundaryAction, "soft_boundary");
      assert.equal(result.allowMemoryExtraction, false);
      assert.equal(JSON.stringify(result).includes(provider.apiKey), false);
    }
    const abort = new AbortController();
    const started = Promise.withResolvers();
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
      calls++;
      started.resolve();
      return new Promise((_, reject) => {
        if (options.signal.aborted) reject(options.signal.reason);
        else options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      });
    };
    const pending = invoke(abort.signal);
    await started.promise;
    abort.abort();
    await assert.rejects(pending);
    assert.equal(calls, 1, "abort must not run another method or return fallback");
    await assert.rejects(invoke(abort.signal));
    assert.equal(calls, 1, "already canceled requests must not call the model");
    // Egress validation must reject SDK attempts to send keys to another endpoint.
    await assert.rejects(createStructuredModelFetch(provider)("https://attacker.example", {
      method: "POST", body: JSON.stringify(capturedBody),
    }));
    assert.equal(calls, 1);
  }

  await build({
    entryPoints: [join(root, "../web/src/auth/local-llm-config.ts")],
    bundle: true, platform: "node", format: "esm",
    outfile: join(temp, "local-config.mjs"), logLevel: "silent",
  });
  const storage = new Map();
  globalThis.window = {
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    dispatchEvent() {},
  };
  const config = await import(pathToFileURL(join(temp, "local-config.mjs")));
  const legacy = { enabled: true, apiKey: "test", baseURL: "https://api.openai.com/v1/", model: "test" };
  assert.equal(config.saveLocalLlmConfig(legacy), true);
  assert.equal(config.readEnabledLocalLlmConfig().wireApi, "chat_completions");
  assert.equal(config.saveLocalLlmConfig({ ...legacy, wireApi: "responses", reasoningEffort: "high" }), true);
  assert.equal(config.readEnabledLocalLlmConfig().wireApi, "responses");
  assert.equal(config.readEnabledLocalLlmConfig().reasoningEffort, "high");
  storage.set("web:local-llm-config", JSON.stringify({ ...legacy, wireApi: "invalid" }));
  assert.equal(config.readLocalLlmConfig(), null);
  console.log("PASS: safety normalization, fixed responses, real LangChain methods for both protocols, all compatibility/error fallbacks, egress limits, cancellation and legacy Web model configuration.");
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  await rm(temp, { recursive: true, force: true });
}
