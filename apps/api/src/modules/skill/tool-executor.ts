import { and, eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillToolExecutions } from "@/db/schema";
import { checkSkillPermission, recordSkillAudit } from "./policy-gate";
import { ensureToolCatalog, selectTool } from "./tool-registry";
import type { ToolSkillContext } from "./tool-types";
import { isSkillEnabledForScope, recordSkillRun } from "./run-repository";

export type ToolExecutionResult = {
  instruction: string | null;
  responseText?: string;
  skillId: string | null;
  skillVersion: string | null;
  trigger: "explicit" | "rule" | null;
  reason: string | null;
  status: "completed" | "denied" | "failed" | "skipped";
  executed?: boolean;
  reused?: boolean;
};

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function executeToolTurn(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  sourceMessageId: string;
  userText: string;
  signal: AbortSignal;
  memoryEnabled?: boolean;
}): Promise<ToolExecutionResult> {
  const selected = selectTool({ text: params.userText, scope: "single_chat" });
  if (!selected) {
    return {
      instruction: null,
      skillId: null,
      skillVersion: null,
      trigger: null,
      reason: null,
      status: "skipped",
    };
  }
  const definition = selected.definition;
  await ensureToolCatalog(params.db);
  if (definition.permission.code === "memory:read" && params.memoryEnabled === false) {
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: "家庭记忆已关闭，未执行记忆检索。",
      status: "skipped",
      metadata: { errorCode: "MEMORY_DISABLED" },
    });
    await recordSkillAudit({
      db: params.db,
      userId: params.userId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      action: "tool.execute",
      decision: "denied",
      targetId: definition.toolId,
      metadata: {
        permission: definition.permission.code,
        errorCode: "MEMORY_DISABLED",
      },
    });
    return {
      instruction: "当前已关闭家庭记忆读取，因此我不能读取或复述长期记忆。请先开启家庭记忆后再试。",
      responseText: "家庭记忆总开关当前已关闭，本次没有读取长期记忆。请在“家庭设置 → 家庭记忆”中开启后再试。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: "家庭记忆已关闭，未执行记忆检索。",
      status: "denied",
    };
  }
  if (!await isSkillEnabledForScope({
    db: params.db,
    skillId: definition.manifest.id,
    userId: params.userId,
    agentId: params.agentId,
    conversationId: params.conversationId,
  })) {
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: "Tool Skill 当前 Binding 已禁用。",
      status: "skipped",
      metadata: { errorCode: "SKILL_DISABLED" },
    });
    return {
      instruction: "当前没有启用记忆检索能力。请前往任务方法页面检查 Skill 是否已启用。",
      responseText: "当前没有启用记忆检索能力，本次未执行查询。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: "Tool Skill 当前 Binding 已禁用。",
      status: "denied",
    };
  }
  let input: Parameters<typeof definition.execute>[1];
  try {
    input = definition.inputSchema.parse(definition.buildInput({
      ...params,
      signal: params.signal,
    } satisfies ToolSkillContext));
  } catch (error) {
    const errorCode = error instanceof Error ? error.name : "TOOL_INPUT_INVALID";
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: "Tool 输入不符合 Schema，已安全降级。",
      status: "failed",
      metadata: { errorCode },
    });
    return {
      instruction: "记忆检索暂时没有完成。请缩短检索问题后重试，不要根据上下文编造记忆。",
      responseText: "检索问题过长或格式不正确，请缩短后重新发送。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: "Tool 输入不符合受控 Schema。",
      status: "failed",
    };
  }
  const idempotencyKey = `${params.userId}:${definition.toolId}:${params.sourceMessageId}`;
  const inputDigest = await digest(input);
  const existing = await params.db.select().from(skillToolExecutions).where(and(
    eq(skillToolExecutions.userId, params.userId),
    eq(skillToolExecutions.idempotencyKey, idempotencyKey),
  )).get();
  const isReplay = existing?.status === "completed";
  const policy = await checkSkillPermission({
    db: params.db,
    userId: params.userId,
    skillId: definition.manifest.id,
    skillVersion: definition.manifest.version,
    requirement: definition.permission,
    agentId: params.agentId,
    action: "tool.execute",
    targetId: definition.toolId,
  });
  if (!policy.allowed) {
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: policy.reason,
      status: "skipped",
      metadata: { errorCode: "PERMISSION_DENIED" },
    });
    return {
      instruction: `当前没有授权${definition.manifest.name}所需的权限。请前往任务方法页面开启记忆读取权限后再试。`,
      responseText: "尚未授权读取长期记忆，本次没有执行查询。请打开输入框下方的“权限”，授权“读取长期记忆”，然后重新发送检索消息。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: policy.reason,
      status: "denied",
    };
  }
  if (existing?.status === "completed") {
    let replayInstruction: string | null = null;
    let replayResponse: string | undefined;
    try {
      const saved = JSON.parse(existing.outputJson ?? "null");
      replayInstruction = saved?.instruction ?? null;
      replayResponse = saved?.responseText;
    } catch {
      replayInstruction = null;
    }
    if (replayInstruction) {
      return {
        instruction: replayInstruction,
        responseText: replayResponse ?? "这条消息的记忆查询已完成，请重新发送检索消息以获取当前结果。",
        skillId: definition.manifest.id,
        skillVersion: definition.manifest.version,
        trigger: selected.trigger,
        reason: "复用同一条消息已经完成的 Tool 查询结果。",
        status: "completed",
        reused: true,
      };
    }
  }
  if (existing?.status === "running") {
    return {
      instruction: "记忆检索正在处理中，请稍后重试。不要根据当前上下文猜测记忆内容。",
      responseText: "这条消息的记忆检索仍在处理中，请稍后再试。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: "同一条消息的 Tool 执行仍在处理中，未重复调用 Handler。",
      status: "failed",
    };
  }
  const executionId = existing?.id ?? crypto.randomUUID();
  const startedAt = Date.now();
  if (!existing) {
    const inserted = await params.db.insert(skillToolExecutions).values({
      id: executionId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      toolId: definition.toolId,
      userId: params.userId,
      agentId: params.agentId,
      conversationId: params.conversationId,
      sourceMessageId: params.sourceMessageId,
      idempotencyKey,
      inputDigest,
      status: "running",
      createdAtMs: startedAt,
    }).onConflictDoNothing().returning({ id: skillToolExecutions.id }).get();
    if (!inserted) {
      const concurrent = await params.db.select().from(skillToolExecutions).where(and(
        eq(skillToolExecutions.userId, params.userId),
        eq(skillToolExecutions.idempotencyKey, idempotencyKey),
      )).get();
      if (concurrent?.status === "completed") {
        let replayInstruction: string | null = null;
        let replayResponse: string | undefined;
        try {
          const saved = JSON.parse(concurrent.outputJson ?? "null");
          replayInstruction = saved?.instruction ?? null;
          replayResponse = saved?.responseText;
        } catch {
          replayInstruction = null;
        }
        return {
          instruction: replayInstruction ?? "记忆检索已完成，请重新发送问题以读取结果。",
          responseText: replayResponse ?? "这条消息的记忆查询已完成，请重新发送检索消息以获取当前结果。",
          skillId: definition.manifest.id,
          skillVersion: definition.manifest.version,
          trigger: selected.trigger,
          reason: "复用并发请求已经完成的 Tool 查询结果。",
          status: "completed",
          reused: true,
        };
      }
      return {
        instruction: "记忆检索正在处理中，请稍后重试。不要根据当前上下文猜测记忆内容。",
        responseText: "这条消息的记忆检索仍在处理中，请稍后再试。",
        skillId: definition.manifest.id,
        skillVersion: definition.manifest.version,
        trigger: selected.trigger,
        reason: "并发请求已经取得同一条 Tool 执行权，未重复调用 Handler。",
        status: "failed",
      };
    }
  }
  try {
    const output = await Promise.race([
      definition.execute({
        ...params,
        signal: AbortSignal.any([params.signal, AbortSignal.timeout(definition.timeoutMs)]),
      }, input),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("TOOL_TIMEOUT")), definition.timeoutMs),
      ),
    ]);
    const parsed = definition.outputSchema.parse(output);
    const instruction = definition.buildSystemInstruction(parsed);
    const responseText = definition.buildUserResponse(parsed);
    await params.db.update(skillToolExecutions).set({
      outputJson: JSON.stringify({ instruction, responseText }),
      status: "completed",
      latencyMs: Date.now() - startedAt,
      completedAtMs: Date.now(),
    }).where(eq(skillToolExecutions.id, executionId)).run();
    await recordSkillAudit({
      db: params.db,
      userId: params.userId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      action: "tool.execute",
      decision: "succeeded",
      targetId: definition.toolId,
      metadata: { inputDigest, latencyMs: Date.now() - startedAt },
    });
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: selected.reason,
      status: "completed",
      metadata: { toolId: definition.toolId, inputDigest },
    });
    return {
      instruction,
      responseText,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: isReplay
        ? "重新执行同一条消息尚未完成的 Tool 查询。"
        : selected.reason,
      status: "completed",
      executed: true,
    };
  } catch (error) {
    const errorCode = error instanceof Error ? error.message.slice(0, 80) : "TOOL_FAILED";
    await params.db.update(skillToolExecutions).set({
      status: "failed",
      errorCode,
      latencyMs: Date.now() - startedAt,
      completedAtMs: Date.now(),
    }).where(eq(skillToolExecutions.id, executionId)).run();
    await recordSkillAudit({
      db: params.db,
      userId: params.userId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      action: "tool.execute",
      decision: "failed",
      targetId: definition.toolId,
      metadata: { errorCode, inputDigest },
    });
    await recordSkillRun({
      db: params.db,
      userId: params.userId,
      conversationId: params.conversationId,
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      skillKind: "tool",
      trigger: selected.trigger,
      selectionReason: "Tool 执行失败，已安全降级。",
      status: "failed",
      metadata: { toolId: definition.toolId, errorCode, inputDigest },
    });
    return {
      instruction: "记忆检索暂时没有完成。请如实告诉用户当前无法确认相关记忆，不要根据上下文编造答案。",
      responseText: "本次记忆检索失败或超时，暂时无法确认查询结果，请稍后重试。",
      skillId: definition.manifest.id,
      skillVersion: definition.manifest.version,
      trigger: selected.trigger,
      reason: "Tool 执行失败，已安全降级。",
      status: "failed",
      executed: true,
    };
  }
}
