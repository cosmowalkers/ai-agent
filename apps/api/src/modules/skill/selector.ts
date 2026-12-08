import {
  SkillSelectionSchema,
  type SkillSelection,
} from "@repo/contracts";
import { getBuiltinSkill, listBuiltinSkills } from "./registry";
import type {
  BuiltinPromptSkill,
  SkillCandidateScore,
  SkillSelectorInput,
} from "./types";

const automaticThreshold = 4;
const explicitCommandPattern =
  /^(?:\/skill\s+([a-z0-9]+(?:-[a-z0-9]+)*)|\/([a-z0-9]+(?:-[a-z0-9]+)*))\b/iu;

function normalizeText(text: string) {
  return text
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase();
}

export function readExplicitSkillId(text: string) {
  const match = explicitCommandPattern.exec(normalizeText(text));
  return match?.[1] ?? match?.[2] ?? null;
}

function scoreSkill(
  skill: BuiltinPromptSkill,
  text: string,
): SkillCandidateScore {
  const semanticMatches = skill.matcher.semanticPatterns.reduce(
    (count, pattern) => count + (pattern.test(text) ? 1 : 0),
    0,
  );
  const keywordMatches = skill.matcher.keywords.reduce(
    (count, keyword) =>
      count + (text.includes(keyword.toLocaleLowerCase()) ? 1 : 0),
    0,
  );
  const keywordScore = Math.min(keywordMatches * 2, 8);
  return {
    skill,
    score: semanticMatches * 6 + keywordScore,
    semanticMatches,
    keywordMatches,
  };
}

function sortCandidates(left: SkillCandidateScore, right: SkillCandidateScore) {
  const idOrder =
    left.skill.manifest.id < right.skill.manifest.id
      ? -1
      : left.skill.manifest.id > right.skill.manifest.id
        ? 1
        : 0;
  return (
    right.score - left.score ||
    right.skill.manifest.priority - left.skill.manifest.priority ||
    idOrder
  );
}

export function selectSkill({
  text,
  scope,
}: SkillSelectorInput): SkillSelection | null {
  const normalizedText = normalizeText(text);
  if (!normalizedText) return null;

  const explicitId = readExplicitSkillId(normalizedText);
  if (explicitId) {
    const explicitSkill = listBuiltinSkills(scope).find(
      (skill) => skill.manifest.id === explicitId,
    );
    if (!explicitSkill) {
      return null;
    }
    return SkillSelectionSchema.parse({
      id: explicitSkill.manifest.id,
      version: explicitSkill.manifest.version,
      kind: explicitSkill.manifest.kind,
      scope,
      score: 100,
      trigger: "explicit",
      reason: "用户通过显式 Skill 命令选择了该能力。",
    });
  }

  const selected = listBuiltinSkills(scope)
    .map((skill) => scoreSkill(skill, normalizedText))
    .filter((candidate) => candidate.score >= automaticThreshold)
    .sort(sortCandidates)[0];
  if (!selected) return null;

  return SkillSelectionSchema.parse({
    id: selected.skill.manifest.id,
    version: selected.skill.manifest.version,
    kind: selected.skill.manifest.kind,
    scope,
    score: selected.score,
    trigger: "rule",
    reason: `命中 ${selected.semanticMatches} 个语义模式和 ${selected.keywordMatches} 个关键词。`,
  });
}

export function getSkillForSelection(selection: SkillSelection) {
  const skill = getBuiltinSkill(selection.id);
  if (
    !skill ||
    !skill.manifest.enabledByDefault ||
    skill.manifest.version !== selection.version ||
    !skill.manifest.scopes.includes(selection.scope)
  ) {
    return null;
  }
  return skill;
}

