import { SkillManifestSchema } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { readExplicitSkillId } from "./selector";
import { skillDefinitions, skillVersions } from "@/db/schema";
import { memoryRecallTool } from "./tools/memory-recall";
import type { ToolSkillDefinition } from "./tool-types";

const definitions = [memoryRecallTool] as const;
const registry = new Map(
  definitions.map((definition) => [
    `${definition.manifest.id}@${definition.manifest.version}`,
    definition,
  ]),
);

for (const definition of definitions) {
  const manifest = SkillManifestSchema.parse(definition.manifest);
  if (manifest.kind !== "tool") throw new Error(`Tool Skill 类型错误：${manifest.id}`);
  if (definition.maxCallsPerTurn < 1 || definition.maxCallsPerTurn > 4) {
    throw new Error(`Tool Skill 调用次数限制无效：${manifest.id}`);
  }
  if (definition.timeoutMs < 100 || definition.timeoutMs > 30_000) {
    throw new Error(`Tool Skill 超时时间无效：${manifest.id}`);
  }
}

export const toolRegistry = definitions;

export async function ensureToolCatalog(db: ApiDb) {
  const nowMs = Date.now();
  for (const definition of definitions) {
    await db.insert(skillDefinitions).values({
      id: definition.manifest.id,
      name: definition.manifest.name,
      description: definition.manifest.description,
      kind: "tool",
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
        kind: "tool",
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
      runtimeEntry: "apps/api/src/modules/skill/tools/memory-recall.ts",
      releasedAtMs: nowMs,
    }).onConflictDoNothing().run();
  }
}

export function getToolDefinition(id: string, version: string) {
  return registry.get(`${id}@${version}`) ?? null;
}

export function selectTool(params: { text: string; scope: "single_chat" | "group_chat" }) {
  if (params.scope !== "single_chat") return null;
  const explicitId = readExplicitSkillId(params.text);
  const selected = definitions
    .filter((definition) => definition.manifest.enabledByDefault &&
      (explicitId ? definition.manifest.id === explicitId : definition.match(params.text)))
    .sort((left, right) =>
      right.manifest.priority - left.manifest.priority ||
      left.manifest.id.localeCompare(right.manifest.id),
    )[0];
  if (!selected) return null;
  return {
    definition: selected,
    trigger: explicitId ? "explicit" as const : "rule" as const,
    reason: "命中记忆回忆语义或显式 Tool Skill 命令。",
  };
}
