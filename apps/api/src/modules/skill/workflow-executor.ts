import type { ApiDb } from "@/db/client";
import type { ChatProviderConfig } from "@/modules/agent/provider-gateway";
import { ensureWorkflowCatalog, getWorkflowDefinition, selectWorkflow } from "./workflow-registry";
import { commitWorkflowTurn, failWorkflowSession, findLatestPlanningSession, findOpenWorkflowSession, parseWorkflowState } from "./workflow-repository";
import { isSkillEnabledForScope } from "./run-repository";
import { readExplicitSkillId } from "./selector";
import { createPlanningServices } from "./workflows/planning-model";
import { formatGoalPlan } from "./workflows/long-term-goal-planning";
import { stripPlanningCommand } from "./workflows/planning-facts";
import type { PlanningServices, WorkflowSelection } from "./workflow-types";

export type WorkflowExecutionResult = {
  instruction: string | null;
  responseText?: string;
  selection: WorkflowSelection | null;
  sessionId: string | null;
  status: "active" | "waiting_user" | "completed" | "skipped";
  pendingQuestion: string | null;
  reused: boolean;
};

const skipped = (): WorkflowExecutionResult => ({
  instruction: null, selection: null, sessionId: null, status: "skipped", pendingQuestion: null, reused: false,
});

export async function executeWorkflowTurn(params: {
  db: ApiDb;
  userId: string;
  agentId?: string;
  conversationId: string;
  userText: string;
  sourceMessageId: string;
  signal: AbortSignal;
  providerConfig?: ChatProviderConfig;
  services?: PlanningServices;
}): Promise<WorkflowExecutionResult> {
  const explicitId = readExplicitSkillId(params.userText);
  if (explicitId && !getWorkflowDefinition(explicitId, "1.0.0")) return skipped();
  const services = params.services ?? (params.providerConfig ? createPlanningServices(params.providerConfig) : undefined);
  const open = await findOpenWorkflowSession(params);
  if (open) {
    const definition = getWorkflowDefinition(open.skillId, open.skillVersion);
    if (!definition) {
      await failWorkflowSession({ db: params.db, userId: params.userId, sessionId: open.id });
      return skipped();
    }
    let state;
    try { state = parseWorkflowState(definition, open.stateJson); }
    catch {
      await failWorkflowSession({ db: params.db, userId: params.userId, sessionId: open.id });
      return skipped();
    }
    const selection: WorkflowSelection = { definition, scope: "single_chat", trigger: "session", score: 0, reason: "继续当前长期目标规划。" };
    if (open.lastSourceMessageId === params.sourceMessageId && open.lastSystemInstruction) {
      return {
        instruction: open.lastSystemInstruction, responseText: state.lastResponseText ?? undefined,
        selection, sessionId: open.id, status: open.status === "active" ? "active" : "waiting_user",
        pendingQuestion: open.pendingQuestion, reused: true,
      };
    }
    if (!await isSkillEnabledForScope({ ...params, skillId: definition.manifest.id })) return skipped();
    params.signal.throwIfAborted();
    const output = await definition.runTurn({ state, userText: params.userText, isNewSession: false, signal: params.signal, services });
    if (!output.handled) return skipped();
    await commitWorkflowTurn({ ...params, sessionId: open.id, expectedRevision: open.revision, definition,
      trigger: "session", reason: selection.reason, output });
    return {
      instruction: output.systemInstruction, responseText: output.responseText, selection, sessionId: open.id,
      status: output.completionStatus, pendingQuestion: output.pendingQuestion, reused: false,
    };
  }
  if (/^(?:查看|回顾)(?:当前|已保存的|我的)?计划[。！!]?$/u.test(stripPlanningCommand(params.userText))) {
    const latest = await findLatestPlanningSession(params);
    const definition = latest && getWorkflowDefinition(latest.skillId, latest.skillVersion);
    if (latest && definition) {
      const state = parseWorkflowState(definition, latest.stateJson);
      if (state.plan) return {
        instruction: null, responseText: formatGoalPlan(state.plan),
        selection: { definition, scope: "single_chat", trigger: "session", score: 0, reason: "查看已保存的计划。" },
        sessionId: latest.id, status: "completed", pendingQuestion: null, reused: false,
      };
    }
    const fallbackDefinition = getWorkflowDefinition("long-term-goal-planning", "1.0.0")!;
    return {
      instruction: null, responseText: "当前对话还没有已确认保存的计划。可以先启动长期目标规划，确认草案后再保存。",
      selection: { definition: fallbackDefinition, scope: "single_chat", trigger: "rule", score: 0, reason: "当前没有已保存的计划。" },
      sessionId: latest?.id ?? null, status: "completed", pendingQuestion: null, reused: false,
    };
  }
  const selection = selectWorkflow({ text: params.userText, scope: "single_chat" });
  if (!selection) return skipped();
  const definition = selection.definition;
  await ensureWorkflowCatalog(params.db);
  if (!await isSkillEnabledForScope({ ...params, skillId: definition.manifest.id })) return skipped();
  params.signal.throwIfAborted();
  const state = definition.createInitialState();
  const sessionId = crypto.randomUUID();
  const output = await definition.runTurn({ state, userText: params.userText, isNewSession: true, signal: params.signal, services });
  if (!output.handled) return skipped();
  await commitWorkflowTurn({
    ...params, sessionId, expectedRevision: 0, definition, trigger: selection.trigger,
    reason: selection.reason, output, createSession: true,
  });
  return {
    instruction: output.systemInstruction, responseText: output.responseText, selection, sessionId,
    status: output.completionStatus, pendingQuestion: output.pendingQuestion, reused: false,
  };
}
