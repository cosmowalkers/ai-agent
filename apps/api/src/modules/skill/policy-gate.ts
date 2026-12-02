import type { SkillCandidate, SkillRuntimeContext } from "./types";

export type SkillPolicyDecision =
  | { allowed: true }
  | { allowed: false; code: string; reason: string };

export function checkSkillPolicy(
  candidate: SkillCandidate,
  context: SkillRuntimeContext,
): SkillPolicyDecision {
  if (candidate.version.manifest.kind !== "prompt") {
    return {
      allowed: false,
      code: "RUNTIME_NOT_IMPLEMENTED",
      reason: "当前运行面只支持 Prompt Skill。",
    };
  }
  if (!candidate.version.manifest.scopes.includes("single_chat")) {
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

