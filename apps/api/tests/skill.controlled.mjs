import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-controlled-"));

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/skill/tool-registry";',
        'export * from "./src/modules/skill/background-registry";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "controlled.mjs"),
    logLevel: "silent",
  });
  const { selectTool, getBackgroundDefinition } = await import(
    pathToFileURL(join(temp, "controlled.mjs")),
  );
  assert.equal(selectTool({
    text: "你还记得我喜欢什么吗",
    scope: "single_chat",
  })?.definition.manifest.id, "memory-recall");
  assert.equal(selectTool({
    text: "/memory-recall 我之前说过什么",
    scope: "single_chat",
  })?.trigger, "explicit");
  for (const text of ["查看当前的长期记忆", "请查看长期记忆", "列出所有记忆", "你记住了什么"]) {
    assert.equal(selectTool({ text, scope: "single_chat" })?.definition.manifest.id, "memory-recall", text);
  }
  assert.equal(selectTool({
    text: "你还记得我喜欢什么吗",
    scope: "group_chat",
  }), null);
  assert.equal(selectTool({
    text: "今天午饭吃了面",
    scope: "single_chat",
  }), null);
  const definition = getBackgroundDefinition("goal-check-in-reminder", "1.0.0");
  assert.ok(definition);
  assert.deepEqual(
    definition.payloadSchema.safeParse({
      agentId: "agent",
      agentName: "周野",
      conversationId: "conversation",
      note: "看看英语学习进展",
    }).success,
    true,
  );
  assert.deepEqual(
    definition.payloadSchema.safeParse({
      agentName: "周野",
      conversationId: "conversation",
      note: "",
    }).success,
    false,
  );
  console.log("PASS: controlled Tool and Background selectors enforce scope, trigger and payload boundaries.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
