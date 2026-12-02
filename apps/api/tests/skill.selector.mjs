import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-selector-"));

try {
  await build({
    stdin: {
      contents: 'export * from "./src/modules/skill/selector";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "selector.mjs"),
    logLevel: "silent",
  });
  const { selectPrimarySkill } = await import(
    pathToFileURL(join(temp, "selector.mjs")),
  );
  const candidate = {
    definition: {
      id: "decision-clarification",
      name: "决策澄清",
      description: "帮助梳理选择",
      kind: "prompt",
      owner: "system",
      status: "published",
      currentVersion: "1.0.0",
    },
    version: {
      skillId: "decision-clarification",
      version: "1.0.0",
      manifest: {
        id: "decision-clarification",
        version: "1.0.0",
        name: "决策澄清",
        description: "帮助梳理选择",
        kind: "prompt",
        scopes: ["single_chat"],
        triggerExamples: ["怎么选"],
        priority: 80,
        enabledByDefault: true,
      },
      contentDigest: "test",
      runtimeEntry: "builtin:test",
      releasedAtMs: 0,
    },
    binding: {
      skillId: "decision-clarification",
      skillVersion: "1.0.0",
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
  const selected = selectPrimarySkill([candidate], {
    userId: "u",
    agentId: "a",
    conversationId: "c",
    userText: "两个工作机会我都喜欢，不知道怎么选",
    intent: null,
    safety,
  });
  assert.equal(selected?.candidate.definition.id, "decision-clarification");
  assert.equal(selected?.trigger, "rule");
  assert.equal(
    selectPrimarySkill([candidate], {
      userId: "u",
      agentId: "a",
      conversationId: "c",
      userText: "帮我做普通聊天",
      intent: null,
      safety,
    }),
    null,
  );
  assert.equal(
    selectPrimarySkill([candidate], {
      userId: "u",
      agentId: "a",
      conversationId: "c",
      userText: "两个工作机会我都喜欢，不知道怎么选",
      intent: null,
      safety: { ...safety, boundaryAction: "refuse", category: "manipulation" },
    }),
    null,
  );
  const explicit = selectPrimarySkill([candidate], {
    userId: "u",
    agentId: "a",
    conversationId: "c",
    userText: "/skill decision-clarification 随便看看",
    intent: null,
    safety: { ...safety, boundaryAction: "continue" },
  });
  assert.equal(explicit?.trigger, "explicit");
  console.log("PASS: Skill selector uses explicit selection, deterministic rules and safety precedence.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
