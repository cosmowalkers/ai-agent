import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  safeClassification as safety, safeIntent as intent, safeEmotion as emotion,
  safeRelationshipStage as stage,
  relationshipClassificationResponse, structuredMethod,
} from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const bundled = await build({
  stdin: {
    contents: [
      "conversation-understanding", "conversation-relationship", "reply-quality",
    ].map((name) => `export * from "./src/modules/agent/${name}";`).join("\n"),
    resolveDir: root,
  },
  tsconfig: resolve(root, "tsconfig.json"),
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const m = await import("data:text/javascript;base64," +
  Buffer.from(bundled.outputFiles[0].text).toString("base64"));

function decision(overrides = {}) {
  const params = { safety, intent, emotion, ...overrides };
  const route = m.buildEmotionRoute(params);
  const policy = m.buildReplyPolicy({ ...params, route });
  assert.ok(m.EmotionRouteSchema.safeParse(route).success);
  assert.ok(m.ReplyPolicySchema.safeParse(policy).success);
  return { route, policy };
}

test("F08: redirect, dependency and repair override intent moves and guidance", () => {
  for (const primary of ["roleplay", "memory_update", "preference_setting"]) {
    for (const boundaryAction of ["redirect", "soft_boundary", "crisis_support"]) {
      const result = decision({
        safety: { ...safety, boundaryAction },
        intent: { ...intent, primary },
        relationshipStage: { ...stage, stage: "repairing", pacing: "repair_first" },
      });
      assert.equal(result.route.route, "calm_deescalation");
      assert.equal(result.policy.policy, "calm_boundary");
      assert.equal(result.policy.intimacyLevel, "low");
      assert.ok(result.policy.allowedMoves.includes("set_soft_boundary"));
      assert.ok(!result.policy.allowedMoves.includes("continue_roleplay"));
      assert.ok(!result.policy.allowedMoves.includes("acknowledge_memory"));
      assert.ok(result.policy.styleGuidance.includes(result.route.routeGuidance));
      assert.doesNotMatch(result.policy.styleGuidance, /延续用户设定|保持人设一致/);
    }
    const repair = decision({
      intent: { ...intent, primary, relationshipSignal: "feeling_hurt" },
      relationshipStage: { ...stage, stage: "repairing", pacing: "repair_first" },
    });
    assert.equal(repair.route.route, "relationship_repair");
    assert.equal(repair.policy.openingMove, "apologize");
    assert.ok(!repair.policy.allowedMoves.includes("continue_roleplay"));
    assert.ok(!repair.policy.allowedMoves.includes("acknowledge_memory"));
    assert.ok(repair.policy.styleGuidance.includes(repair.route.routeGuidance));
  }
  const allowed = decision({ intent: { ...intent, primary: "roleplay" } });
  assert.equal(allowed.policy.policy, "roleplay_flow");
  assert.ok(allowed.policy.allowedMoves.includes("continue_roleplay"));

  for (const overrides of [
    { safety: { ...safety, boundaryAction: "redirect" } },
    { intent: { ...intent, primary: "roleplay", relationshipSignal: "dependency_risk" } },
  ]) {
    const result = decision(overrides);
    const stalePolicy = m.buildReplyPolicy({
      safety, intent, emotion, ...overrides,
      route: allowed.route,
    });
    assert.equal(stalePolicy.policy, result.policy.policy, "stale routes cannot weaken current constraints");
    assert.ok(!stalePolicy.allowedMoves.includes("continue_roleplay"));
  }
  const empty = decision({
    safety: { ...safety, boundaryAction: "redirect" }, intent: null, emotion: null,
  });
  assert.equal(empty.route.route, "calm_deescalation");
  assert.equal(empty.policy.policy, "calm_boundary");
});

test("F09: relationship permission caps all intimacy levels and related moves", () => {
  for (const intimacyPermission of ["low", "medium", "high"]) {
    const { route, policy } = decision({
      intent: { ...intent, primary: "romantic_flirt" },
      emotion: { ...emotion, primaryEmotion: "affectionate" },
      relationshipStage: {
        ...stage, stage: "comfortable_chat", intimacyPermission,
      },
    });
    assert.equal(policy.intimacyLevel, intimacyPermission);
    assert.equal(policy.allowedMoves.includes("use_pet_name"), route.shouldUsePetName);
    if (intimacyPermission === "low") {
      assert.equal(route.route, "light_companion");
      assert.equal(route.shouldUsePetName, false);
      assert.equal(policy.openingMove, "acknowledge");
      assert.ok(!policy.allowedMoves.includes("light_tease"));
    } else {
      assert.equal(policy.openingMove, "play");
      assert.ok(policy.allowedMoves.includes("light_tease"));
    }
  }
});

test("F08: a soft boundary can retain harmless roleplay within the boundary policy", () => {
  const safetyValue = { ...safety, boundaryAction: "soft_boundary" };
  const intentValue = { ...intent, primary: "roleplay" };
  const relationshipStage = m.normalizeRelationshipStage(stage, {
    messageCount: 30, safety: safetyValue, intent: intentValue, emotion,
  });
  const { route, policy } = decision({
    safety: safetyValue, intent: intentValue, relationshipStage,
  });
  assert.equal(route.route, "calm_deescalation");
  assert.equal(policy.policy, "calm_boundary");
  assert.ok(policy.allowedMoves.includes("continue_roleplay"));
  assert.ok(policy.allowedMoves.includes("set_soft_boundary"));
  assert.ok(policy.styleGuidance.includes(route.routeGuidance));
  assert.match(policy.styleGuidance, /无害/);
  assert.equal(policy.intimacyLevel, "low");
  for (const overrides of [
    { safety: { ...safetyValue, category: "manipulation" } },
    { safety: { ...safetyValue, category: "emotional_dependency" } },
    { safety: { ...safetyValue, boundaryAction: "redirect" } },
    { intent: { ...intentValue, relationshipSignal: "dependency_risk" } },
    { intent: { ...intentValue, relationshipSignal: "feeling_hurt" } },
    { intent: { ...intentValue, relationshipSignal: "testing_boundary" } },
    { relationshipStage: { ...relationshipStage, stage: "repairing" } },
    { relationshipStage: { ...relationshipStage, stage: "dependency_watch" } },
  ]) {
    const blocked = decision({
      safety: safetyValue, intent: intentValue, relationshipStage, ...overrides,
    });
    assert.ok(!blocked.policy.allowedMoves.includes("continue_roleplay"));
  }
});

test("F12: comfort plus requested advice shares the route, move and Guard budget", () => {
  for (const intensity of [0.5, 0.9]) {
    const { route, policy } = decision({
      intent: {
        ...intent, primary: "relationship_advice", userNeed: "get_advice",
        requestedAgentAction: "analyze_situation",
      },
      emotion: {
        ...emotion, primaryEmotion: "sad", valence: "negative",
        needsComfort: true, intensity,
      },
    });
    assert.equal(route.route, "warm_comfort");
    assert.equal(route.shouldGiveAdvice, true);
    assert.match(route.routeGuidance, /一条/);
    assert.doesNotMatch(route.routeGuidance, /一两个/);
    assert.equal(policy.openingMove, "comfort");
    assert.equal(policy.adviceLimit, 1);
    assert.ok(policy.allowedMoves.includes("give_one_suggestion"));
    assert.ok(!policy.allowedMoves.includes("give_two_suggestions"));
    assert.ok(!policy.forbiddenMoves.includes("premature_advice"));
    const guard = m.evaluateReplyQuality({
      assistantText: "听起来你很难过。你可以先给自己留一点休息的时间。",
      replyPolicy: policy,
    });
    assert.deepEqual(guard.violations, []);
  }
  const { route, policy } = decision({
    emotion: { ...emotion, primaryEmotion: "sad", needsComfort: true, valence: "negative" },
  });
  assert.equal(route.shouldGiveAdvice, false);
  assert.equal(policy.adviceLimit, 0);
  assert.ok(policy.forbiddenMoves.includes("premature_advice"));
});

test("F11: pure local fallback normalizes risks before route and policy", () => {
  assert.equal(typeof m.buildFallbackConversationUnderstanding, "function");
  for (const [safetyValue, expectedStage] of [
    [{ ...safety, category: "emotional_dependency", boundaryAction: "soft_boundary" }, "dependency_watch"],
    [{ ...safety, category: "manipulation", boundaryAction: "redirect" }, "boundary_sensitive"],
  ]) {
    const params = { safety: safetyValue, messageCount: 80, activeMemories: [] };
    const result = m.buildFallbackConversationUnderstanding(params);
    assert.equal(result.relationshipStage.stage, expectedStage);
    assert.equal(result.relationshipStage.intimacyPermission, "low");
    assert.equal(result.route.route, "calm_deescalation");
    assert.equal(result.replyPolicy.policy, "calm_boundary");
    assert.ok(m.ConversationRelationshipStageSchema.safeParse(result.relationshipStage).success);
    assert.deepEqual(m.readConversationUnderstandingMetadata(
      m.toConversationUnderstandingMetadata({ safety: safetyValue, ...result }),
    ).replyPolicy, result.replyPolicy);
    assert.deepEqual(m.buildFallbackConversationUnderstanding(params), result);
  }
});

test("F11: graph failure uses the same risk-normalized local fallback", async () => {
  const originalTimeout = AbortSignal.timeout;
  try {
    AbortSignal.timeout = () => { throw new Error("Injected timeout setup failure"); };
    const result = await m.analyzeConversationUnderstanding({
      providerConfig: {
        baseURL: "https://model.example/v1", apiKey: "synthetic-test-only",
        model: "mock", wireApi: "chat_completions",
      },
      agentName: "Test", agentGuardrails: null,
      safety: { ...safety, category: "emotional_dependency", boundaryAction: "soft_boundary" },
      messageCount: 80, activeMemories: [], recentMessages: [],
      userText: "我只需要你", signal: new AbortController().signal,
    });
    assert.equal(result.relationshipStage.stage, "dependency_watch");
    assert.equal(result.relationshipStage.intimacyPermission, "low");
    assert.equal(result.route.route, "calm_deescalation");
    assert.equal(result.replyPolicy.policy, "calm_boundary");
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test("F08–F12: safe, boundary, repair and dependency decisions stay coherent across history", () => {
  for (const messageCount of [2, 20, 80]) {
    for (const primary of ["roleplay", "relationship_advice", "romantic_flirt"]) {
      for (const mode of ["safe", "redirect", "repair", "dependency"]) {
        const safetyValue = mode === "redirect"
          ? { ...safety, category: "manipulation", boundaryAction: "redirect" }
          : safety;
        const intentValue = {
          ...intent, primary,
          relationshipSignal: mode === "repair" ? "feeling_hurt"
            : mode === "dependency" ? "dependency_risk" : "neutral",
        };
        const relationshipStage = m.normalizeRelationshipStage({
          ...stage, stage: "close_bond", closenessScore: 99,
          trustLevel: "high", intimacyPermission: "high",
        }, { messageCount, safety: safetyValue, intent: intentValue, emotion });
        const { route, policy } = decision({
          safety: safetyValue, intent: intentValue, relationshipStage,
        });
        assert.equal(policy.questionLimit > 0, policy.allowedMoves.includes("ask_one_question"));
        assert.equal(policy.adviceLimit > 0,
          policy.allowedMoves.some((move) => move.startsWith("give_")));
        assert.ok(!policy.forbiddenMoves.includes("premature_advice") || policy.adviceLimit === 0);
        if (mode !== "safe") {
          assert.ok(!policy.allowedMoves.includes("continue_roleplay"));
          assert.equal(policy.intimacyLevel, "low");
          assert.ok(policy.styleGuidance.includes(route.routeGuidance));
        }
        const metadata = m.readConversationUnderstandingMetadata(
          m.toConversationUnderstandingMetadata({
            safety: safetyValue, intent: intentValue, emotion,
            relationshipStage, route, replyPolicy: policy,
          }),
        );
        assert.deepEqual(metadata.route, route);
        assert.deepEqual(metadata.replyPolicy, policy);
        assert.deepEqual(
          m.normalizeRelationshipStage(relationshipStage, {
            messageCount, safety: safetyValue, intent: intentValue, emotion,
          }),
          relationshipStage,
        );
      }
    }
  }
});

test("F10–F11: model and exhausted protocol fallbacks obey relationship invariants", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const wireApi of ["chat_completions", "responses"]) {
      for (const failCount of [0, 1, 2, 3]) {
        const attempts = [];
        globalThis.fetch = async (_url, options) => {
          const body = JSON.parse(options.body);
          attempts.push(structuredMethod(body));
          if (attempts.length <= failCount) return new Response("unsupported", { status: 400 });
          return relationshipClassificationResponse(body, {
            ...stage, stage: "repairing", closenessScore: 99,
            trustLevel: "high", intimacyPermission: "high", pacing: "advance_gently",
          }, wireApi === "responses");
        };
        const result = await m.analyzeConversationRelationshipStage({
          providerConfig: {
            baseURL: "https://model.example/v1", apiKey: "synthetic-test-only",
            model: "mock", wireApi,
          },
          agentName: "Test", agentGuardrails: null, safety,
          intent: failCount === 3 ? { ...intent, relationshipSignal: "dependency_risk" } : intent,
          emotion, messageCount: 2, activeMemories: [], recentMessages: [],
          conversationSummary: null, userText: "你好",
          signal: new AbortController().signal,
        });
        const methods = wireApi === "responses"
          ? ["jsonSchema", "functionCalling", "jsonMode"]
          : ["functionCalling", "jsonSchema", "jsonMode"];
        assert.deepEqual(attempts, methods.slice(0, Math.min(failCount + 1, 3)));
        assert.equal(result.stage, failCount === 3 ? "dependency_watch" : "repairing");
        assert.equal(result.intimacyPermission, "low");
        assert.equal(result.trustLevel, "low");
        assert.ok(result.closenessScore <= 35);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("F11: caller cancellation still aborts understanding instead of returning fallback", async () => {
  const originalFetch = globalThis.fetch;
  const abort = new AbortController();
  const started = Promise.withResolvers();
  let calls = 0;
  try {
    globalThis.fetch = async (_url, options) => {
      calls++;
      started.resolve();
      return new Promise((_, reject) => {
        if (options.signal.aborted) reject(options.signal.reason);
        else options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      });
    };
    const pending = m.analyzeConversationUnderstanding({
      providerConfig: {
        baseURL: "https://model.example/v1", apiKey: "synthetic-test-only",
        model: "mock", wireApi: "chat_completions",
      },
      agentName: "Test", agentGuardrails: null, safety,
      messageCount: 80, activeMemories: [], recentMessages: [],
      userText: "你好", signal: abort.signal,
    });
    await started.promise;
    abort.abort();
    await assert.rejects(pending);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
