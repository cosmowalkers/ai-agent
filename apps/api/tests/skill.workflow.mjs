import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { goalPlanDraft, planningServices } from "./helpers/planning-fixture.mjs";
import { memoryExtractionResponse } from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-workflow-"));
const originalFetch = globalThis.fetch;
try {
  await build({ stdin: { contents: 'export * from "./src/modules/skill/workflows/long-term-goal-planning"; export * from "./src/modules/skill/workflows/planning-model"; export { isPlanConfirmation } from "./src/modules/skill/workflows/planning-facts";', resolveDir: root }, tsconfig: join(root, "tsconfig.json"), bundle: true, platform: "node", format: "esm", outfile: join(temp, "workflow.mjs"), logLevel: "silent" });
  const { longTermGoalPlanning: skill, createPlanningServices, isPlanConfirmation } = await import(pathToFileURL(join(temp, "workflow.mjs")));
  for (const text of ["确认保存这份计划", "确认计划。", "保存这个计划", "/long-term-goal-planning 确认保存这份计划"]) {
    assert.equal(isPlanConfirmation(text), true, text);
  }
  for (const text of ["确认保存这份计划？", "不要确认保存这份计划", "确认保存这份计划，我现在很难受", "/active-listening 确认保存这份计划", "确认保存这份计划\n我真的不想活了"]) {
    assert.equal(isPlanConfirmation(text), false, text);
  }
  const signal = new AbortController().signal;
  const turn = (state, userText, extras = {}) => skill.runTurn({ state, userText, isNewSession: false, signal, services: planningServices, ...extras });
  const combinedText = "帮我规划未来三个月的英语学习目标。每天只有半小时。完成标准是能做一次二十分钟的英文分享。";
  const combined = await turn(skill.createInitialState(), combinedText, { isNewSession: true });
  assert.equal(combined.state.constraints, "每天只有半小时");
  assert.ok(combined.state.successCriteria);
  assert.equal(combined.currentStep, "review_plan");
  assert.equal(combined.completionStatus, "waiting_user");
  assert.equal(combined.state.plan, null, "a generated draft is not a confirmed plan");
  assert.equal(combined.state.draft.milestones.length, 3);
  const travel = await turn(skill.createInitialState(), "/long-term-goal-planning 我想在未来六个月攒够一万五千元，去川西旅游。目前从零开始，每月最多能存两千五百元。一万五千元是包含应急费用的全部旅行预算。完成标准是攒够预算并确定出发时间。", { isNewSession: true });
  assert.match(travel.state.constraints, /从零开始/u, "the initial balance must reach draft generation along with the monthly cap");
  assert.match(travel.state.constraints, /每月最多能存两千五百元/u);
  assert.match(travel.state.constraints, /包含应急费用/u);
  const first = await turn(skill.createInitialState(), "帮我规划未来三个月的英语学习目标", { isNewSession: true });
  assert.equal(first.state.horizon, "三个月");
  assert.equal(first.currentStep, "collect_constraints");
  const prematureSave = await turn(first.state, "确认保存这份计划");
  assert.equal(prematureSave.state.plan, null);
  assert.match(prematureSave.responseText, /还没有可确认保存的草案/u);
  assert.equal((await turn(skill.createInitialState(), "完成这项目标")).state.plan, null);
  for (const text of ["嗯", "好的", "还没想好", "今天有点累，先聊聊别的"]) {
    const unrelated = await turn(first.state, text);
    assert.equal(unrelated.handled, false, text);
    assert.equal(unrelated.state.constraints, null);
  }
  const second = await turn(first.state, "工作日每天最多一小时，周末可以多一些。");
  assert.match(second.state.constraints, /工作日每天最多一小时/u);
  assert.equal(second.currentStep, "collect_success_criteria");
  const third = await turn(second.state, "三个月后能完成一次二十分钟的英文分享。");
  assert.equal(third.currentStep, "review_plan");
  assert.match((await turn(third.state, "第一阶段完成了")).responseText, /先确认草案/u);
  assert.equal((await turn(third.state, "可以")).state.plan, null, "ambiguous acknowledgement must not confirm a plan");
  const confirmed = await turn(third.state, "确认保存这份计划", { nowMs: 1000 });
  assert.equal(confirmed.completionStatus, "active");
  assert.equal(confirmed.state.plan.confirmedAtMs, 1000);
  assert.equal(confirmed.state.draft, null);
  assert.doesNotMatch(confirmed.responseText, /已保存的计划.*v1/u,
    "confirmation response should summarize the saved plan instead of duplicating the full plan");
  assert.match(confirmed.responseText, /当前目标进入执行阶段/u);
  assert.equal((await turn(confirmed.state, "完成这项目标")).completionStatus, "active", "unfinished milestones prevent premature completion");
  for (const text of ["第一阶段还没完成", "第一阶段完成了吗？", "第一阶段完成了没", "第一阶段差不多完成", "准备完成第一阶段"]) {
    const unchanged = await turn(confirmed.state, text);
    assert.equal(unchanged.state.plan.milestones[0].status, "pending", text);
  }
  const progress = await turn(confirmed.state, "第一阶段完成了");
  assert.equal(progress.state.plan.milestones[0].status, "done");
  assert.match(progress.responseText, /按可用时间练习并进行阶段录音/u, "the next action advances with actual milestone progress");
  const changedAction = await turn(progress.state, "修改计划：替换第一阶段的练习内容", { services: {
    generate: async () => {
      const draft = structuredClone(goalPlanDraft);
      draft.milestones[0].actions = ["先完成新的听力练习"];
      return draft;
    },
  } });
  assert.equal(changedAction.state.draft.milestones[0].status, "pending", "a materially changed milestone must not inherit a completed status");
  const reset = await turn(progress.state, "更新计划进度：第1阶段 未开始");
  assert.equal(reset.state.plan.milestones[0].status, "pending");
  const review = await turn(progress.state, "复盘：第一阶段完成了，但晚上可用时间不够");
  assert.equal(review.state.reviews.length, 1);
  assert.equal(review.state.draft.version, 2);
  assert.equal(review.state.plan.version, 1, "review adjustments do not replace the confirmed plan before consent");
  assert.equal(review.state.draft.milestones[0].status, "done", "unchanged milestones retain progress");
  const discarded = await turn(review.state, "放弃本次修改，保留原计划");
  assert.equal(discarded.state.plan.version, 1);
  assert.equal(discarded.state.draft, null);
  assert.equal(discarded.state.constraints, discarded.state.plan.brief.constraints);
  const failed = await turn(discarded.state, "修改计划：每天只有十分钟", { services: { generate: async () => { throw new Error("provider unavailable"); } } });
  assert.equal(failed.currentStep, "build_plan");
  assert.equal(failed.state.plan.version, 1);
  assert.ok(failed.state.error);
  const retried = await turn(failed.state, "生成计划草案");
  assert.equal(retried.currentStep, "review_plan");
  assert.equal(retried.state.draft.version, 2);
  let current = (await turn(retried.state, "确认保存这份计划")).state;
  for (const milestone of current.plan.milestones) current = (await turn(current, `更新计划进度：${milestone.id} 已完成`)).state;
  const finished = await turn(current, "完成这项目标");
  assert.equal(finished.completionStatus, "completed");
  assert.equal(finished.state.plan.version, 2);
  const ungrounded = await turn(first.state, "每天只有半小时", { services: { ...planningServices, interpret: async () => ({ constraints: "每天可以学习五小时", successCriteria: "考到满分" }) } });
  assert.equal(ungrounded.state.constraints, "每天只有半小时");
  assert.equal(ungrounded.state.successCriteria, null, "model facts absent from the user's input cannot enter the plan");
  for (const wireApi of ["chat_completions", "responses"]) {
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      const name = body.tools?.[0]?.function?.name ?? body.tools?.[0]?.name ?? body.response_format?.json_schema?.name ?? body.text?.format?.name;
      if (++calls === 1) return new Response("unsupported method", { status: 400 });
      return memoryExtractionResponse(body, name === "goal_planning_facts" ? { goal: null, horizon: null, constraints: "每天只有半小时", successCriteria: null } : goalPlanDraft, wireApi === "responses");
    };
    const services = createPlanningServices({ apiKey: "test-only", baseURL: "https://model.example/v1", model: "test", wireApi });
    assert.equal((await services.interpret(first.state, "每天只有半小时", signal)).constraints, "每天只有半小时");
    assert.equal((await services.generate(second.state, "", signal)).milestones.length, 3);
  }
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(turn(first.state, "每天只有半小时", { signal: aborted.signal }));
  console.log("PASS: multi-field intake, grounded facts, irrelevant replies, draft confirmation, progress, review versions, retry, completion and both model protocols.");
} finally {
  globalThis.fetch = originalFetch;
  await rm(temp, { recursive: true, force: true });
}
