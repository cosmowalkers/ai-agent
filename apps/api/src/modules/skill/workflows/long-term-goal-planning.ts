import { SkillManifestSchema, type SkillManifest } from "@repo/contracts";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import type {
  LongTermGoalPlanningState,
  WorkflowSkillDefinition,
  WorkflowStep,
  WorkflowTurnOutput,
} from "../workflow-types";

const StateSchema = z.object({
  goal: z.string().nullable(),
  horizon: z.string().nullable(),
  constraints: z.string().nullable(),
  successCriteria: z.string().nullable(),
  currentStep: z.enum([
    "collect_goal",
    "collect_horizon",
    "collect_constraints",
    "collect_success_criteria",
    "build_plan",
  ]),
});

const horizonPattern =
  /(?:未来|接下来|在)?\s*(三个月|半年|六个月|一年|一整年|年度|两年|五年|长期)/u;

function clean(value: string) {
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, 1200) : null;
}

function extractHorizon(text: string) {
  const match = horizonPattern.exec(text);
  return match?.[1] ?? null;
}

function removeExplicitCommand(text: string) {
  return text.replace(
    /^(?:\/skill\s+|\/)long-term-goal-planning\b\s*/iu,
    "",
  ).trim();
}

function nextStep(state: LongTermGoalPlanningState): WorkflowStep {
  if (!state.goal) return "collect_goal";
  if (!state.horizon) return "collect_horizon";
  if (!state.constraints) return "collect_constraints";
  if (!state.successCriteria) return "collect_success_criteria";
  return "build_plan";
}

function questionFor(step: WorkflowStep) {
  switch (step) {
    case "collect_goal":
      return "你想长期推进的具体目标是什么？";
    case "collect_horizon":
      return "你希望在多长时间内看到阶段性结果？";
    case "collect_constraints":
      return "在时间、精力、预算或资源上，有哪些现实限制需要提前考虑？";
    case "collect_success_criteria":
      return "到这个周期结束时，出现什么具体结果会让你觉得目标完成得不错？";
    default:
      return null;
  }
}

function buildInstruction(state: LongTermGoalPlanningState, pendingQuestion: string | null) {
  const details = [
    `目标：${state.goal ?? "待收集"}`,
    `周期：${state.horizon ?? "待收集"}`,
    `现实约束：${state.constraints ?? "待收集"}`,
    `完成标准：${state.successCriteria ?? "待收集"}`,
  ].join("\n");
  return [
    "当前任务方法：长期目标规划。",
    "这是一个跨多轮对话的结构化规划任务。只使用已经收集到的信息，不要编造用户没有提供的事实。",
    details,
    pendingQuestion
      ? `当前只需要自然地确认已知内容，并追问一个问题：${pendingQuestion}。不要提前输出完整计划。`
      : "信息已经收集完整。请用当前 Agent 的人格和语气输出阶段里程碑、近期节奏、现在可以开始的第一步、检查点和风险应对；不要继续追问。",
  ].join("\n");
}

const PlanningGraphState = Annotation.Root({
  state: Annotation<LongTermGoalPlanningState>(),
  userText: Annotation<string>(),
  isNewSession: Annotation<boolean>(),
  output: Annotation<WorkflowTurnOutput | null>(),
  signal: Annotation<AbortSignal>(),
});

const planningGraph = new StateGraph(PlanningGraphState)
  .addNode("absorbUserTurn", (input) => {
    input.signal.throwIfAborted();
    const state = { ...input.state };
    const text = clean(
      input.isNewSession ? removeExplicitCommand(input.userText) : input.userText,
    );
    if (input.isNewSession) {
      state.goal = text;
      state.horizon = extractHorizon(input.userText);
    } else {
      switch (state.currentStep) {
        case "collect_goal":
          state.goal = text;
          break;
        case "collect_horizon":
          state.horizon = text;
          break;
        case "collect_constraints":
          state.constraints = text;
          break;
        case "collect_success_criteria":
          state.successCriteria = text;
          break;
        case "build_plan":
          break;
      }
    }
    return { state };
  })
  .addNode("resolveStep", (input) => {
    input.signal.throwIfAborted();
    const state = { ...input.state, currentStep: nextStep(input.state) };
    return { state };
  })
  .addNode("buildOutput", (input) => {
    input.signal.throwIfAborted();
    const pendingQuestion = questionFor(input.state.currentStep);
    return {
      output: {
        state: input.state,
        currentStep: input.state.currentStep,
        pendingQuestion,
        systemInstruction: buildInstruction(input.state, pendingQuestion),
        completionStatus: pendingQuestion ? "waiting_user" : "completed",
      },
    };
  })
  .addEdge(START, "absorbUserTurn")
  .addEdge("absorbUserTurn", "resolveStep")
  .addEdge("resolveStep", "buildOutput")
  .addEdge("buildOutput", END)
  .compile();

export const longTermGoalPlanning: WorkflowSkillDefinition = {
  manifest: SkillManifestSchema.parse({
    id: "long-term-goal-planning",
    version: "1.0.0",
    name: "长期目标规划",
    description: "通过多轮收集目标、周期、约束和完成标准，形成可执行的阶段计划。",
    kind: "workflow",
    scopes: ["single_chat"],
    triggerExamples: [
      "帮我规划未来三个月的英语学习目标",
      "我想做一个半年的长期减脂计划",
      "请帮我安排今年的长期成长目标",
    ],
    priority: 100,
    enabledByDefault: true,
    session: { supported: true, ttlSeconds: 14 * 24 * 60 * 60 },
  }) as SkillManifest & { kind: "workflow" },
  sessionTtlMs: 14 * 24 * 60 * 60 * 1000,
  initialStep: "collect_goal",
  match: (text) =>
    /(?:帮我|请|想|希望|需要).*(?:规划|制定|做|安排).*(?:未来|接下来|长期|年度|半年|三个月|六个月|一年|两年|五年)/u.test(text) ||
    /(?:规划|制定|安排|做一个|做个).*(?:未来|半年|三个月|一年|长期|年度)/u.test(text),
  createInitialState: () => ({
    goal: null,
    horizon: null,
    constraints: null,
    successCriteria: null,
    currentStep: "collect_goal",
  }),
  parseState: (value) => StateSchema.parse(value),
  runTurn: async ({ state, userText, isNewSession, signal }) => {
    const result = await planningGraph.invoke({
      state,
      userText,
      isNewSession,
      output: null,
      signal,
    });
    if (!result.output) throw new Error("规划状态图没有生成输出");
    return result.output;
  },
};
