import type { GoalPlanDraft, GoalPlanningSummary, SkillManifest, SkillScope } from "@repo/contracts";

export type WorkflowStep =
  | "collect_goal"
  | "collect_horizon"
  | "collect_constraints"
  | "collect_success_criteria"
  | "build_plan"
  | "review_plan"
  | "track_progress"
  | "completed";

export type LongTermGoalPlanningState = GoalPlanningSummary & {
  currentStep: WorkflowStep;
  lastResponseText: string | null;
};

export type PlanningFacts = {
  goal?: string | null;
  horizon?: string | null;
  constraints?: string | null;
  successCriteria?: string | null;
};

export type PlanningServices = {
  interpret?: (state: LongTermGoalPlanningState, text: string, signal: AbortSignal) => Promise<PlanningFacts>;
  generate: (state: LongTermGoalPlanningState, feedback: string, signal: AbortSignal) => Promise<GoalPlanDraft>;
};

export type WorkflowTurnInput = {
  state: LongTermGoalPlanningState;
  userText: string;
  isNewSession: boolean;
  signal: AbortSignal;
  services?: PlanningServices;
  nowMs?: number;
};

export type WorkflowTurnOutput = {
  state: LongTermGoalPlanningState;
  currentStep: WorkflowStep;
  pendingQuestion: string | null;
  systemInstruction: string;
  completionStatus: "active" | "waiting_user" | "completed";
  responseText: string;
  handled: boolean;
};

export type WorkflowSkillDefinition = {
  manifest: SkillManifest & { kind: "workflow" };
  sessionTtlMs: number;
  initialStep: WorkflowStep;
  match: (text: string) => boolean;
  createInitialState: () => LongTermGoalPlanningState;
  parseState: (value: unknown) => LongTermGoalPlanningState;
  runTurn: (input: WorkflowTurnInput) => Promise<WorkflowTurnOutput>;
};

export type WorkflowSelection = {
  definition: WorkflowSkillDefinition;
  scope: SkillScope;
  trigger: "explicit" | "rule" | "session";
  score: number;
  reason: string;
};
