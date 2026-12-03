import { SkillManifestSchema } from "@repo/contracts";
import { goalCheckInReminder } from "./backgrounds/goal-check-in-reminder";
import type { BackgroundSkillDefinition } from "./background-types";
import type { ApiDb } from "@/db/client";
import { skillDefinitions, skillVersions } from "@/db/schema";

const definitions = [goalCheckInReminder] as const;
const registry = new Map(
  definitions.map((definition) => [
    `${definition.manifest.id}@${definition.manifest.version}`,
    definition,
  ]),
);

for (const definition of definitions) {
  const manifest = SkillManifestSchema.parse(definition.manifest);
  if (manifest.kind !== "background") {
    throw new Error(`Background Skill 类型错误：${manifest.id}`);
  }
  if (definition.maxAttempts < 1 || definition.maxAttempts > 5) {
    throw new Error(`Background Skill 重试次数无效：${manifest.id}`);
  }
}

export const backgroundRegistry = definitions;

export async function ensureBackgroundCatalog(db: ApiDb) {
  const nowMs = Date.now();
  for (const definition of definitions) {
    await db.insert(skillDefinitions).values({
      id: definition.manifest.id,
      name: definition.manifest.name,
      description: definition.manifest.description,
      kind: "background",
      owner: "system",
      status: "published",
      currentVersion: definition.manifest.version,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    }).onConflictDoUpdate({
      target: skillDefinitions.id,
      set: {
        name: definition.manifest.name,
        description: definition.manifest.description,
        kind: "background",
        status: "published",
        currentVersion: definition.manifest.version,
        updatedAtMs: nowMs,
      },
    }).run();
    await db.insert(skillVersions).values({
      id: `${definition.manifest.id}@${definition.manifest.version}`,
      skillId: definition.manifest.id,
      version: definition.manifest.version,
      manifestJson: JSON.stringify(definition.manifest),
      contentDigest: `${definition.manifest.id}:${definition.manifest.version}`,
      runtimeEntry: "apps/api/src/modules/skill/backgrounds/goal-check-in-reminder.ts",
      releasedAtMs: nowMs,
    }).onConflictDoNothing().run();
  }
}

export function getBackgroundDefinition(id: string, version: string) {
  return registry.get(`${id}@${version}`) ?? null;
}
