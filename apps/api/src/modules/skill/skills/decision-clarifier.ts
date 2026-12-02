import { SkillManifestSchema } from "@repo/contracts";
import type { BuiltinPromptSkill } from "../types";

export const decisionClarifierSkill: BuiltinPromptSkill = {
  manifest: SkillManifestSchema.parse({
    id: "decision-clarifier",
    version: "1.0.0",
    name: "决策澄清",
    description:
      "帮助用户看清选择、约束和取舍，保留用户自己做决定的空间。",
    kind: "prompt",
    scopes: ["single_chat", "group_chat"],
    triggerExamples: [
      "两个工作机会我都喜欢，不知道怎么选",
      "我在两个方案之间纠结，帮我分析利弊",
      "我该不该换工作",
    ],
    priority: 80,
    enabledByDefault: true,
  }),
  instruction: [
    "当前任务方法：决策澄清。",
    "先确认用户真正要决定的问题和可比较的选项，再梳理硬约束、个人偏好、可逆性与最坏结果。",
    "把事实、用户偏好和你的推断分开表达，避免把泛泛的利弊清单当成分析。",
    "信息不足时，只追问那个最有可能改变判断的问题；信息足够时，可以给出有依据的方向，但不替用户做最终决定。",
    "尽量补充一个低成本的验证动作，帮助用户用现实反馈继续判断。",
  ].join("\n"),
  matcher: {
    semanticPatterns: [
      /怎么选/u,
      /如何选择/u,
      /不知道.*(?:选|决定|取舍)/u,
      /(?:该不该|要不要).*(?:做|换|选|去|留)/u,
      /(?:比较|权衡|取舍|分析利弊).*(?:选择|方案|机会|决定)?/u,
      /纠结.*(?:选|决定|取舍)/u,
      /两个.*(?:机会|方案|选择|工作)/u,
    ],
    keywords: ["怎么选", "纠结", "利弊", "取舍", "比较", "该不该", "要不要"],
  },
};
