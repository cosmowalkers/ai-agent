import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-workflow-"));

try {
  await build({
    stdin: {
      contents: 'export * from "./src/modules/skill/workflows/long-term-goal-planning";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "workflow.mjs"),
    logLevel: "silent",
  });
  const { longTermGoalPlanning } = await import(
    pathToFileURL(join(temp, "workflow.mjs")),
  );
  const signal = new AbortController().signal;
  const first = await longTermGoalPlanning.runTurn({
    state: longTermGoalPlanning.createInitialState(),
    userText: "帮我规划未来三个月的英语学习目标",
    isNewSession: true,
    signal,
  });
  assert.equal(first.state.goal, "帮我规划未来三个月的英语学习目标");
  assert.equal(first.state.horizon, "三个月");
  assert.equal(first.state.currentStep, "collect_constraints");
  assert.equal(first.completionStatus, "waiting_user");
  assert.match(first.pendingQuestion, /现实限制|约束/u);

  const second = await longTermGoalPlanning.runTurn({
    state: first.state,
    userText: "工作日每天最多一小时，周末可以多一些。",
    isNewSession: false,
    signal,
  });
  assert.equal(second.state.constraints, "工作日每天最多一小时，周末可以多一些。");
  assert.equal(second.state.currentStep, "collect_success_criteria");

  const third = await longTermGoalPlanning.runTurn({
    state: second.state,
    userText: "三个月后能完成一次二十分钟的英文分享。",
    isNewSession: false,
    signal,
  });
  assert.equal(third.state.successCriteria, "三个月后能完成一次二十分钟的英文分享。");
  assert.equal(third.state.currentStep, "build_plan");
  assert.equal(third.completionStatus, "completed");
  assert.equal(third.pendingQuestion, null);
  assert.match(third.systemInstruction, /阶段里程碑/u);
  console.log("PASS: long-term goal Workflow graph collects goal, horizon, constraints and success criteria in order.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
