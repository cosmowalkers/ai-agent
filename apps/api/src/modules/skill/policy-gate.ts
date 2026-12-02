import type { SkillCandidate, SkillRuntimeContext } from "./types";

const riskRank = { L0: 0, L1: 1, L2: 2, L3: 3, L4: 4 } as const;

export type SkillPolicyDecision =
  | { allowed: true }
  | { allowed: false; code: string; reason: string };

export function checkSkillPolicy(
  candidate: SkillCandidate,
  context: SkillRuntimeContext,
): SkillPolicyDecision {
  if (candidate.definition.id !== candidate.version.skillId ||
    candidate.version.manifest.id !== candidate.definition.id ||
    candidate.version.manifest.version !== candidate.version.version) {
    return {
      allowed: false,
      code: "SKILL_VERSION_INVALID",
      reason: "Skill 定义、版本和 Manifest 不一致。",
    };
  }
  if (riskRank[candidate.version.manifest.riskLevel] > riskRank.L0) {
    return {
      allowed: false,
      code: "RISK_LEVEL_REQUIRES_AUTHORIZATION",
      reason: "当前运行时只允许自动执行 L0 Skill。",
    };
  }
  if (candidate.version.manifest.kind !== "prompt") {
    return {
      allowed: false,
      code: "RUNTIME_NOT_IMPLEMENTED",
      reason: "当前运行面只支持 Prompt Skill。",
    };
  }
  if (!candidate.version.manifest.scopes.includes(
    context.scope ?? "single_chat",
  )) {
    return {
      allowed: false,
      code: "SCOPE_NOT_SUPPORTED",
      reason: "该 Skill 未声明单聊场景。",
    };
  }
  if (context.safety.boundaryAction !== "continue") {
    return {
      allowed: false,
      code: "SAFETY_BOUNDARY",
      reason: "安全策略优先，当前 Skill 不能改变安全边界。",
    };
  }
  if ((candidate.version.manifest.permissions ?? []).length > 0) {
    return {
      allowed: false,
      code: "PERMISSION_REQUIRED",
      reason: "当前会话没有可供 Prompt Skill 使用的外部权限。",
    };
  }
  return { allowed: true };
}

