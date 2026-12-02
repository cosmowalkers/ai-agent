import { SkillManifestSchema, type SkillManifest } from "./types";

export const decisionClarificationManifest = SkillManifestSchema.parse({
  id: "decision-clarification",
  version: "1.0.0",
  name: "决策澄清",
  description:
    "帮助用户梳理目标、现实约束、不可接受项和选项取舍，保留用户自己的决定权。",
  kind: "prompt",
  riskLevel: "L0",
  scopes: ["single_chat"],
  triggerExamples: [
    "两个工作机会都喜欢，不知道怎么选",
    "我在两个方案之间纠结",
    "帮我比较一下这两个选择",
    "我不知道该不该做这个决定",
  ],
  priority: 80,
  enabledByDefault: true,
  permissions: [],
  conflictsWith: [],
  canComposeWith: [],
  session: {
    supported: true,
    ttlSeconds: 86_400,
  },
  resources: {
    instructions: "builtin:decision-clarification",
  },
});

export type BuiltinSkillEntry = {
  definition: {
    id: string;
    name: string;
    description: string;
    kind: "prompt";
    owner: "system";
    status: "published";
    currentVersion: string;
  };
  version: {
    skillId: string;
    version: string;
    manifest: SkillManifest;
    contentDigest: string;
    runtimeEntry: string;
    releasedAtMs: number;
  };
};

export const builtinSkillEntries: BuiltinSkillEntry[] = [
  {
    definition: {
      id: decisionClarificationManifest.id,
      name: decisionClarificationManifest.name,
      description: decisionClarificationManifest.description,
      kind: "prompt",
      owner: "system",
      status: "published",
      currentVersion: decisionClarificationManifest.version,
    },
    version: {
      skillId: decisionClarificationManifest.id,
      version: decisionClarificationManifest.version,
      manifest: decisionClarificationManifest,
      contentDigest: "builtin-decision-clarification-v1",
      runtimeEntry: "builtin:decision-clarification",
      releasedAtMs: 0,
    },
  },
];

