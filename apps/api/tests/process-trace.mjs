import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "process-trace-"));
const originalNow = Date.now;

try {
  await build({
    stdin: {
      contents: 'export * from "./src/modules/agent/process-trace"; export { ConversationProcessEnumValues } from "@repo/contracts";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "process-trace.mjs"),
    logLevel: "silent",
  });
  const { createProcessTrace, processField, ConversationProcessEnumValues } = await import(
    pathToFileURL(join(temp, "process-trace.mjs")),
  );
  const events = [];
  const trace = createProcessTrace({
    turnId: "trace-test",
    writer: { write: (part) => events.push(part.data) },
  });

  let now = 1_000;
  Date.now = () => now;
  trace.start("intent", "开始意图识别");
  now = 1_120;
  trace.complete("intent", "识别完成");
  now = 5_000;
  trace.complete("intent", "补充结构化详情", {
    fields: [{
      key: "primary",
      label: "主意图",
      value: "casual_chat",
    }],
  });

  const completed = events.at(-1);
  assert.equal(completed.status, "completed");
  assert.equal(completed.completedAtMs, 1_120);
  assert.equal(completed.durationMs, 120);
  assert.equal(completed.details.fields[0].key, "primary");
  assert.equal(processField("primary", "主意图", "future_internal_label").value, null);
  assert.equal(processField("secondaryEmotions", "次要情绪", ["future_internal_label"]).value.length, 0);
  for (const [key, values] of Object.entries(ConversationProcessEnumValues)) {
    for (const value of values) {
      const field = processField(key, key, value);
      assert.notEqual(
        field.displayValue,
        value === "other" ? undefined : "其他",
        `valid enum ${key}.${value} must have its own readable label`,
      );
    }
  }
  const beforeInvalid = events.length;
  trace.complete("intent", "非法详情不会阻断文本流", {
    fields: [{
      key: "primary",
      label: "主意图",
      value: "future_internal_label",
    }],
  });
  assert.equal(events.length, beforeInvalid);
  now = 6_000;
  trace.start("emotion", "开始情绪识别");
  now = 6_100;
  trace.complete("emotion", "非法详情不会锁定完成时间", {
    fields: [{
      key: "primaryEmotion",
      label: "主要情绪",
      value: "future_internal_label",
    }],
  });
  now = 6_200;
  trace.complete("emotion", "合法详情完成");
  assert.equal(events.at(-1).stage, "emotion");
  assert.equal(events.at(-1).completedAtMs, 6_200);
  assert.equal(events.at(-1).durationMs, 200);
  console.log(
    "PASS: process trace keeps first completion timing when later events enrich details.",
  );
} finally {
  Date.now = originalNow;
  await rm(temp, { recursive: true, force: true });
}
