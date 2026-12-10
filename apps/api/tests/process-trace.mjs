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
      contents: 'export * from "./src/modules/agent/process-trace"; export * from "./src/modules/skill/process-details"; export { ConversationProcessEnumValues, ConversationProcessDetailsSchema } from "@repo/contracts";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "process-trace.mjs"),
    logLevel: "silent",
  });
  const { createProcessTrace, processField, describeSkillExecution, ConversationProcessEnumValues, ConversationProcessDetailsSchema } = await import(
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
  trace.start("skill", "正在选择并执行本轮能力");
  trace.complete("skill", "回复方法已接入本轮回复", {
    fields: [{ key: "skillSelected", label: "是否选中", value: true }],
  });
  assert.equal(events.at(-1).stage, "skill", "Skill must be an independently observable process stage");
  assert.equal(events.at(-1).details.fields[0].key, "skillSelected");
  const emptySkill = {
    instruction: null, kind: null, skillId: null, skillVersion: null, trigger: null,
    reason: null, sessionId: null, status: "skipped", reused: false,
  };
  for (const [outcome, expected] of [
    [emptySkill, { selected: false, executed: false, applied: false, effect: "not_applied", status: "skipped" }],
    [{ ...emptySkill, kind: "prompt", skillId: "active-listening", skillVersion: "1.0.0", trigger: "explicit", status: "completed", instruction: "PRIVATE_PROMPT_INSTRUCTION" },
      { selected: true, executed: true, applied: true, effect: "prompt_instruction", status: "completed" }],
    [{ ...emptySkill, skillId: "active-listening", skillVersion: "1.0.0", reason: "Prompt Skill 当前 Binding 已禁用。" },
      { selected: true, executed: false, applied: false, effect: "not_applied", status: "skipped" }],
    [{ ...emptySkill, kind: "workflow", skillId: "long-term-goal-planning", skillVersion: "1.0.0", trigger: "session", status: "waiting_user", responseText: "PRIVATE_WORKFLOW_RESULT" },
      { selected: true, executed: true, applied: true, effect: "workflow_result", status: "completed" }],
    [{ ...emptySkill, kind: "tool", skillId: "memory-recall", skillVersion: "1.0.0", trigger: "explicit", status: "denied", instruction: "拒绝执行", responseText: "尚未授权" },
      { selected: true, executed: false, applied: false, effect: "not_applied", status: "skipped" }],
    [{ ...emptySkill, kind: "tool", skillId: "memory-recall", skillVersion: "1.0.0", trigger: "explicit", status: "completed", executed: true, responseText: "PRIVATE_TOOL_RESULT" },
      { selected: true, executed: true, applied: true, effect: "tool_result", status: "completed" }],
    [{ ...emptySkill, kind: "tool", skillId: "memory-recall", skillVersion: "1.0.0", trigger: "explicit", status: "completed", reused: true, responseText: "PRIVATE_TOOL_RESULT" },
      { selected: true, executed: false, applied: true, effect: "reused_result", status: "completed" }],
    [{ ...emptySkill, kind: "tool", skillId: "memory-recall", skillVersion: "1.0.0", status: "failed", executed: true, responseText: "失败后的说明" },
      { selected: true, executed: true, applied: false, effect: "not_applied", status: "failed" }],
    [{ ...emptySkill, kind: "tool", skillId: "memory-recall", skillVersion: "1.0.0", status: "failed", responseText: "输入不符合要求" },
      { selected: true, executed: false, applied: false, effect: "not_applied", status: "failed" }],
    ["safety_skipped", { selected: null, executed: false, applied: false, effect: "not_applied", status: "skipped" }],
    ["reply_reused", { selected: null, executed: false, applied: null, effect: "reused_result", status: "skipped" }],
  ]) {
    const described = describeSkillExecution(outcome);
    assert.equal(ConversationProcessDetailsSchema.safeParse(described.details).success, true);
    const values = Object.fromEntries(described.details.fields.map((field) => [field.key, field.value]));
    assert.deepEqual({
      selected: values.skillSelected, executed: values.skillExecuted,
      applied: values.skillApplied, effect: values.skillEffect, status: described.status,
    }, expected, `Skill trace reflects ${JSON.stringify(outcome)}`);
    assert.ok(!JSON.stringify(described).includes("PRIVATE_"), "public Skill events cannot expose private instructions or tool output");
  }
  console.log(
    "PASS: process trace keeps first completion timing when later events enrich details.",
  );
} finally {
  Date.now = originalNow;
  await rm(temp, { recursive: true, force: true });
}
