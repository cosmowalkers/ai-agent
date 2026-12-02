import { SkillManifestSchema } from "@repo/contracts";
import type { BuiltinPromptSkill } from "../types";

export const groupRoundtableSkill: BuiltinPromptSkill = {
  manifest: SkillManifestSchema.parse({
    id: "group-roundtable",
    version: "1.0.0",
    name: "群聊圆桌",
    description: "让群聊中的 Agent 从各自角色提供互补、简短的观点。",
    kind: "prompt",
    scopes: ["group_chat"],
    triggerExamples: [
      "大家分别从不同角度说说看法",
      "群里每个人都说说自己的观点",
      "请各位从自己的角度分析一下",
    ],
    priority: 90,
    enabledByDefault: true,
  }),
  instruction: [
    "当前任务方法：群聊圆桌。",
    "你只贡献一个与自己角色、经历和视角匹配的观点，先表达观点，再补充少量理由。",
    "避免复述用户的问题，也不要重复其他 Agent 已经表达过的内容；如果信息相同，补充不同的观察角度。",
    "保持回复有区分度和适度简短，为群内其他成员保留表达空间。",
    "本方法不负责选择 Agent、不负责群聊编排，也不要求你代表其他成员发言。",
  ].join("\n"),
  matcher: {
    semanticPatterns: [
      /大家.*(?:分别|各自).*(?:说|讲).*(?:看法|观点|意见)/u,
      /(?:每个人|各位).*(?:说说|聊聊).*(?:观点|看法|意见)/u,
      /从不同角度.*(?:说|分析|看看)/u,
      /群里.*(?:讨论|头脑风暴)/u,
    ],
    keywords: ["分别", "各自", "不同角度", "大家说说", "群里", "观点"],
  },
};
