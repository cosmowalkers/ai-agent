import type { SkillManifest, SkillScope } from "@repo/contracts";

export type WorkflowStep =
  | "collect_goal"
  | "collect_horizon"
  | "collect_constraints"
  | "collect_success_criteria"
  | "build_plan";

export type LongTermGoalPlanningState = {
  goal: string | null;
  horizon: string | null;
  constraints: string | null;
  successCriteria: string | null;
  currentStep: WorkflowStep;
};

export type WorkflowTurnInput = {
  state: LongTermGoalPlanningState;
  userText: string;
  isNewSession: boolean;
  signal: AbortSignal;
};

export type WorkflowTurnOutput = {
  state: LongTermGoalPlanningState;
  currentStep: WorkflowStep;
  pendingQuestion: string | null;
  systemInstruction: string;
  completionStatus: "waiting_user" | "completed";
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
