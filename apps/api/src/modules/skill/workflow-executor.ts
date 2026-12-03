import type { ApiDb } from "@/db/client";
import {
  ensureWorkflowCatalog,
  getWorkflowDefinition,
  selectWorkflow,
} from "./workflow-registry";
import {
  createWorkflowSession,
  failWorkflowSession,
  findOpenWorkflowSession,
  parseWorkflowState,
  recordWorkflowRun,
  updateWorkflowSessionTurnOwned,
} from "./workflow-repository";
import { isSkillEnabledForScope } from "./run-repository";
import type { WorkflowSelection } from "./workflow-types";

export type WorkflowExecutionResult = {
  instruction: string | null;
  selection: WorkflowSelection | null;
  sessionId: string | null;
  status: "waiting_user" | "completed" | "skipped";
  pendingQuestion: string | null;
  reused: boolean;
};

export async function executeWorkflowTurn(params: {
  db: ApiDb;
  userId: string;
  agentId?: string;
  conversationId: string;
  userText: string;
  sourceMessageId: string;
  signal: AbortSignal;
}): Promise<WorkflowExecutionResult> {
  const open = await findOpenWorkflowSession({
    db: params.db,
    userId: params.userId,
    conversationId: params.conversationId,
  });
  if (open) {
    const definition = getWorkflowDefinition(open.skillId, open.skillVersion);
    if (!definition) {
      await failWorkflowSession({
        db: params.db,
        userId: params.userId,
        sessionId: open.id,
      });
      return {
        instruction: null,
        selection: null,
        sessionId: open.id,
        status: "skipped",
        pendingQuestion: null,
        reused: false,
      };
    }
    if (open.lastSourceMessageId === params.sourceMessageId && open.lastSystemInstruction) {
      return {
        instruction: open.lastSystemInstruction,
        selection: {
          definition,
          scope: "single_chat",
          trigger: "session",
          score: 0,
          reason: "恢复同一条消息的 Workflow 处理结果。",
        },
        sessionId: open.id,
        status: open.status === "waiting_user" ? "waiting_user" : "completed",
        pendingQuestion: open.pendingQuestion,
        reused: true,
      };
    }
    params.signal.throwIfAborted();
    let output;
    try {
      const state = parseWorkflowState(definition, open.stateJson);
      output = await definition.runTurn({
        state,
        userText: params.userText,
        isNewSession: false,
        signal: params.signal,
      });
    } catch (error) {
      params.signal.throwIfAborted();
      await failWorkflowSession({
        db: params.db,
        userId: params.userId,
        sessionId: open.id,
      });
      return {
        instruction: null,
        selection: null,
        sessionId: open.id,
        status: "skipped",
        pendingQuestion: null,
        reused: false,
      };
    }
    const updated = await updateWorkflowSessionTurnOwned({
      db: params.db,
      userId: params.userId,
      sessionId: open.id,
      expectedRevision: open.revision,
      sourceMessageId: params.sourceMessageId,
      state: output.state,
      status: output.completionStatus,
      pendingQuestion: output.pendingQuestion,
      systemInstruction: output.systemInstruction,
      expiresAtMs: Date.now() + definition.sessionTtlMs,
    });
    if (!updated) {
      throw new Error("WORKFLOW_SESSION_CONFLICT");
    }
    await recordWorkflowRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      sessionId: open.id,
      definition,
      trigger: "session",
      selectionReason: "继续当前活动 Workflow Session。",
      status: output.completionStatus,
      sourceMessageId: params.sourceMessageId,
    });
    return {
      instruction: output.systemInstruction,
      selection: {
        definition,
        scope: "single_chat",
        trigger: "session",
        score: 0,
        reason: "继续当前活动 Workflow Session。",
      },
      sessionId: open.id,
      status: output.completionStatus,
      pendingQuestion: output.pendingQuestion,
      reused: false,
    };
  }

  const selection = selectWorkflow({ text: params.userText, scope: "single_chat" });
  if (!selection) {
    return {
      instruction: null,
      selection: null,
      sessionId: null,
      status: "skipped",
      pendingQuestion: null,
      reused: false,
    };
  }
  const definition = selection.definition;
  await ensureWorkflowCatalog(params.db);
  if (!await isSkillEnabledForScope({
    db: params.db,
    skillId: definition.manifest.id,
    userId: params.userId,
    agentId: params.agentId,
    conversationId: params.conversationId,
  })) {
    return {
      instruction: null,
      selection: null,
      sessionId: null,
      status: "skipped",
      pendingQuestion: null,
      reused: false,
    };
  }
  const state = definition.createInitialState();
  const session = await createWorkflowSession({
    db: params.db,
    userId: params.userId,
    conversationId: params.conversationId,
    definition,
    state,
  });
  let output;
  try {
    output = await definition.runTurn({
      state,
      userText: params.userText,
      isNewSession: true,
      signal: params.signal,
    });
  } catch (error) {
    await failWorkflowSession({
      db: params.db,
      userId: params.userId,
      sessionId: session.id,
    });
    params.signal.throwIfAborted();
    throw error;
  }
  const updated = await updateWorkflowSessionTurnOwned({
    db: params.db,
    userId: params.userId,
    sessionId: session.id,
    expectedRevision: session.revision,
    sourceMessageId: params.sourceMessageId,
    state: output.state,
    status: output.completionStatus,
    pendingQuestion: output.pendingQuestion,
    systemInstruction: output.systemInstruction,
    expiresAtMs: Date.now() + definition.sessionTtlMs,
  });
  if (!updated) throw new Error("WORKFLOW_SESSION_CONFLICT");
  await recordWorkflowRun({
    db: params.db,
    userId: params.userId,
    conversationId: params.conversationId,
    sessionId: session.id,
    definition,
    trigger: selection.trigger,
    selectionReason: selection.reason,
    status: output.completionStatus,
    sourceMessageId: params.sourceMessageId,
  });
  return {
    instruction: output.systemInstruction,
    selection,
    sessionId: session.id,
    status: output.completionStatus,
    pendingQuestion: output.pendingQuestion,
    reused: false,
  };
}
