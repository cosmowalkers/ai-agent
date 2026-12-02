import type { SkillCandidate } from "./types";

const builtinInstructions: Record<string, string> = {
  "builtin:decision-clarification": [
    "当前任务方法：决策澄清。",
    "先确认用户正在比较的选项，以及用户真正想保护的目标；不要直接替用户宣布答案。",
    "优先询问或整理：每个选项的期待收益、现实约束、不可接受的代价、时间压力和未来可逆性。",
    "如果信息不足，最多提出一个最有价值的澄清问题；如果信息足够，给出结构化比较和取舍。",
    "把事实、用户偏好和你的推断分开表达。可以建议一个下一步验证动作，但把最终决定留给用户。",
    "不要求用户一次提供完整信息，也不要把复杂选择简化成泛泛的利弊清单。",
  ].join("\n"),
};

export function loadSkillInstructions(candidate: SkillCandidate) {
  const resource = candidate.version.manifest.resources?.instructions;
  return resource ? builtinInstructions[resource] ?? "" : "";
}

