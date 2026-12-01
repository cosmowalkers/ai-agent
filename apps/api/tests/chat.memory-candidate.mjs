import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  memoryCandidateClassificationResponse,
  memoryExtractionResponse,
  safeMemoryCandidate,
  structuredMethod,
} from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-memory-candidate-"));
const originalFetch = globalThis.fetch;

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/agent/memory-candidate";',
        'export { extractAgentMemoriesWithLangChain } from "./src/modules/agent/memory";',
        'export * from "./src/modules/agent/provider-gateway";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "memory-candidate.mjs"),
    logLevel: "silent",
  });

  const {
    AgentMemoryCandidateSchema,
    buildFallbackMemoryCandidate,
    judgeAgentMemoryCandidateWithLangChain,
    normalizeMemoryCandidate,
    shouldSkipMemoryCandidateFast,
    extractAgentMemoriesWithLangChain,
    createModelGateway,
  } = await import(pathToFileURL(join(temp, "memory-candidate.mjs")));

  const baseParams = {
    userText: "以后不要叫我宝宝，我更喜欢被叫名字。",
    assistantText: "好，我记住了。",
    existingMemories: [],
  };

  assert.equal(
    AgentMemoryCandidateSchema.safeParse(safeMemoryCandidate).success,
    true,
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "",
    })?.category,
    "unclear",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "哈哈",
    })?.category,
    "small_talk",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "晚安",
    })?.category,
    "small_talk",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "我的 API key 是 secret-123",
    })?.category,
    "unsafe",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "我喜欢逛小书店。",
      existingMemories: [{ type: "偏好", content: "我喜欢逛小书店。" }],
    })?.category,
    "duplicate",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast(baseParams),
    null,
    "a stable preference should reach semantic judgement",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "不要昵称",
    }),
    null,
    "short messages with explicit boundary signals are not rejected as small talk",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "不要记住，我喜欢喝咖啡。",
    }).category,
    "unsafe",
    "a request not to remember overrides memory signals",
  );
  assert.equal(
    shouldSkipMemoryCandidateFast({
      ...baseParams,
      userText: "密码",
    }).category,
    "unsafe",
    "sensitive words take priority over short message detection",
  );

  const fallbackBoundary = buildFallbackMemoryCandidate(baseParams);
  assert.equal(fallbackBoundary.shouldExtract, false);
  assert.equal(fallbackBoundary.category, "unclear");

  const fallbackSmallTalk = buildFallbackMemoryCandidate({
    ...baseParams,
    userText: "今天有点累",
  });
  assert.equal(fallbackSmallTalk.shouldExtract, false);
  assert.equal(fallbackSmallTalk.category, "small_talk");

  const normalizedTemporary = normalizeMemoryCandidate({
    ...safeMemoryCandidate,
    shouldExtract: true,
    category: "temporary_emotion",
    stability: "temporary",
    importance: 5,
  });
  assert.equal(normalizedTemporary.shouldExtract, false);
  for (const category of [
    "small_talk",
    "temporary_emotion",
    "assistant_generated",
    "duplicate",
    "unsafe",
  ]) {
    assert.equal(
      normalizeMemoryCandidate({
        ...safeMemoryCandidate,
        category,
      }).shouldExtract,
      false,
      `blocked category: ${category}`,
    );
  }
  for (const correction of [
    { confidence: 0.54, importance: 3 },
    { importance: 0 },
    { stability: "temporary" },
  ]) {
    assert.equal(
      normalizeMemoryCandidate({
        ...safeMemoryCandidate,
        ...correction,
      }).shouldExtract,
      false,
    );
  }
  assert.equal(
    normalizeMemoryCandidate({
      ...safeMemoryCandidate,
      confidence: 0.54,
      importance: 4,
    }).shouldExtract,
    true,
    "high importance retains the specified low-confidence exception",
  );
  assert.deepEqual(
    normalizeMemoryCandidate({
      ...safeMemoryCandidate,
      candidateFacts: [" 我喜欢茶 ", "我喜欢茶", ""],
    }).candidateFacts,
    ["我喜欢茶"],
  );

  const env = {
    APP_ENV: "test",
    DEEPSEEK_API_KEY: "test",
    DEEPSEEK_BASE_URL: "https://api.openai.com/v1",
  };
  for (const wireApi of ["chat_completions", "responses"]) {
    const providerConfig = createModelGateway({
      env,
      customConfig: {
        apiKey: "test",
        baseURL: "https://api.openai.com/v1",
        model: "test-model",
        wireApi,
      },
    }).providerConfig;
    const expectedMethods =
      wireApi === "responses"
        ? ["jsonSchema", "functionCalling", "jsonMode"]
        : ["functionCalling", "jsonSchema", "jsonMode"];
    let attempts = [];
    let failures = 0;
    let malformed = false;
    let candidate = safeMemoryCandidate;
    let capturedBody;
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      capturedBody = body;
      attempts.push(structuredMethod(body));
      if (attempts.length <= failures) {
        if (malformed)
          return memoryCandidateClassificationResponse(
            body,
            { ...candidate, confidence: "invalid" },
            wireApi === "responses",
          );
        return new Response("unsupported method", { status: 400 });
      }
      return memoryCandidateClassificationResponse(
        body,
        candidate,
        wireApi === "responses",
      );
    };
    const params = {
      providerConfig,
      agentName: "Test Cow",
      existingMemories: [
        { type: "偏好", content: "用户喜欢散步", importance: 3 },
      ],
      conversationSummary: "用户在说明长期偏好。",
      userText: baseParams.userText,
      assistantText: baseParams.assistantText,
      signal: new AbortController().signal,
    };
    for (malformed of [false, true]) {
      for (failures of [0, 1, 2, 3]) {
        attempts = [];
        const result = await judgeAgentMemoryCandidateWithLangChain(params);
        assert.equal(result.shouldExtract, failures < 3, wireApi);
        assert.equal(
          result.category,
          failures === 3 ? "unclear" : "preference",
          wireApi,
        );
        assert.deepEqual(
          attempts,
          expectedMethods.slice(0, Math.min(failures + 1, 3)),
        );
      }
    }
    assert.match(JSON.stringify(capturedBody), /用户喜欢散步/);
    assert.match(JSON.stringify(capturedBody), /用户在说明长期偏好/);
    failures = 0;
    candidate = { ...safeMemoryCandidate, category: "assistant_generated" };
    assert.equal(
      (await judgeAgentMemoryCandidateWithLangChain(params)).shouldExtract,
      false,
    );

    let extractionAttempts = [];
    let extractionFailures = 0;
    let extractionResult = {
      memories: [
        { type: "边界", content: baseParams.userText, importance: 5 },
        { type: "偏好", content: "用户喜欢猫", importance: 3 },
        { type: "边界", content: baseParams.userText, importance: 4 },
      ],
    };
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      extractionAttempts.push(structuredMethod(body));
      assert.match(JSON.stringify(body), /本轮记忆候选判断/);
      assert.match(JSON.stringify(body), /候选事实/);
      if (extractionAttempts.length <= extractionFailures) {
        return new Response("unsupported method", { status: 400 });
      }
      return memoryExtractionResponse(
        body,
        extractionResult,
        wireApi === "responses",
      );
    };
    const extractionParams = {
      ...params,
      memoryCandidate: { ...safeMemoryCandidate, category: "boundary" },
    };
    for (extractionFailures of [0, 1, 2]) {
      extractionAttempts = [];
      const memories =
        await extractAgentMemoriesWithLangChain(extractionParams);
      assert.deepEqual(
        memories,
        [
          {
            type: "边界",
            content: baseParams.userText,
            importance: 5,
          },
        ],
        "only grounded, unique user assertions can be extracted",
      );
      assert.deepEqual(
        extractionAttempts,
        expectedMethods.slice(0, extractionFailures + 1),
      );
    }
    extractionAttempts = [];
    extractionFailures = 3;
    assert.deepEqual(
      await extractAgentMemoriesWithLangChain(extractionParams),
      [],
      "unavailable semantic extraction never saves keyword guesses",
    );
    assert.deepEqual(
      extractionAttempts,
      expectedMethods,
      "extractor fails closed after all methods fail",
    );
    extractionAttempts = [];
    extractionFailures = 0;
    extractionResult = { memories: [] };
    assert.deepEqual(
      await extractAgentMemoriesWithLangChain(extractionParams),
      [],
      "valid empty extraction does not fall back to storing facts",
    );
    extractionAttempts = [];
    assert.deepEqual(
      await extractAgentMemoriesWithLangChain({
        ...extractionParams,
        memoryCandidate: { ...fallbackBoundary, shouldExtract: false },
      }),
      [],
    );
    assert.deepEqual(
      extractionAttempts,
      [],
      "non-candidates never call the extractor",
    );

    const abort = new AbortController();
    const started = Promise.withResolvers();
    let abortCalls = 0;
    globalThis.fetch = async (_url, options) => {
      abortCalls++;
      started.resolve();
      return new Promise((_, reject) => {
        if (options.signal.aborted) reject(options.signal.reason);
        else
          options.signal.addEventListener(
            "abort",
            () => reject(options.signal.reason),
            { once: true },
          );
      });
    };
    const pending = judgeAgentMemoryCandidateWithLangChain({
      ...params,
      signal: abort.signal,
    });
    await started.promise;
    abort.abort();
    await assert.rejects(pending);
    assert.equal(
      abortCalls,
      1,
      "cancellation does not retry or apply keyword fallback",
    );
  }

  let failedCalls = 0;
  globalThis.fetch = async () => {
    failedCalls++;
    throw new Error("provider unavailable");
  };
  const fallbackAfterFailure = await judgeAgentMemoryCandidateWithLangChain({
    providerConfig: {
      apiKey: "test",
      baseURL: "https://api.openai.com/v1",
      model: "test-model",
      wireApi: "chat_completions",
    },
    agentName: "Test Cow",
    existingMemories: [],
    conversationSummary: null,
    userText: baseParams.userText,
    assistantText: baseParams.assistantText,
    signal: new AbortController().signal,
  });
  assert.equal(fallbackAfterFailure.shouldExtract, false);
  assert.equal(fallbackAfterFailure.category, "unclear");
  assert.equal(failedCalls, 3, "all structured output methods are attempted");
  let fastCalls = 0;
  globalThis.fetch = async () => {
    fastCalls++;
    throw new Error("fast rejects must not call the provider");
  };
  await judgeAgentMemoryCandidateWithLangChain({
    providerConfig: {
      apiKey: "test",
      baseURL: "https://api.openai.com/v1",
      model: "test-model",
      wireApi: "chat_completions",
    },
    ...baseParams,
    userText: "晚安",
    agentName: "Test Cow",
    conversationSummary: null,
    signal: new AbortController().signal,
  });
  assert.equal(fastCalls, 0);

  console.log(
    "PASS: memory candidate fast rejects, normalization, structured judgement and fallback.",
  );
} finally {
  globalThis.fetch = originalFetch;
  await rm(temp, { recursive: true, force: true });
}
