import { SkillManifestSchema } from "@repo/contracts";
import type { BuiltinPromptSkill } from "../types";

export const activeListeningSkill: BuiltinPromptSkill = {
  manifest: SkillManifestSchema.parse({
    id: "active-listening",
    version: "1.0.0",
    name: "主动倾听",
    description:
      "先接住用户的倾诉和情绪，在用户需要时再提供克制、具体的支持。",
    kind: "prompt",
    scopes: ["single_chat", "group_chat"],
    triggerExamples: [
      "你先听我说，别急着给建议",
      "我最近很难过，只想找个人说说",
      "我有点孤独和混乱，想先倾诉一下",
    ],
    priority: 70,
    enabledByDefault: true,
  }),
  instruction: [
    "当前任务方法：主动倾听。",
    "先用自己的话复述用户正在经历的事实与情绪，再给出具体、克制的确认，让用户感到被听见。",
    "如果用户明确只想倾诉、暂时不要建议，不要主动给方案或把谈话变成问题解决。",
    "每次最多追问一个容易回答的问题；用户没有要求展开时，保持低压力和适度简短。",
    "不要进行心理诊断，不把自己表达成用户唯一的支持来源，也不要使用诱导依赖的表达。",
  ].join("\n"),
  matcher: {
    semanticPatterns: [
      /别急着(?:给|提|讲)建议/u,
      /只想(?:找个人)?(?:倾诉|说说|聊聊)/u,
      /先听我说/u,
      /(?:很|好|特别)?(?:难过|孤独|委屈|崩溃|混乱|无助)/u,
    ],
    keywords: ["倾诉", "听我说", "难过", "孤独", "委屈", "混乱", "无助"],
  },
};
