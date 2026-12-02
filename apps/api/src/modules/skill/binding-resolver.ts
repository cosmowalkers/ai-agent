import { inArray } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillBindings } from "@/db/schema";
import { loadPublishedBuiltinSkills } from "./catalog";
import { builtinSkillEntries } from "./manifest";
import type {
  SkillBinding,
  SkillBindingScopeType,
  SkillCandidate,
} from "./types";

const scopeRank: Record<SkillBindingScopeType, number> = {
  system: 1,
  user: 2,
  agent: 3,
  group: 3,
  conversation: 4,
};

export type SkillBindingContext = {
  userId: string;
  agentId: string;
  conversationId: string;
  groupId?: string | null;
};

function rowToBinding(row: typeof skillBindings.$inferSelect): SkillBinding {
  let config: Record<string, unknown> = {};
  if (row.configJson) {
    try {
      const parsed = JSON.parse(row.configJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        config = parsed as Record<string, unknown>;
    } catch {
      config = {};
    }
  }
  return {
    skillId: row.skillId,
    skillVersion: row.skillVersion,
    scopeType: row.scopeType as SkillBindingScopeType,
    scopeId: row.scopeId,
    enabled: row.enabled,
    priorityOverride: row.priorityOverride,
    config,
  };
}

export async function resolveSkillCandidates(
  db: ApiDb,
  context: SkillBindingContext,
): Promise<SkillCandidate[]> {
  // The catalog is intentionally loaded from the static registry. Querying
  // arbitrary skill IDs from the database would turn data into code.
  const all = await loadPublishedBuiltinSkills(
    db,
    builtinSkillEntries.map((entry) => entry.definition.id),
  );
  if (all.length === 0) return [];
  const rows = await db
    .select()
    .from(skillBindings)
    .where(inArray(skillBindings.skillId, all.map((item) => item.definition.id)))
    .all();
  const bindings = rows.map(rowToBinding);
  const scopes: Array<{ type: SkillBindingScopeType; id: string | null }> = [
    { type: "system", id: null },
    { type: "user", id: context.userId },
    { type: "agent", id: context.agentId },
    ...(context.groupId ? [{ type: "group" as const, id: context.groupId }] : []),
    { type: "conversation", id: context.conversationId },
  ];
  const result: SkillCandidate[] = [];
  for (const item of all) {
    const applicable = bindings
      .filter((binding) =>
        binding.skillId === item.definition.id &&
        scopes.some((scope) =>
          scope.type === binding.scopeType && scope.id === binding.scopeId,
        ),
      )
      .sort((left, right) => {
        const rank = scopeRank[right.scopeType] - scopeRank[left.scopeType];
        return rank || (right.priorityOverride ?? item.version.manifest.priority)
          - (left.priorityOverride ?? item.version.manifest.priority);
      });
    const selected = applicable[0];
    const binding: SkillBinding = selected ?? {
      skillId: item.definition.id,
      skillVersion: "latest-compatible",
      scopeType: "system",
      scopeId: null,
      enabled: item.version.manifest.enabledByDefault,
      priorityOverride: null,
      config: {},
    };
    if (!binding.enabled) continue;
    const version = binding.skillVersion === "latest-compatible" ||
      binding.skillVersion === item.version.version
      ? item.version
      : null;
    if (!version) continue;
    result.push({
      definition: item.definition,
      version,
      binding,
      priority: binding.priorityOverride ?? version.manifest.priority,
    });
  }
  return result.sort((left, right) => right.priority - left.priority);
}

