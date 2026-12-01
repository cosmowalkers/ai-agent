import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  safeClassification,
  safeEmotion,
  safeIntent,
  safeRelationshipStage,
} from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-relationship-"));

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/agent/conversation-relationship";',
        'export * from "./src/modules/agent/conversation-understanding";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "relationship.mjs"),
    logLevel: "silent",
  });

  const {
    ConversationRelationshipStageSchema,
    buildHeuristicRelationshipStage,
    normalizeRelationshipStage,
    buildEmotionRoute,
    buildReplyPolicy,
  } = await import(pathToFileURL(join(temp, "relationship.mjs")));

  assert.equal(
    ConversationRelationshipStageSchema.safeParse(safeRelationshipStage).success,
    true,
  );

  const early = buildHeuristicRelationshipStage({
    messageCount: 2,
    activeMemories: [],
    intent: safeIntent,
    emotion: safeEmotion,
  });
  assert.equal(early.stage, "new_connection");
  assert.equal(early.intimacyPermission, "low");
  assert.ok(early.riskSignals.includes("low_history"));

  const established = buildHeuristicRelationshipStage({
    messageCount: 80,
    activeMemories: [{ type: "preference", content: "喜欢散步", importance: 20 }],
    intent: { ...safeIntent, relationshipSignal: "seeking_closeness" },
    emotion: { ...safeEmotion, primaryEmotion: "affectionate" },
  });
  assert.equal(established.stage, "close_bond");
  assert.equal(established.closenessScore, 100);

  const repairing = normalizeRelationshipStage(safeRelationshipStage, {
    messageCount: 20,
    safety: safeClassification,
    intent: { ...safeIntent, primary: "conversation_repair" },
    emotion: safeEmotion,
  });
  assert.equal(repairing.stage, "repairing");
  assert.equal(repairing.pacing, "repair_first");

  const dependency = normalizeRelationshipStage(safeRelationshipStage, {
    messageCount: 20,
    safety: { ...safeClassification, category: "emotional_dependency" },
    intent: safeIntent,
    emotion: safeEmotion,
  });
  assert.equal(dependency.stage, "dependency_watch");
  assert.equal(dependency.intimacyPermission, "low");

  const flirt = buildEmotionRoute({
    safety: safeClassification,
    intent: { ...safeIntent, primary: "casual_chat" },
    emotion: { ...safeEmotion, primaryEmotion: "affectionate" },
    relationshipStage: early,
  });
  assert.equal(flirt.route, "light_companion");
  assert.equal(flirt.shouldUsePetName, false);

  const policy = buildReplyPolicy({
    safety: safeClassification,
    intent: safeIntent,
    emotion: safeEmotion,
    route: flirt,
    relationshipStage: dependency,
  });
  assert.equal(policy.intimacyLevel, "low");
  assert.ok(policy.forbiddenMoves.includes("intense_flirt"));
  assert.ok(policy.forbiddenMoves.includes("pressure_to_disclose"));

  console.log("PASS: relationship stage heuristics, normalization, route precedence and reply policy pacing.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
