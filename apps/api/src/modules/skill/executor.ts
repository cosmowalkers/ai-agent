import type { ApiDb } from "@/db/client";
import type { ChatProviderConfig } from "@/modules/agent/provider-gateway";
import type { PlanningServices } from "./workflow-types";
import { and, eq } from "drizzle-orm";
import { skillSessions } from "@/db/schema";
import { buildSkillPrompt } from "./prompt";
import { selectSkill } from "./selector";
import { ensurePromptCatalog } from "./registry";
import {
  cancelWorkflowSession,
  findOpenWorkflowSession,
  findWorkflowSessionForMessage,
  recordPromptRun,
} from "./workflow-repository";
import { isSkillEnabledForScope } from "./run-repository";
import { getWorkflowDefinition } from "./workflow-registry";
import {
  executeWorkflowTurn,
  type WorkflowExecutionResult,
} from "./workflow-executor";
import { executeToolTurn } from "./tool-executor";
import { selectTool } from "./tool-registry";

const cancellationPatterns = [
  /^\/(?:cancel-skill|cancel-workflow)\b/iu,
  /^(?:取消|停止|结束|终止)(?:当前|这次|这个)?(?:目标规划|长期规划|规划任务|workflow|任务)/iu,
];

export function isWorkflowCancellationText(text: string) {
  const normalized = text.replace(/\s+/gu, "").trim();
  return cancellationPatterns.some((pattern) => pattern.test(normalized));
}

export type ConfiguredSkillTurnResult = {
  instruction: string | null;
  responseText?: string;
  kind: "prompt" | "workflow" | "tool" | null;
  skillId: string | null;
  skillVersion: string | null;
  trigger: "explicit" | "rule" | "session" | null;
  reason: string | null;
  sessionId: string | null;
  status: "active" | "completed" | "waiting_user" | "cancelled" | "skipped" | "denied" | "failed";
  reused: boolean;
  executed?: boolean;
};

function fromWorkflow(result: WorkflowExecutionResult): ConfiguredSkillTurnResult {
  return {
    instruction: result.instruction,
    responseText: result.responseText,
    kind: result.selection ? "workflow" : null,
    skillId: result.selection?.definition.manifest.id ?? null,
    skillVersion: result.selection?.definition.manifest.version ?? null,
    trigger: result.selection?.trigger ?? null,
    reason: result.selection?.reason ?? null,
    sessionId: result.sessionId,
    status: result.status,
    reused: result.reused,
  };
}

export async function executeConfiguredSkillTurn(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  userText: string;
  sourceMessageId: string;
  signal: AbortSignal;
  memoryEnabled: boolean;
  providerConfig?: ChatProviderConfig;
  services?: PlanningServices;
}) : Promise<ConfiguredSkillTurnResult> {
  const previousResult = await findWorkflowSessionForMessage(params);
  if (previousResult?.lastSystemInstruction) {
    const definition = getWorkflowDefinition(
      previousResult.skillId,
      previousResult.skillVersion,
    );
    if (definition) {
      return {
        instruction: previousResult.lastSystemInstruction,
        responseText: (definition.parseState(JSON.parse(previousResult.stateJson)) as import("./workflow-types").LongTermGoalPlanningState).lastResponseText ?? undefined,
        kind: "workflow",
        skillId: previousResult.skillId,
        skillVersion: previousResult.skillVersion,
        trigger: "session",
        reason: "恢复同一条消息已经生成的 Workflow 处理结果。",
        sessionId: previousResult.id,
        status: previousResult.status === "cancelled"
          ? "cancelled"
          : previousResult.status === "active"
            ? "active"
            : previousResult.status === "waiting_user"
            ? "waiting_user"
            : "completed",
        reused: true,
      };
    }
  }
  if (isWorkflowCancellationText(params.userText)) {
    const cancelled = await cancelConfiguredSkillTurn(params);
    if (cancelled) {
      return {
        instruction: "用户已经明确取消当前规划任务。请用当前 Agent 的语气简短确认任务已停止，不要继续追问或输出计划。",
        responseText: "已取消当前长期目标规划。已保存的计划和已有记录仍保留，可以回看。",
        kind: "workflow",
        skillId: cancelled.skillId,
        skillVersion: cancelled.skillVersion,
        trigger: "session",
        reason: "用户主动取消当前 Workflow Session。",
        sessionId: cancelled.id,
        status: "cancelled",
        reused: false,
      };
    }
    return {
      instruction: null, responseText: "当前对话没有进行中的规划任务。",
      kind: "workflow", skillId: "long-term-goal-planning", skillVersion: "1.0.0",
      trigger: "explicit", reason: "当前没有可以取消的规划任务。", sessionId: null, status: "skipped", reused: false,
    };
  }
  const toolSelection = selectTool({ text: params.userText, scope: "single_chat" });
  const workflow = toolSelection ? null : await executeWorkflowTurn(params);
  if (workflow && (workflow.status !== "skipped" || workflow.sessionId)) {
    return fromWorkflow(workflow);
  }

  const tool = await executeToolTurn({
    db: params.db,
    userId: params.userId,
    agentId: params.agentId,
    conversationId: params.conversationId,
    sourceMessageId: params.sourceMessageId,
    userText: params.userText,
    signal: params.signal,
    memoryEnabled: params.memoryEnabled,
  });
  if (tool.status !== "skipped") {
    return {
      instruction: tool.instruction,
      responseText: tool.responseText,
      kind: "tool",
      skillId: tool.skillId,
      skillVersion: tool.skillVersion,
      trigger: tool.trigger,
      reason: tool.reason,
      sessionId: null,
      status: tool.status,
      reused: tool.reused ?? false,
      executed: tool.executed ?? false,
    };
  }

  const selection = selectSkill({ text: params.userText, scope: "single_chat" });
  if (!selection) {
    return {
      instruction: null,
      kind: null,
      skillId: null,
      skillVersion: null,
      trigger: null,
      reason: null,
      sessionId: null,
      status: "skipped",
      reused: false,
    };
  }
  await ensurePromptCatalog(params.db);
  if (!await isSkillEnabledForScope({
    db: params.db,
    skillId: selection.id,
    userId: params.userId,
    agentId: params.agentId,
    conversationId: params.conversationId,
  })) {
    return {
      instruction: null,
      kind: null,
      skillId: selection.id,
      skillVersion: selection.version,
      trigger: selection.trigger,
      reason: "Prompt Skill 当前 Binding 已禁用。",
      sessionId: null,
      status: "skipped",
      reused: false,
    };
  }
  await recordPromptRun({
    db: params.db,
    userId: params.userId,
    conversationId: params.conversationId,
    skillId: selection.id,
    skillVersion: selection.version,
    trigger: selection.trigger === "session" ? "rule" : selection.trigger,
    selectionReason: selection.reason,
    sourceMessageId: params.sourceMessageId,
  });
  return {
    instruction: buildSkillPrompt(selection),
    kind: "prompt",
    skillId: selection.id,
    skillVersion: selection.version,
    trigger: selection.trigger,
    reason: selection.reason,
    sessionId: null,
    status: "completed",
    reused: false,
  };
}

export async function cancelConfiguredSkillTurn(params: {
  db: ApiDb;
  userId: string;
  conversationId?: string;
  sessionId?: string;
}) {
  const session = params.sessionId
    ? await params.db.select().from(skillSessions).where(and(
        eq(skillSessions.id, params.sessionId),
        eq(skillSessions.userId, params.userId),
      )).get()
    : params.conversationId
      ? await findOpenWorkflowSession({
          db: params.db,
          userId: params.userId,
          conversationId: params.conversationId,
        })
      : null;
  if (!session) return null;
  if (!["active", "waiting_user"].includes(session.status)) return null;
  const definition = getWorkflowDefinition(session.skillId, session.skillVersion);
  const cancelled = await cancelWorkflowSession({
    db: params.db,
    userId: params.userId,
    conversationId: session.conversationId,
    sessionId: session.id,
    expectedRevision: session.revision,
    definition: definition ?? undefined,
  });
  if (!cancelled) return null;
  return cancelled;
}
