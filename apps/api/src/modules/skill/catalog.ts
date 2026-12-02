import { and, eq, inArray } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { skillDefinitions, skillVersions } from "@/db/schema";
import { builtinSkillEntries } from "./manifest";
import type { BuiltinSkillEntry } from "./manifest";
import type { SkillDefinition, SkillVersion } from "./types";

const initializedDatabases = new WeakSet<object>();

export async function ensureBuiltinSkillCatalog(db: ApiDb) {
  if (initializedDatabases.has(db.$client)) return;
  for (const entry of builtinSkillEntries) {
    const nowMs = Date.now();
    await db
      .insert(skillDefinitions)
      .values({
        ...entry.definition,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      })
      .onConflictDoUpdate({
        target: skillDefinitions.id,
        set: {
          name: entry.definition.name,
          description: entry.definition.description,
          kind: entry.definition.kind,
          owner: entry.definition.owner,
          status: entry.definition.status,
          currentVersion: entry.definition.currentVersion,
          updatedAtMs: nowMs,
        },
      })
      .run();

    await db
      .insert(skillVersions)
      .values({
        id: `${entry.version.skillId}@${entry.version.version}`,
        skillId: entry.version.skillId,
        version: entry.version.version,
        manifestJson: JSON.stringify(entry.version.manifest),
        contentDigest: entry.version.contentDigest,
        runtimeEntry: entry.version.runtimeEntry,
        releasedAtMs: entry.version.releasedAtMs,
      })
      .onConflictDoUpdate({
        target: skillVersions.id,
        set: {
          manifestJson: JSON.stringify(entry.version.manifest),
          contentDigest: entry.version.contentDigest,
          runtimeEntry: entry.version.runtimeEntry,
        },
      })
      .run();
  }
  initializedDatabases.add(db.$client);
}

export function getBuiltinSkillEntry(skillId: string): BuiltinSkillEntry | null {
  return builtinSkillEntries.find((entry) => entry.definition.id === skillId) ?? null;
}

export function toSkillDefinition(row: typeof skillDefinitions.$inferSelect): SkillDefinition {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    kind: row.kind as SkillDefinition["kind"],
    owner: row.owner as SkillDefinition["owner"],
    status: row.status as SkillDefinition["status"],
    currentVersion: row.currentVersion,
  };
}

export function parseSkillVersion(
  row: typeof skillVersions.$inferSelect,
): SkillVersion | null {
  try {
    const manifest = JSON.parse(row.manifestJson);
    return {
      skillId: row.skillId,
      version: row.version,
      manifest,
      contentDigest: row.contentDigest,
      runtimeEntry: row.runtimeEntry,
      releasedAtMs: row.releasedAtMs,
    };
  } catch {
    return null;
  }
}

export async function listPublishedSkillCatalog(db: ApiDb) {
  await ensureBuiltinSkillCatalog(db);
  const rows = await db
    .select({ definition: skillDefinitions, version: skillVersions })
    .from(skillDefinitions)
    .innerJoin(skillVersions, eq(skillVersions.skillId, skillDefinitions.id))
    .where(eq(skillDefinitions.status, "published"))
    .all();
  return rows
    .map(({ definition, version }) => {
      const parsed = parseSkillVersion(version);
      return parsed ? { definition: toSkillDefinition(definition), version: parsed } : null;
    })
    .filter((row): row is { definition: SkillDefinition; version: SkillVersion } => row !== null);
}

export async function loadPublishedBuiltinSkills(
  db: ApiDb,
  skillIds: string[],
) {
  await ensureBuiltinSkillCatalog(db);
  if (skillIds.length === 0) return [];
  const rows = await db
    .select({ definition: skillDefinitions, version: skillVersions })
    .from(skillDefinitions)
    .innerJoin(skillVersions, eq(skillVersions.skillId, skillDefinitions.id))
    .where(and(
      eq(skillDefinitions.status, "published"),
      inArray(skillDefinitions.id, skillIds),
    ))
    .all();
  return rows
    .map(({ definition, version }) => {
      const parsed = parseSkillVersion(version);
      return parsed ? { definition: toSkillDefinition(definition), version: parsed } : null;
    })
    .filter((row): row is { definition: SkillDefinition; version: SkillVersion } => row !== null);
}

