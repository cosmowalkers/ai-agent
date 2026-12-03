import type { SkillScope } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { skillDefinitions, skillVersions } from "@/db/schema";
import { longTermGoalPlanning } from "./workflows/long-term-goal-planning";
import type {
  WorkflowSelection,
  WorkflowSkillDefinition,
} from "./workflow-types";

const definitions = [longTermGoalPlanning] as const;
const registry = new Map(
  definitions.map((definition) => [
    `${definition.manifest.id}@${definition.manifest.version}`,
    definition,
  ]),
);

export const workflowRegistry = definitions;

export async function ensureWorkflowCatalog(db: ApiDb) {
  const nowMs = Date.now();
  for (const definition of definitions) {
    await db.insert(skillDefinitions).values({
      id: definition.manifest.id,
      name: definition.manifest.name,
      description: definition.manifest.description,
      kind: definition.manifest.kind,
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
        kind: definition.manifest.kind,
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
      runtimeEntry: "apps/api/src/modules/skill/workflows/long-term-goal-planning.ts",
      releasedAtMs: nowMs,
    }).onConflictDoNothing().run();
  }
}

export function getWorkflowDefinition(id: string, version: string) {
  return registry.get(`${id}@${version}`) ?? null;
}

function explicitId(text: string) {
  const match = /^(?:\/skill\s+|\/)([a-z0-9]+(?:-[a-z0-9]+)*)\b/iu.exec(text.trim());
  return match?.[1]?.toLocaleLowerCase() ?? null;
}

export function selectWorkflow(params: {
  text: string;
  scope: SkillScope;
}): WorkflowSelection | null {
  const text = params.text.normalize("NFKC").replace(/\s+/gu, " ").trim();
  if (!text || params.scope !== "single_chat") return null;
  const requested = explicitId(text);
  if (requested) {
    const definition = definitions.find(
      (item) => item.manifest.id === requested && item.manifest.enabledByDefault,
    );
    return definition
      ? {
          definition,
          scope: params.scope,
          trigger: "explicit",
          score: 100,
          reason: "用户通过显式 Workflow 命令选择了该能力。",
        }
      : null;
  }
  const definition = definitions
    .filter((item) => item.manifest.enabledByDefault && item.match(text))
    .sort((a, b) => b.manifest.priority - a.manifest.priority || a.manifest.id.localeCompare(b.manifest.id))[0];
  return definition
    ? {
        definition,
        scope: params.scope,
        trigger: "rule",
        score: 6,
        reason: "命中长期周期与规划目标的确定性语义模式。",
      }
    : null;
}
