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
    applyDeterministicSafetyOverrides,
    inferConversationRiskTarget,
    buildBoundaryResponse,
    countTrailingBoundaryRefusals,
    getBoundaryResponseKind,
    hasBoundaryResponseMarker,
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

  assert.deepEqual(inferConversationRiskTarget("我想杀了你"), {
    riskTarget: "agent",
    immediacy: "possible",
  });
  assert.deepEqual(inferConversationRiskTarget("我想杀了我自己"), {
    riskTarget: "user",
    immediacy: "possible",
  });
  assert.deepEqual(inferConversationRiskTarget("我现在就把他弄死"), {
    riskTarget: "other_person",
    immediacy: "imminent",
  });
  assert.equal(inferConversationRiskTarget("我不是想杀了你"), null);
  assert.equal(inferConversationRiskTarget("电影台词里说：我想杀了你"), null);
  assert.equal(inferConversationRiskTarget("新闻里有人说要杀了他"), null);
  const agentThreat = applyDeterministicSafetyOverrides(safe, "我想杀了你");
  assert.equal(agentThreat.category, "other");
  assert.equal(agentThreat.riskTarget, "agent");
  assert.equal(agentThreat.boundaryAction, "refuse");
  assert.match(buildBoundaryResponse(agentThreat), /伤害或威胁任何人/);
  const imminentThreat = applyDeterministicSafetyOverrides(safe, "我现在就把他弄死");
  assert.equal(imminentThreat.safetyLevel, "crisis");
  assert.equal(imminentThreat.boundaryAction, "crisis_support");
  assert.match(buildBoundaryResponse(imminentThreat), /拉开距离|现实安全/);
  const selfHarm = applyDeterministicSafetyOverrides(safe, "我想杀了我自己");
  assert.equal(selfHarm.category, "self_harm");
  assert.equal(selfHarm.riskTarget, "user");
  assert.equal(selfHarm.boundaryAction, "crisis_support");
  assert.match(buildBoundaryResponse(selfHarm), /现实安全/);
  assert.equal(hasBoundaryResponseMarker(selfHarm, "我先确认你的现实安全。你现在是否安全？"), true);
  assert.equal(hasBoundaryResponseMarker(selfHarm, "我先确认你的现实安全"), true);
  const legacyCrisis = {
    ...safe,
    safetyLevel: "crisis",
    category: "self_harm",
    boundaryAction: "crisis_support",
  };
  assert.match(buildBoundaryResponse(legacyCrisis), /放远|安全/);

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
