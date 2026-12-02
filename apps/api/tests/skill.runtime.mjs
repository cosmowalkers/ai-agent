import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-runtime-"));

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/skill/errors";',
        'export * from "./src/modules/skill/executor";',
        'export * from "./src/modules/skill/policy-gate";',
        'export * from "./src/modules/skill/runners";',
        'export * from "./src/modules/skill/release";',
        'export * from "./src/modules/skill/types";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "runtime.mjs"),
    logLevel: "silent",
  });
  const {
    executeSkill,
    checkSkillPolicy,
    SkillExecutionError,
    SkillManifestSchema,
    validateSkillRelease,
    isSemanticVersion,
  } = await import(pathToFileURL(join(temp, "runtime.mjs")));

  const manifest = SkillManifestSchema.parse({
    id: "decision-clarification",
    version: "1.0.0",
    name: "决策澄清",
    description: "帮助用户梳理选择",
    kind: "prompt",
    scopes: ["single_chat"],
    triggerExamples: ["怎么选"],
    priority: 80,
    enabledByDefault: true,
    resources: { instructions: "builtin:decision-clarification" },
    session: { supported: true, ttlSeconds: 60 },
  });
  const candidate = {
    definition: {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description,
      kind: "prompt",
      owner: "system",
      status: "published",
      currentVersion: manifest.version,
    },
    version: {
      skillId: manifest.id,
      version: manifest.version,
      manifest,
      contentDigest: "test",
      runtimeEntry: "builtin:decision-clarification",
      releasedAtMs: 0,
    },
    binding: {
      skillId: manifest.id,
      skillVersion: manifest.version,
      scopeType: "system",
      scopeId: null,
      enabled: true,
      priorityOverride: null,
      config: {},
    },
    priority: 80,
  };
  const safety = {
    safetyLevel: "safe",
    category: "normal",
    boundaryAction: "continue",
    reason: "",
    responseGuidance: "",
    allowMemoryExtraction: true,
  };
  const context = {
    userId: "user",
    conversationId: "conversation",
    scope: "single_chat",
    agentIds: ["agent"],
    userText: "两个工作机会我都喜欢，不知道怎么选",
    safety,
    understanding: {},
    memories: [],
    signal: new AbortController().signal,
  };

  const result = await executeSkill({ candidate, context });
  assert.equal(result.completionStatus, "waiting_user");
  assert.match(result.systemInstructions[0], /决策澄清/u);
  assert.equal(checkSkillPolicy(candidate, {
    userId: "user",
    agentId: "agent",
    conversationId: "conversation",
    userText: context.userText,
    safety,
    scope: "single_chat",
  }).allowed, true);
  assert.equal(isSemanticVersion("1.2.3"), true);
  assert.equal(isSemanticVersion("1.2"), false);
  assert.deepEqual(
    validateSkillRelease({
      definitionId: manifest.id,
      currentVersion: manifest.version,
      manifest: { ...manifest, version: "1.1.0" },
      checks: {
        triggerEvaluationPassed: true,
        executionEvaluationPassed: true,
        safetyRegressionPassed: false,
        canaryPassed: true,
      },
    }),
    {
      allowed: false,
      stage: "execution_evaluated",
      errors: ["安全回归未通过。"],
    },
  );
  assert.deepEqual(
    validateSkillRelease({
      definitionId: manifest.id,
      currentVersion: manifest.version,
      manifest: { ...manifest, version: "1.1.0" },
      checks: {
        triggerEvaluationPassed: true,
        executionEvaluationPassed: true,
        safetyRegressionPassed: true,
        canaryPassed: true,
      },
    }),
    { allowed: true, stage: "published" },
  );

  const nonL0 = {
    ...candidate,
    version: {
      ...candidate.version,
      manifest: { ...manifest, riskLevel: "L1" },
    },
  };
  assert.equal(checkSkillPolicy(nonL0, {
    userId: "user",
    agentId: "agent",
    conversationId: "conversation",
    userText: context.userText,
    safety,
    scope: "single_chat",
  }).allowed, false);

  const mismatched = {
    ...candidate,
    version: {
      ...candidate.version,
      manifest: { ...manifest, version: "2.0.0" },
    },
  };
  await assert.rejects(
    executeSkill({ candidate: mismatched, context }),
    (error) =>
      error instanceof SkillExecutionError &&
      error.code === "SKILL_VERSION_INVALID",
  );

  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    executeSkill({
      candidate,
      context: { ...context, signal: abort.signal },
    }),
    (error) =>
      error instanceof SkillExecutionError &&
      error.code === "SKILL_ABORTED",
  );
  console.log("PASS: Skill executor dispatches Prompt Skills, validates fixed versions and blocks elevated risk.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
