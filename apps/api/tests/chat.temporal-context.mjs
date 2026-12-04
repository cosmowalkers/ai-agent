import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-temporal-context-"));

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/agent/temporal-context";',
        'export * from "./src/modules/agent/prompt";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "temporal.mjs"),
    logLevel: "silent",
  });
  const {
    buildTemporalContext,
    extractUserTemporalFacts,
    buildAgentChatPrompt,
  } = await import(pathToFileURL(join(temp, "temporal.mjs")));

  const temporal = buildTemporalContext(
    Date.parse("2026-12-04T01:00:00.000Z"),
    "Asia/Shanghai",
  );
  assert.equal(temporal.today, "2026-12-04");
  assert.equal(temporal.tomorrow, "2026-12-05");
  assert.equal(temporal.yesterday, "2026-12-03");
  assert.deepEqual(
    extractUserTemporalFacts(
      [{ role: "user", content: "我的生日是明天，你想吃啥" }],
      temporal,
    ),
    ["当前用户（爸爸）的生日是 2026-12-05。"],
  );

  const prompt = buildAgentChatPrompt({
    agent: {
      name: "周野",
      handle: "cow",
      headline: "test",
      status: "active",
      lastActiveAtMs: null,
      relationship: "你的儿子",
      topic: "家庭",
      chemistry: "test",
      chemistryLabel: "test",
      rhythm: "test",
      profileNote: "test",
    },
    memories: [],
    summary: null,
    history: [{ role: "user", content: "我的生日是明天，你想吃啥" }],
    latestUserText: "今天是几号，天气怎么样",
    safety: {
      safetyLevel: "safe",
      category: "normal",
      boundaryAction: "continue",
      reason: "",
      responseGuidance: "",
      allowMemoryExtraction: true,
    },
    intent: null,
    temporalContext: temporal,
  });
  const system = prompt[0].content;
  assert.match(system, /今天：2026年12月4日/);
  assert.match(system, /明天：2026年12月5日/);
  assert.match(system, /当前用户（爸爸）的生日是 2026-12-05/);
  assert.match(system, /没有接入实时天气服务/);
  assert.match(system, /“我的生日\/我生日”时，“我”指当前用户爸爸/);
  console.log("PASS: temporal dates, user birthday ownership and no-weather fallback are deterministic.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
