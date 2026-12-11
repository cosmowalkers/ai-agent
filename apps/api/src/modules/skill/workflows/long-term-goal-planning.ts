import { getGoalPlanNextAction, GoalPlanDraftSchema, GoalPlanSchema, GoalPlanningSummarySchema, SkillManifestSchema, type GoalPlan, type SkillManifest } from "@repo/contracts";
import { z } from "zod";
import type { LongTermGoalPlanningState, WorkflowSkillDefinition, WorkflowStep, WorkflowTurnInput, WorkflowTurnOutput } from "../workflow-types";
import { cleanPlanningText, extractPlanningFacts, groundedPlanningFacts, isPlanConfirmation, isPlanningFiller, stripPlanningCommand } from "./planning-facts";

const StateSchema = GoalPlanningSummarySchema.extend({
  goal: z.string().max(1200).nullable().default(null),
  horizon: z.string().max(1200).nullable().default(null),
  constraints: z.string().max(1200).nullable().default(null),
  successCriteria: z.string().max(1200).nullable().default(null),
  draft: GoalPlanSchema.nullable().default(null),
  plan: GoalPlanSchema.nullable().default(null),
  reviews: GoalPlanningSummarySchema.shape.reviews.default([]),
  error: z.string().max(240).nullable().default(null),
  lastResponseText: z.string().max(16000).nullable().default(null),
  currentStep: z.enum(["collect_goal", "collect_horizon", "collect_constraints", "collect_success_criteria", "build_plan", "review_plan", "track_progress", "completed"]),
});

function nextStep(state: LongTermGoalPlanningState): WorkflowStep {
  if (!state.goal) return "collect_goal";
  if (!state.horizon) return "collect_horizon";
  if (!state.constraints) return "collect_constraints";
  if (!state.successCriteria) return "collect_success_criteria";
  return "build_plan";
}

function questionFor(step: WorkflowStep) {
  switch (step) {
    case "collect_goal": return "你想推进的具体目标是什么？";
    case "collect_horizon": return "你希望在多长时间内看到阶段性结果？";
    case "collect_constraints": return "在时间、精力、预算或资源上，有哪些现实限制需要提前考虑？";
    case "collect_success_criteria": return "出现什么具体结果，会让你认为这个目标完成了？";
    case "build_plan": return "信息已保留，可以重试生成计划草案。";
    case "review_plan": return "请确认保存这份计划，或说明想修改的地方。";
    case "track_progress": return "可以更新里程碑进度，或记录本次复盘。";
    default: return null;
  }
}

const milestoneLabels = { pending: "未开始", in_progress: "进行中", done: "已完成", blocked: "受阻" } as const;
export function formatGoalPlan(plan: GoalPlan, draft = false) {
  return [
    `${draft ? "计划草案" : "已保存的计划"} v${plan.version}：${plan.title}`,
    plan.summary,
    ...plan.milestones.map((milestone, index) => [
      `${index + 1}. ${milestone.title}（${milestone.timeframe} · ${milestoneLabels[milestone.status]}）`,
      ...milestone.actions.map((action) => `   - ${action}`),
      `   验收：${milestone.successCriteria}`,
    ].join("\n")),
    `下一步：${getGoalPlanNextAction(plan) ?? "全部里程碑已完成。"}`,
    `复盘节奏：${plan.checkIn}`,
    ...(plan.risks.length ? [`风险应对：${plan.risks.join("；")}`] : []),
    draft ? "这份草案尚未确认保存。回复“确认保存这份计划”，或“修改计划：具体修改意见”。" : "可以更新里程碑进度，或发送“复盘：本次进展和遇到的问题”。",
  ].join("\n\n");
}

function summarizeGoalPlan(plan: GoalPlan, draft = false) {
  return [
    `${draft ? "已生成计划草案" : "已确认并保存计划"} v${plan.version}：${plan.title}。`,
    `${draft ? "草案包含" : "计划包含"} ${plan.milestones.length} 个阶段，${draft ? "请先确认草案" : "当前目标进入执行阶段"}；下一步：${getGoalPlanNextAction(plan) ?? "可以确认完成目标"}。`,
    draft
      ? "请查看下方计划卡片，确认保存或提出修改意见。"
      : "后续可以更新里程碑进度、记录复盘或调整计划。",
  ].join("\n\n");
}

function output(state: LongTermGoalPlanningState, responseText: string, handled = true): WorkflowTurnOutput {
  return {
    state: { ...state, lastResponseText: handled ? responseText : state.lastResponseText },
    currentStep: state.currentStep,
    pendingQuestion: questionFor(state.currentStep),
    systemInstruction: "长期目标规划的步骤、草案和进度以服务端保存的任务状态为准，不得声称用户已确认未保存的草案。",
    completionStatus: state.currentStep === "completed" ? "completed" : state.currentStep === "track_progress" ? "active" : "waiting_user",
    responseText,
    handled,
  };
}

async function generateDraft(input: WorkflowTurnInput, state: LongTermGoalPlanningState, feedback: string) {
  const missing = nextStep(state);
  if (missing !== "build_plan") {
    state.draft = null;
    state.currentStep = missing;
    return output(state, questionFor(missing)!);
  }
  try {
    if (!input.services) throw new Error("PLANNING_SERVICE_UNAVAILABLE");
    const draft = GoalPlanDraftSchema.parse(await input.services.generate(state, feedback, input.signal));
    if (new Set(draft.milestones.map((milestone) => milestone.title)).size !== draft.milestones.length) {
      throw new Error("DUPLICATE_MILESTONES");
    }
    input.signal.throwIfAborted();
    const version = (state.plan?.version ?? 0) + 1;
    state.draft = {
      ...draft, version, confirmedAtMs: null,
      brief: { goal: state.goal!, horizon: state.horizon!, constraints: state.constraints!, successCriteria: state.successCriteria! },
      milestones: draft.milestones.map((milestone, index) => {
        const previous = state.plan?.milestones.find((item) => item.title === milestone.title);
        const unchanged = previous && JSON.stringify([previous.actions, previous.successCriteria]) === JSON.stringify([milestone.actions, milestone.successCriteria]);
        return { ...milestone, id: previous?.id ?? `v${version}-m${index + 1}`, status: unchanged ? previous.status : "pending" };
      }),
    };
    state.currentStep = "review_plan";
    state.error = null;
    return output(state, summarizeGoalPlan(state.draft, true));
  } catch {
    input.signal.throwIfAborted();
    state.currentStep = "build_plan";
    state.error = "计划草案生成失败，已保留收集的信息和此前确认的计划，可以重试。";
    return output(state, state.error);
  }
}

function progressChange(text: string, plan: GoalPlan) {
  const explicit = /^(?:更新计划进度|更新进度)[：:]\s*([a-zA-Z0-9_-]+)\s+(未开始|进行中|已完成|受阻)[。！!]?$/u.exec(text);
  if (explicit) return { id: explicit[1]!, status: explicit[2]! };
  if (/^(?:复盘|记录复盘|修改计划|调整计划|修改草案)[：:]/u.test(text) ||
    /没完成|未完成|尚未|没有|还没|不算|并非|如果|假如|打算|准备|差点|即将|将要|可能|大概|应该|基本|差不多|快要完成|[?？]|完成了吗|完成了没|是否|是不是/u.test(text)) return null;
  const forward = /第([一二三四五六1-6])(?:个)?(?:阶段|项|里程碑).*?(未开始|进行中|已完成|受阻|完成|开始)/u.exec(text);
  const reverse = /(完成|开始)(?:了)?第([一二三四五六1-6])(?:个)?(?:阶段|项|里程碑)/u.exec(text);
  const ordinal = forward?.[1] ?? reverse?.[2];
  const action = forward?.[2] ?? reverse?.[1];
  if (!ordinal || !action) return null;
  const index = Number(ordinal) || "一二三四五六".indexOf(ordinal) + 1;
  const milestone = plan.milestones[index - 1];
  return milestone ? { id: milestone.id, status: action === "未开始" ? "未开始" : action === "完成" || action === "已完成" ? "已完成" : action === "受阻" ? "受阻" : "进行中" } : null;
}

async function runPlanningTurn(input: WorkflowTurnInput): Promise<WorkflowTurnOutput> {
  input.signal.throwIfAborted();
  let state = StateSchema.parse(input.state);
  const text = cleanPlanningText(stripPlanningCommand(input.userText), 16000);
  const compact = text.replace(/[\s。！!]/gu, "");
  if (!text && (state.draft || state.plan)) return output(state, formatGoalPlan((state.draft ?? state.plan)!, Boolean(state.draft)));
  if (/^(?:查看|回顾)(?:当前|已保存的|我的)?计划$/u.test(compact)) {
    return output(state, state.draft ? formatGoalPlan(state.draft, true) : state.plan ? formatGoalPlan(state.plan) : questionFor(nextStep(state))!);
  }
  if (/^(?:放弃本次修改|放弃修改)(?:，|,)?(?:保留原计划)?$/u.test(compact) && state.plan) {
    state = { ...state, ...state.plan.brief, draft: null, error: null, currentStep: "track_progress" };
    return output(state, "已放弃本次草案修改，保留此前确认的计划和执行进度。");
  }
  const wantsConfirmation = isPlanConfirmation(text);
  if (wantsConfirmation && !state.draft) {
    return output(state, state.plan ? "当前版本已经保存，没有新的草案需要确认。" : "当前还没有可确认保存的草案。请先补齐信息并生成草案，生成失败时可以重试。");
  }
  if (state.draft && wantsConfirmation) {
    state.plan = { ...state.draft, confirmedAtMs: input.nowMs ?? Date.now() };
    state.draft = null; state.error = null; state.currentStep = "track_progress";
    return output(
      state,
      summarizeGoalPlan(state.plan),
    );
  }
  const progress = state.plan || state.draft ? progressChange(text, (state.plan ?? state.draft)!) : null;
  const wantsProgress = /^(?:更新计划进度|更新进度)[：:]/u.test(text) || progress !== null;
  const wantsCompletion = /^(?:目标已达成，?)?(?:完成|结束)(?:这项|这个|当前)?(?:目标|计划)$/u.test(compact);
  if ((wantsProgress || wantsCompletion) && (!state.plan || state.draft || state.currentStep !== "track_progress")) {
    return output(state, state.plan ? "当前有尚未确认的计划修改，请先确认新草案，或放弃修改、保留原计划后再更新进度。" : "当前还没有已确认保存的计划。请先确认草案，再记录进度或完成目标。");
  }
  if (state.plan && !state.draft && state.currentStep === "track_progress") {
    if (progress) {
      const milestone = state.plan.milestones.find((item) => item.id === progress.id);
      if (!milestone) return output(state, "没有找到对应的里程碑，请在计划卡片中选择要更新的阶段。");
      const statuses = { 未开始: "pending", 进行中: "in_progress", 已完成: "done", 受阻: "blocked" } as const;
      state.plan = { ...state.plan, milestones: state.plan.milestones.map((item) => item.id === progress.id ? { ...item, status: statuses[progress.status as keyof typeof statuses] } : item) };
      state.currentStep = "track_progress";
      return output(state, `已将“${milestone.title}”更新为${progress.status}。当前完成 ${state.plan.milestones.filter((item) => item.status === "done").length}/${state.plan.milestones.length} 个里程碑。\n\n下一步：${getGoalPlanNextAction(state.plan) ?? "全部里程碑已完成，可以确认完成目标。"}`);
    }
    if (wantsProgress) return output(state, "没有找到对应的里程碑或进度状态，请在计划卡片中选择。");
    if (wantsCompletion) {
      if (state.plan.milestones.some((item) => item.status !== "done")) return output(state, "还有未完成的里程碑。请先更新实际完成进度；如果决定不再推进，可以取消任务。");
      state.currentStep = "completed";
      return output(state, "目标已标记为完成。已确认的计划、里程碑进度和复盘记录仍保留，可以随时回看。");
    }
  }
  const edit = /^(?:修改计划|调整计划|修改草案)[：:]\s*(.+)$/u.exec(text)?.[1] ??
    ((state.plan || state.draft) && /修改|调整|改成|改为|改到|减少|增加/u.test(text) &&
      !/^(?:不要|不用|不必|别)(?:修改|调整|改动)(?:计划|草案)/u.test(text) ? text : null);
  const review = /^(?:我想)?(?:记录)?复盘(?:一下)?[：:]\s*(.+)$/u.exec(text)?.[1];
  if (review && state.plan) {
    const note = cleanPlanningText(review);
    state.reviews = [...state.reviews, { note, createdAtMs: input.nowMs ?? Date.now() }].slice(-20);
    return generateDraft(input, state, `本次复盘：${note}。请据此提出调整草案，保留未受影响的进度。`);
  }
  if (isPlanningFiller(text)) return output(state, "", false);
  const retry = /^(?:生成|重新生成|重试生成)(?:计划)?草案$/u.test(compact);
  const collecting = ["collect_goal", "collect_horizon", "collect_constraints", "collect_success_criteria", "build_plan"].includes(state.currentStep);
  if ((state.plan || state.draft) && !collecting && !edit && !retry) return output(state, "", false);
  const localFacts = extractPlanningFacts(state, edit ?? text, input.isNewSession);
  let facts = localFacts;
  if (input.services?.interpret && !retry && text.length > 1) {
    try {
      const interpreted = await input.services.interpret(state, edit ?? text, input.signal);
      facts = { ...localFacts, ...groundedPlanningFacts(edit ?? text, interpreted) };
    } catch { input.signal.throwIfAborted(); }
  }
  let changed = false;
  if (facts.goal && state.goal && facts.goal !== state.goal) {
    state = { ...state, constraints: null, successCriteria: null, draft: null };
  }
  for (const key of ["goal", "horizon", "constraints", "successCriteria"] as const) {
    const value = facts[key];
    if (value && value !== state[key]) { state = { ...state, [key]: cleanPlanningText(value) }; changed = true; }
  }
  if (edit && (state.plan || state.draft)) return generateDraft(input, state, cleanPlanningText(edit));
  if (retry && nextStep(state) === "build_plan") return generateDraft(input, state, "");
  if ((state.plan || state.draft) && !collecting) return output(state, "", false);
  if (!changed && !retry && !input.isNewSession) return output(state, "", false);
  state.error = null;
  state.currentStep = nextStep(state);
  if (state.currentStep === "build_plan") return generateDraft(input, state, edit ?? "");
  return output(state, [
    "已记录本次规划信息：",
    ...([["目标", state.goal], ["周期", state.horizon], ["现实约束", state.constraints], ["完成标准", state.successCriteria]] as const).filter(([, value]) => value).map(([label, value]) => `- ${label}：${value}`),
    questionFor(state.currentStep)!,
  ].join("\n\n"));
}

export const longTermGoalPlanning: WorkflowSkillDefinition = {
  manifest: SkillManifestSchema.parse({
    id: "long-term-goal-planning", version: "1.0.0", name: "长期目标规划",
    description: "跨多轮补齐目标信息，确认并保存计划，持续更新里程碑和复盘调整。",
    kind: "workflow", scopes: ["single_chat"],
    triggerExamples: ["帮我规划未来三个月的英语学习目标", "我想做一个半年的长期减脂计划", "帮我制定本学期的成长计划"],
    priority: 100, enabledByDefault: true,
    session: { supported: true, ttlSeconds: 14 * 24 * 60 * 60 },
  }) as SkillManifest & { kind: "workflow" },
  sessionTtlMs: 14 * 24 * 60 * 60 * 1000,
  initialStep: "collect_goal",
  match: (text) => /(?:规划|制定|安排|做一个|做个).*(?:未来|接下来|长期|年度|半年|个月|一年|学期|今年)/u.test(text),
  createInitialState: () => ({
    goal: null, horizon: null, constraints: null, successCriteria: null,
    draft: null, plan: null, reviews: [], error: null, lastResponseText: null, currentStep: "collect_goal",
  }),
  parseState: (value) => StateSchema.parse(value),
  runTurn: runPlanningTurn,
};
