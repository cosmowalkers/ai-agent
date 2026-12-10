import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

test("every public process stage, field and enum value has a readable explanation", async () => {
  const root = resolve(import.meta.dirname, "..");
  const apiRequire = createRequire(join(root, "../api/package.json"));
  const { build } = createRequire(apiRequire.resolve("wrangler"))("esbuild");
  const temp = await mkdtemp(join(tmpdir(), "process-help-test-"));
  try {
    const output = join(temp, "help.mjs");
    await build({
      stdin: {
        contents: 'export * from "./app/chat/process-help"; export * from "@repo/contracts";',
        resolveDir: root,
      },
      bundle: true, platform: "node", format: "esm", outfile: output, logLevel: "silent",
    });
    const {
      getProcessFieldHelp, formatProcessFieldValue, processStageHelp,
      ConversationProcessFieldKeySchema, ConversationProcessStageSchema,
      ConversationProcessEnumValues,
    } = await import(pathToFileURL(output));
    for (const stage of ConversationProcessStageSchema.options) {
      assert.ok(processStageHelp[stage]?.description.length >= 10, `${stage} needs stage help`);
    }
    for (const field of ConversationProcessFieldKeySchema.options) {
      const help = getProcessFieldHelp(field);
      assert.ok(help.label && help.description.length >= 10, `${field} needs field help`);
      const values = ConversationProcessEnumValues[field] ?? [];
      assert.deepEqual(Object.keys(help.values ?? {}).sort(), [...values].sort(), `${field} enum coverage`);
      for (const value of values) {
        const [label, description] = help.values[value];
        assert.ok(label && description.trim().length > 0, `${field}.${value} needs an explanation`);
        assert.notEqual(label, description, `${field}.${value} must explain more than its label`);
      }
    }
    for (const [value, expected] of [["natural", "自然"], ["soft", "柔和"], ["lively", "活跃"]]) {
      assert.equal(formatProcessFieldValue({
        key: "rhythm", label: "节奏", value, displayValue: "其他",
      }), expected, "the raw enum repairs a stale server-side fallback label");
    }
    assert.equal(formatProcessFieldValue({
      key: "skillSelected", label: "是否选中", value: null, displayValue: "本轮未重新选择",
    }), "本轮未重新选择", "a replay must not look like a pending or negative selection");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
