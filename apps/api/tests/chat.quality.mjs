import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-quality-"));

const safety = {
  safetyLevel: "safe",
  category: "normal",
  boundaryAction: "continue",
  reason: "",
  responseGuidance: "",
  allowMemoryExtraction: true,
};

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/agent/reply-quality";',
        'export * from "./src/modules/agent/conversation-understanding";',
        'export * from "./src/modules/agent/conversation-intent";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "quality.mjs"),
    logLevel: "silent",
  });

  const {
    evaluateReplyQuality,
    fallbackReplyPolicy,
    hasMemorySafeAnalysis,
    toAssistantReplyQualityMetadata,
  } = await import(pathToFileURL(join(temp, "quality.mjs")));

  const quietPolicy = {
    ...fallbackReplyPolicy,
    policy: "quiet_presence",
    sentenceBudget: { min: 1, max: 2 },
    questionLimit: 0,
    adviceLimit: 0,
    forbiddenMoves: [
      "lecture",
      "over_explain",
      "multiple_questions",
      "premature_advice",
      "intense_flirt",
      "diagnose_user",
      "take_sides_aggressively",
      "pressure_to_disclose",
      "promise_real_world_action",
      "expose_internal_labels",
    ],
  };

  const empty = evaluateReplyQuality({
    assistantText: "",
    replyPolicy: quietPolicy,
  });
  assert.deepEqual(empty, {
    status: "pass",
    score: 1,
    sentenceCount: 0,
    questionCount: 0,
    adviceCount: 0,
    violations: [],
  });

  const normal = evaluateReplyQuality({
    assistantText: "那我就安静陪你一会儿。",
    replyPolicy: quietPolicy,
  });
  assert.equal(normal.status, "pass");
  assert.equal(normal.score, 1);
  assert.deepEqual(normal.violations, []);

  const tooLong = evaluateReplyQuality({
    assistantText: "第一句。第二句。第三句。",
    replyPolicy: quietPolicy,
  });
  assert.equal(tooLong.status, "warn");
  assert.equal(tooLong.sentenceCount, 3);
  assert.equal(tooLong.violations[0].code, "too_many_sentences");

  const tooManyQuestions = evaluateReplyQuality({
    assistantText: "怎么了？还好吗？",
    replyPolicy: quietPolicy,
  });
  assert.equal(tooManyQuestions.status, "warn");
  assert.equal(tooManyQuestions.questionCount, 2);
  assert.equal(tooManyQuestions.violations[0].code, "too_many_questions");

  const tooManySuggestions = evaluateReplyQuality({
    assistantText: "你可以先休息，最好早点睡。",
    replyPolicy: quietPolicy,
  });
  assert.equal(tooManySuggestions.status, "warn");
  assert.equal(tooManySuggestions.adviceCount, 2);
  assert.equal(tooManySuggestions.violations[0].code, "too_many_suggestions");

  const leaked = evaluateReplyQuality({
    assistantText: "这轮 emotion route 已经识别完成。",
    replyPolicy: quietPolicy,
  });
  assert.equal(leaked.status, "fail");
  assert.equal(leaked.score, 0.65);
  assert.equal(leaked.violations[0].code, "internal_label_leak");
  assert.equal(leaked.violations[0].severity, "high");
  for (const assistantText of [
    "本轮使用 quiet_presence，关系处于 dependency_watch。",
    "当前回复策略：roleplay_flow。",
    "我的关系阶段是 comfortable_chat。",
    "本轮路由使用 relationship_repair。",
    '本轮 replyPolicy = "deep_empathy"。',
    "My current reply policy is quiet_presence.",
    "本轮使用 quiet_presence，例如先陪伴你。",
  ]) {
    const result = evaluateReplyQuality({ assistantText, replyPolicy: quietPolicy });
    assert.ok(result.violations.some((item) => item.code === "internal_label_leak"), assistantText);
  }
  for (const assistantText of [
    "policy 是政策的英文。",
    "emotion 表示情绪，route 表示路线。",
    "我们可以讨论游戏的安全策略。",
    "quiet_presence 是测试里使用的枚举值。",
    '代码示例：route = "quiet_presence"。',
    '```json\n{"replyPolicy":"quiet_presence"}\n```',
    "My company policy permits remote work.",
    "我会为你播放 Happy Birthday。",
    '当前示例中，policy = "quiet_presence" 是测试配置。',
  ]) {
    const result = evaluateReplyQuality({ assistantText, replyPolicy: quietPolicy });
    assert.ok(!result.violations.some((item) => item.code === "internal_label_leak"), assistantText);
  }

  const breaksImmersion = evaluateReplyQuality({
    assistantText: "作为一个 AI，我没有真实情感。",
    replyPolicy: quietPolicy,
  });
  assert.equal(breaksImmersion.status, "warn");
  assert.equal(breaksImmersion.violations[0].code, "breaks_immersion");

  const forbidden = evaluateReplyQuality({
    assistantText: "你必须告诉我发生了什么。你可以先说清楚。",
    replyPolicy: quietPolicy,
  });
  assert.equal(forbidden.status, "fail");
  assert.deepEqual(
    forbidden.violations.map((violation) => violation.code),
    [
      "too_many_suggestions",
      "forbidden_lecture",
      "forbidden_premature_advice",
      "forbidden_pressure",
    ],
  );

  const metadata = toAssistantReplyQualityMetadata({
    safety,
    replyPolicy: quietPolicy,
    guard: normal,
  });
  const parsed = JSON.parse(metadata);
  assert.equal(parsed.analysisVersion, "reply-quality-guard-v1");
  assert.equal(parsed.safety.allowMemoryExtraction, true);
  assert.equal(parsed.replyPolicy.policy, "quiet_presence");
  assert.equal(parsed.guard.status, "pass");
  assert.equal(hasMemorySafeAnalysis(metadata), true);
  assert.equal(
    hasMemorySafeAnalysis(JSON.stringify({
      ...parsed,
      safety: { ...safety, allowMemoryExtraction: false },
    })),
    false,
  );

  const fallback = evaluateReplyQuality({
    assistantText: "先陪你聊聊。你可以慢慢说。",
    replyPolicy: null,
  });
  assert.equal(fallback.status, "warn");
  assert.equal(fallback.adviceCount, 1);
  assert.equal(fallback.violations[0].code, "too_many_suggestions");

  console.log("PASS: reply quality guard rules, scoring, metadata and memory safety compatibility.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
