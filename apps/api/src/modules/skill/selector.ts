import type {
  SkillCandidate,
  SkillSelection,
  SkillRuntimeContext,
} from "./types";

const explicitSkillPattern = /^\/skill\s+([a-z0-9][a-z0-9-]{0,119})\b/iu;

const decisionPatterns = [
  /怎么选/u,
  /如何选择/u,
  /不知道.*(选|决定|取舍)/u,
  /两个.*(机会|方案|选择|工作)/u,
  /(比较|权衡|取舍).*(选择|方案|机会)/u,
  /该不该/u,
  /纠结.*(选|决定)/u,
];

function explicitSkillId(userText: string) {
  return explicitSkillPattern.exec(userText)?.[1] ?? null;
}

function matchesDecisionClarification(userText: string) {
  return decisionPatterns.some((pattern) => pattern.test(userText));
}

export function shouldInspectSkill(
  userText: string,
  intent: SkillRuntimeContext["intent"],
  hasActiveSession = false,
) {
  return Boolean(explicitSkillId(userText)) ||
    hasActiveSession ||
    matchesDecisionClarification(userText) ||
    intent?.primary === "relationship_advice" ||
    intent?.primary === "date_or_activity_planning";
}

/**
 * Selects at most one primary Skill. It only sees candidates' manifests and
 * the small intent/safety summary; instruction resources are loaded later.
 */
export function selectPrimarySkill(
  candidates: SkillCandidate[],
  context: SkillRuntimeContext,
): SkillSelection | null {
  if (
    context.safety.boundaryAction !== "continue" ||
    context.safety.category !== "normal"
  ) {
    return null;
  }

  const explicit = explicitSkillId(context.userText);
  if (explicit) {
    const candidate = candidates.find(
      (item) => item.definition.id === explicit,
    );
    if (!candidate) return null;
    return {
      candidate,
      trigger: "explicit",
      reason: "用户通过显式 Skill 命令选择了该能力。",
      candidateCount: candidates.length,
    };
  }

  if (context.activeSkillId) {
    const active = candidates.find(
      (item) => item.definition.id === context.activeSkillId,
    );
    if (active) {
      return {
        candidate: active,
        trigger: "rule",
        reason: "当前消息正在继续已有的 Skill Session。",
        candidateCount: candidates.length,
      };
    }
  }

  const decision = candidates
    .filter((item) => item.definition.id === "decision-clarification")
    .find((item) => {
      const primary = context.intent?.primary;
      return matchesDecisionClarification(context.userText) ||
        primary === "relationship_advice" ||
        primary === "date_or_activity_planning";
    });
  if (!decision) return null;
  return {
    candidate: decision,
    trigger: "rule",
    reason: "当前消息命中决策澄清的确定性场景规则。",
    candidateCount: candidates.length,
  };
}

