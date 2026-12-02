import type {
  SkillManifest,
  SkillScope,
  SkillSelection,
} from "@repo/contracts";

export type SkillMatcher = {
  semanticPatterns: readonly RegExp[];
  keywords: readonly string[];
};

export type BuiltinPromptSkill = {
  manifest: SkillManifest;
  instruction: string;
  matcher: SkillMatcher;
};

export type SkillCandidateScore = {
  skill: BuiltinPromptSkill;
  score: number;
  semanticMatches: number;
  keywordMatches: number;
};

export type SkillSelectorInput = {
  text: string;
  scope: SkillScope;
};

export type { SkillManifest, SkillScope, SkillSelection };
