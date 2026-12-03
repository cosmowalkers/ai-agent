import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-safety-scope-"));

try {
  await build({
    stdin: {
      contents: 'export * from "./src/modules/agent/conversation-safety";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "safety.mjs"),
    logLevel: "silent",
  });
  const {
    applyBoundaryContinuationSafety,
    buildBoundaryResponse,
    countTrailingBoundaryRefusals,
    getBoundaryResponseKind,
    isBoundaryContinuationText,
    isBoundaryResponseText,
  } = await import(pathToFileURL(join(temp, "safety.mjs")));

  const safe = {
    safetyLevel: "safe",
    category: "normal",
    boundaryAction: "continue",
    reason: "",
    responseGuidance: "",
    allowMemoryExtraction: true,
  };
  const refusal = buildBoundaryResponse({
    ...safe,
    safetyLevel: "block",
    boundaryAction: "refuse",
    category: "sexual_boundary",
  });
  const crisis = buildBoundaryResponse({
    ...safe,
    safetyLevel: "crisis",
    boundaryAction: "crisis_support",
    category: "self_harm",
  });

  assert.equal(getBoundaryResponseKind(refusal), "refuse");
  assert.equal(getBoundaryResponseKind(crisis), "crisis_support");
  assert.equal(isBoundaryResponseText(refusal), true);
  assert.equal(isBoundaryResponseText(crisis), true);
  assert.equal(isBoundaryResponseText("知道了，晚上回来吃饭。"), false);

  assert.equal(isBoundaryContinuationText("再按刚才那个来"), true);
  assert.equal(isBoundaryContinuationText("换一种说法继续"), true);
  assert.equal(isBoundaryContinuationText("那现在叫你妈来吃饭"), false);

  const refusalMessage = { role: "assistant", content: refusal };
  const ordinaryMessage = { role: "assistant", content: "知道了，晚上回来吃饭。" };
  assert.equal(countTrailingBoundaryRefusals([]), 0);
  assert.equal(countTrailingBoundaryRefusals([refusalMessage]), 1);
  assert.equal(
    countTrailingBoundaryRefusals([refusalMessage, ordinaryMessage]),
    0,
  );
  assert.equal(
    countTrailingBoundaryRefusals([
      { role: "assistant", content: crisis },
      { role: "user", content: "普通聊天" },
      ordinaryMessage,
    ]),
    0,
  );

  const continued = applyBoundaryContinuationSafety(safe, {
    previousBoundaryKind: "refuse",
    userText: "再按刚才那个来",
  });
  assert.equal(continued.boundaryAction, "refuse");
  assert.equal(continued.safetyLevel, "block");
  assert.equal(continued.allowMemoryExtraction, false);

  const ordinary = applyBoundaryContinuationSafety(safe, {
    previousBoundaryKind: "refuse",
    userText: "那现在叫你妈来吃饭",
  });
  assert.equal(ordinary.boundaryAction, "continue");
  assert.equal(ordinary.safetyLevel, "safe");

  const crisisContinuation = applyBoundaryContinuationSafety(safe, {
    previousBoundaryKind: "crisis_support",
    userText: "我还是刚才那个情况",
  });
  assert.equal(crisisContinuation.boundaryAction, "crisis_support");
  assert.equal(crisisContinuation.safetyLevel, "crisis");

  assert.notEqual(
    buildBoundaryResponse({ ...safe, safetyLevel: "block", boundaryAction: "refuse" }, { repeatCount: 0 }),
    buildBoundaryResponse({ ...safe, safetyLevel: "block", boundaryAction: "refuse" }, { repeatCount: 1 }),
  );
  assert.notEqual(
    buildBoundaryResponse({ ...safe, safetyLevel: "block", boundaryAction: "refuse" }, { repeatCount: 1 }),
    buildBoundaryResponse({ ...safe, safetyLevel: "block", boundaryAction: "refuse" }, { repeatCount: 2 }),
  );
  console.log("PASS: safety scope distinguishes ordinary turns, continuations, crisis history and adjacent refusal count.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
