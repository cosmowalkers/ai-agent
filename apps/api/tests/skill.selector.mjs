import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-selector-"));

try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/skill/registry";',
        'export * from "./src/modules/skill/selector";',
        'export * from "./src/modules/skill/prompt";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "selector.mjs"),
    logLevel: "silent",
  });
  const {
    builtinSkillRegistry,
    createBuiltinSkillRegistry,
    selectSkill,
    buildSkillPrompt,
  } = await import(pathToFileURL(join(temp, "selector.mjs")));

  assert.equal(builtinSkillRegistry.length, 4);
  assert.deepEqual(
    selectSkill({ text: "今天午饭吃了面。", scope: "single_chat" }),
    null,
  );
  assert.equal(
    selectSkill({
      text: "两个工作机会我都喜欢，不知道怎么选。",
      scope: "single_chat",
    })?.id,
    "decision-clarifier",
  );
  assert.equal(
    selectSkill({
      text: "我想学英语但无从下手，帮我做个计划。",
      scope: "single_chat",
    })?.id,
    "goal-breakdown",
  );
  assert.equal(
    selectSkill({
      text: "你先听我说，别急着给建议，我最近很难过。",
      scope: "single_chat",
    })?.id,
    "active-listening",
  );
  assert.equal(
    selectSkill({
      text: "大家分别从不同角度说说看法。",
      scope: "group_chat",
    })?.id,
    "group-roundtable",
  );
  assert.equal(
    selectSkill({
      text: "/group-roundtable 大家分别说说。",
      scope: "single_chat",
    }),
    null,
  );
  const explicit = selectSkill({
    text: "/skill decision-clarifier 我该怎么选？",
    scope: "single_chat",
  });
  assert.equal(explicit?.trigger, "explicit");
  assert.equal(explicit?.score, 100);
  assert.equal(
    selectSkill({
      text: "/decision-clarifier 我该怎么选？",
      scope: "single_chat",
    })?.id,
    "decision-clarifier",
  );
  assert.match(buildSkillPrompt(explicit), /不要向用户暴露/u);
  assert.throws(
    () =>
      createBuiltinSkillRegistry([
        {
          ...builtinSkillRegistry[0],
          manifest: { ...builtinSkillRegistry[0].manifest, kind: "tool" },
        },
      ]),
    /只允许 Prompt Skill/u,
  );
  assert.throws(
    () =>
      createBuiltinSkillRegistry([
        builtinSkillRegistry[0],
        builtinSkillRegistry[0],
      ]),
    /重复 ID/u,
  );
  console.log(
    "PASS: Prompt Skill registry and selector cover default, explicit, scope, ranking and validation branches.",
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
