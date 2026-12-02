import { SkillManifestSchema } from "@repo/contracts";
import type { BuiltinPromptSkill } from "../types";

export const goalBreakdownSkill: BuiltinPromptSkill = {
  manifest: SkillManifestSchema.parse({
    id: "goal-breakdown",
    version: "1.0.0",
    name: "目标拆解",
    description: "把模糊目标转成少量有顺序、现在就能开始的行动。",
    kind: "prompt",
    scopes: ["single_chat", "group_chat"],
    triggerExamples: [
      "我想学英语但无从下手，帮我做个计划",
      "帮我把准备考试拆成第一周的行动",
      "我有个目标但不知道第一步做什么",
    ],
    priority: 60,
    enabledByDefault: true,
  }),
  instruction: [
    "当前任务方法：目标拆解。",
    "先把用户的模糊目标改写成可以观察的结果，再识别时间、资源和能力等关键约束。",
    "整理三到五个有顺序的动作，并明确用户现在就能完成的最小第一步。",
    "设置一个容易检查的节点，让用户知道何时回来看进展；不要额外制造复杂的管理负担。",
    "计划要贴近用户当前条件，避免用宏大口号或过多任务替代真正的启动。",
  ].join("\n"),
  matcher: {
    semanticPatterns: [
      /无从下手/u,
      /不知道(?:从|该从).*(?:开始|第一步)/u,
      /帮我.*(?:做|制定|拆).*(?:计划|行动|步骤)/u,
      /怎么开始/u,
      /目标.*(?:拆|计划|行动)/u,
      /第一步.*(?:做|开始)/u,
    ],
    keywords: ["计划", "目标", "第一步", "无从下手", "怎么开始", "行动步骤"],
  },
};
