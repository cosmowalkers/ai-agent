import type { ConversationProcessDetails } from "@repo/contracts";
import { processField } from "@/modules/agent/process-trace";
import type { ConfiguredSkillTurnResult } from "./executor";
import { getBuiltinSkill } from "./registry";
import { getToolDefinition } from "./tool-registry";
import { getWorkflowDefinition } from "./workflow-registry";

export function describeSkillExecution(
  outcome: ConfiguredSkillTurnResult | "safety_skipped" | "reply_reused",
): {
  status: "completed" | "skipped" | "failed";
  summary: string;
  details: ConversationProcessDetails;
} {
  const result = typeof outcome === "string" ? null : outcome;
  const manifest = result?.skillId
    ? getBuiltinSkill(result.skillId)?.manifest
      ?? getWorkflowDefinition(result.skillId, result.skillVersion ?? "")?.manifest
      ?? getToolDefinition(result.skillId, result.skillVersion ?? "")?.manifest
    : null;
  const selected = result ? Boolean(result.skillId) : null;
  const kind = result?.kind ?? manifest?.kind ?? "not_applicable";
  const name = manifest?.name ?? null;
  const status = typeof outcome === "string"
    ? outcome : selected ? outcome.status : "not_selected";
  const reused = outcome === "reply_reused" || result?.reused === true;
  const successful = ["active", "waiting_user", "completed", "cancelled"].includes(status);
  const executed = Boolean(result && selected && !reused &&
    (kind === "tool" ? result.executed : successful));
  const applied = outcome === "reply_reused" ? null
    : Boolean(result && successful && (result.instruction || result.responseText));
  const effect = !applied ? reused ? "reused_result" : "not_applied"
    : reused ? "reused_result"
    : status === "cancelled" ? "task_cancelled"
    : kind === "prompt" ? "prompt_instruction"
    : kind === "workflow" ? "workflow_result"
    : "tool_result";
  const reason = (outcome === "safety_skipped"
    ? "安全边界已决定本轮回应方式，未进行普通 Skill 选择与执行。"
    : outcome === "reply_reused"
      ? "直接恢复已保存的完整回复，没有重新选择或执行 Skill；本节点不推断原回复使用过的能力。"
      : result?.reason ?? "当前消息没有命中可用的 Skill，继续按普通对话处理。")
    .replaceAll("Prompt Skill", "回复方法")
    .replaceAll("Tool Skill", "受控能力")
    .replaceAll("Workflow Session", "多轮任务")
    .replaceAll("Binding", "启用配置")
    .replaceAll("Handler", "执行处理")
    .replaceAll("memory:read", "长期记忆读取权限");
  const summary = outcome === "safety_skipped" ? "安全边界已跳过 Skill 环节"
    : outcome === "reply_reused" ? "已复用完成的回复，未重新调用 Skill"
    : !selected ? "本轮未调用 Skill，按普通对话回复"
    : status === "failed" ? `${name ?? "所选能力"}未完成执行`
    : status === "denied" || status === "skipped" ? `${name ?? "所选能力"}本轮未执行`
    : status === "cancelled" ? `已取消${name ?? "当前任务"}`
    : reused ? `已复用${name ?? "所选能力"}的已有结果`
    : status === "waiting_user" ? `${name ?? "当前任务"}已处理，等待你的回答`
    : `${name ?? "所选能力"}已接入本轮回复`;
  return {
    status: status === "failed" ? "failed"
      : ["not_selected", "denied", "skipped", "safety_skipped", "reply_reused"].includes(status) ? "skipped" : "completed",
    summary,
    details: {
      conclusion: applied
        ? "本节点确认能力结果已被回复编排采用；模型是否正确遵循指令、计划是否最终完成，需结合回复与任务状态判断。"
        : reason,
      observed: [selected === null ? "本轮未重新判断能力选择" : selected ? "已选中能力" : "未命中可用能力",
        executed ? "本轮实际执行了能力处理" : reused ? "本轮复用已有结果，未重复执行" : "本轮未执行能力处理"],
      fallback: status === "failed",
      fields: [
        { ...processField("skillSelected", "是否选中", selected),
          ...(selected === null ? { displayValue: "本轮未重新选择" } : {}) },
        { ...processField("skillName", "能力名称", name),
          ...(name === null ? { displayValue: selected ? "未识别名称" : "无" } : {}) },
        processField("skillKind", "能力类型", kind),
        processField("skillTrigger", "触发方式", result?.trigger ?? "not_applicable"),
        processField("skillExecutionStatus", "执行结果", status),
        processField("skillExecuted", "实际执行", executed),
        { ...processField("skillApplied", "本轮是否生效", applied),
          ...(applied === null ? { displayValue: "本轮未重新判断" } : {}) },
        processField("skillEffect", "生效方式", effect),
        processField("skillReused", "复用已有结果", reused),
        processField("skillReason", "选择或处理原因", reason),
      ],
    },
  };
}
