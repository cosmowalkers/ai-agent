import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(resolve(root, "../api/package.json"));
const { build } = require("esbuild");
const temp = await mkdtemp(join(tmpdir(), "streaming-text-"));

try {
  await build({
    stdin: {
      contents: 'export * from "./app/chat/streaming-text";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "streaming-text.mjs"),
    logLevel: "silent",
  });
  const { nextStreamingText } = await import(pathToFileURL(join(temp, "streaming-text.mjs")));
  assert.equal(nextStreamingText("", "已确认并保存计划 v1", 4), "已确认并");
  assert.equal(nextStreamingText("已确认并", "已确认并保存计划 v1", 4), "已确认并保存计划");
  assert.equal(nextStreamingText("", "爸爸🙂今天好", 5), "爸爸🙂今天");
  assert.equal(nextStreamingText("旧回复", "新回复", 4), "新回复");
  console.log("PASS: large Workflow replies can be revealed in bounded Unicode-safe chunks.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
