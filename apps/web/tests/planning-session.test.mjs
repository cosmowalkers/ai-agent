import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(resolve(root, "../api/package.json"));
const { build } = require("esbuild");
const temp = await mkdtemp(join(tmpdir(), "planning-session-"));

try {
  await build({
    stdin: {
      contents: 'export * from "./app/chat/planning-session";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "planning-session.mjs"),
    logLevel: "silent",
  });
  const { shouldDisplayPlanningSession } = await import(pathToFileURL(join(temp, "planning-session.mjs")));
  const base = {
    conversationId: "conversation",
    planning: { plan: { version: 1 } },
  };
  assert.equal(shouldDisplayPlanningSession({ ...base, status: "active" }, "conversation"), true);
  assert.equal(shouldDisplayPlanningSession({ ...base, status: "completed" }, "conversation"), true);
  assert.equal(shouldDisplayPlanningSession({ ...base, status: "cancelled" }, "conversation"), false);
  assert.equal(shouldDisplayPlanningSession({ ...base, status: "expired" }, "conversation"), false);
  assert.equal(shouldDisplayPlanningSession({ ...base, status: "failed" }, "conversation"), false);
  assert.equal(shouldDisplayPlanningSession({ ...base, conversationId: "other", status: "active" }, "conversation"), false);
  console.log("PASS: cancelled, expired and failed planning sessions do not reappear as current chat tasks.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
