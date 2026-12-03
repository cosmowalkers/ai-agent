import {
  SkillManifestSchema,
  type SkillManifest,
  type SkillScope,
} from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { skillDefinitions, skillVersions } from "@/db/schema";
import { activeListeningSkill } from "./skills/active-listening";
import { decisionClarifierSkill } from "./skills/decision-clarifier";
import { goalBreakdownSkill } from "./skills/goal-breakdown";
import { groupRoundtableSkill } from "./skills/group-roundtable";
import type { BuiltinPromptSkill } from "./types";

const builtinDefinitions: readonly BuiltinPromptSkill[] = [
  activeListeningSkill,
  decisionClarifierSkill,
  goalBreakdownSkill,
  groupRoundtableSkill,
];

function validateRegistry(
  definitions: readonly BuiltinPromptSkill[],
): readonly BuiltinPromptSkill[] {
  const ids = new Set<string>();
  return definitions.map((definition) => {
    const manifest = SkillManifestSchema.parse(definition.manifest);
    if (manifest.kind !== "prompt") {
      throw new Error(
        `第一阶段 Registry 只允许 Prompt Skill：${manifest.id}`,
      );
    }
    if (ids.has(manifest.id)) {
      throw new Error(`Skill Registry 存在重复 ID：${manifest.id}`);
    }
    ids.add(manifest.id);
    if (!definition.instruction.trim()) {
      throw new Error(`Skill 缺少过程指令：${manifest.id}`);
    }
    return { ...definition, manifest };
  });
}

export const builtinSkillRegistry = validateRegistry(builtinDefinitions);

export function listBuiltinSkills(scope?: SkillScope) {
  return builtinSkillRegistry.filter(
    (skill) =>
      skill.manifest.enabledByDefault &&
      (!scope || skill.manifest.scopes.includes(scope)),
  );
}

export function getBuiltinSkill(id: string) {
  return builtinSkillRegistry.find((skill) => skill.manifest.id === id) ?? null;
}

export function createBuiltinSkillRegistry(
  definitions: readonly BuiltinPromptSkill[],
) {
  return validateRegistry(definitions);
}

export async function ensurePromptCatalog(db: ApiDb) {
  const nowMs = Date.now();
  for (const skill of builtinSkillRegistry) {
    await db.insert(skillDefinitions).values({
      id: skill.manifest.id,
      name: skill.manifest.name,
      description: skill.manifest.description,
      kind: "prompt",
      owner: "system",
      status: "published",
      currentVersion: skill.manifest.version,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    }).onConflictDoUpdate({
      target: skillDefinitions.id,
      set: {
        name: skill.manifest.name,
        description: skill.manifest.description,
        kind: "prompt",
        status: "published",
        currentVersion: skill.manifest.version,
        updatedAtMs: nowMs,
      },
    }).run();
    await db.insert(skillVersions).values({
      id: `${skill.manifest.id}@${skill.manifest.version}`,
      skillId: skill.manifest.id,
      version: skill.manifest.version,
      manifestJson: JSON.stringify(skill.manifest),
      contentDigest: `${skill.manifest.id}:${skill.manifest.version}`,
      runtimeEntry: "apps/api/src/modules/skill/registry.ts",
      releasedAtMs: nowMs,
    }).onConflictDoNothing().run();
  }
}
