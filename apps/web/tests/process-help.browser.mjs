import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import process from "node:process";

// Uses the real chat UI with synthetic RPC responses; no API account or model.
const origin = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname));
const session = execFileSync("agent-browser", ["session", "id", "--scope", "worktree", "--prefix", "process-help"], { encoding: "utf8" }).trim();
const temp = await mkdtemp(join(tmpdir(), "process-help-browser-"));
function browser(...args) {
  const result = JSON.parse(execFileSync("agent-browser", ["--session", session, "--json", ...args], {
    encoding: "utf8", timeout: 60_000,
  }));
  assert.ok(result.success, JSON.stringify(result));
  return result.data;
}
const evaluate = (code) => browser("eval", "-b", Buffer.from(code).toString("base64")).result;
const wait = (code) => browser("wait", "--fn", `Boolean(${code})`);
const stages = {
  receive: [],
  context: [["today", "2026-12-08"], ["tomorrow", "2026-12-09"], ["timeZone", "Asia/Shanghai"], ["shortTermMemoryCount", 4], ["longTermMemoryCount", 0], ["contextSources", ["短期对话"]]],
  safety: [["safetyLevel", "safe"], ["category", "normal"], ["boundaryAction", "continue"], ["riskTarget", "unknown"], ["immediacy", "none"], ["allowMemoryExtraction", true]],
  intent: [["primary", "casual_chat"], ["secondary", ["life_sharing"]], ["confidence", 0.8], ["userNeed", "be_heard"], ["requestedAgentAction", "answer_directly"], ["relationshipSignal", "neutral"], ["shouldClarify", false]],
  emotion: [["primaryEmotion", "tired"], ["secondaryEmotions", ["sad"]], ["intensity", 0.6], ["valence", "negative"], ["arousal", "low"], ["needsComfort", true], ["needsDeescalation", false], ["replyTone", "warm"]],
  relationship: [["stage", "warming_up"], ["relationshipDirection", "warming_up"], ["trustLevel", "medium"], ["stability", "warming"], ["boundaryMode", "careful"], ["intimacyPermission", "low"], ["pacing", "slow_down"], ["riskSignals", ["low_history", "conflict"]]],
  routing: [["route", "warm_comfort"], ["responseLength", "short"], ["shouldAskQuestion", false], ["shouldGiveAdvice", false], ["shouldUsePetName", false], ["shouldMirrorEmotion", true]],
  strategy: [["policy", "warm_companion"], ["sentenceBudget", "1-3"], ["rhythm", "natural"], ["openingMove", "mirror"], ["intimacyLevel", "low"], ["questionLimit", 0], ["adviceLimit", 0], ["allowedMoves", ["mirror_emotion"]], ["forbiddenMoves", ["lecture"]]],
  memory: [["memoryExtractionAllowed", true], ["memoryStatus", "written"], ["memoryWriteMode", "background"], ["memoryWrittenCount", 1], ["sourceMessageLength", 30]],
  generation: [],
  quality: [["status", "pass"], ["sentenceCount", 2], ["questionCount", 0], ["adviceCount", 0], ["violationCount", 0], ["warmth", "pass"], ["roleConsistency", "pass"], ["relevance", "pass"], ["boundaryAdherence", "pass"], ["overLecture", "pass"], ["qualityAction", "kept_original"]],
  finish: [],
};
const hint = (key) => `[data-process-help="${key}"]`;
const tip = (key) => `[data-process-help-content="${key}"]`;
function openHelp(key) {
  browser("focus", hint(key));
  browser("hover", hint(key));
  wait(`document.querySelector('${tip(key)}')`);
  assert.ok(evaluate(`document.querySelector('${tip(key)} > p').textContent.length > 10`), `${key} shows an explanation`);
  assert.ok(evaluate(`(() => { const r = document.querySelector('${tip(key)}').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })()`), `${key} stays in the viewport`);
}
try {
  const fixture = await readFile(new URL("./fixtures/workspace.browser.js", import.meta.url), "utf8");
  const marker = '          controller.enqueue(emit({ type: "text-start", id: assistantId }));';
  assert.ok(fixture.includes(marker));
  const events = `for (const [index, [stage, fields]] of Object.entries(${JSON.stringify(stages)}).entries()) {
    controller.enqueue(emit({type: "data-process", data: {
      version: 1, turnId: assistantId, assistantClientId: assistantId, sequence: index + 1,
      stage, title: stage, status: "completed", summary: "Synthetic process step",
      details: {fields: fields.map(([key, value]) => ({key, label: key, value, ...(key === "rhythm" ? {displayValue: "其他"} : {})}))}
    }}));
  }`;
  const init = join(temp, "fixture.js");
  await writeFile(init, fixture.replace(marker, events + "\n" + marker));
  execFileSync(process.execPath, ["--check", init]);
  browser("--init-script", init, "open", new URL("/chat?c=c0", origin).href);
  browser("set", "viewport", "1280", "900");
  wait('document.querySelectorAll(".assistant-message").length === 2');
  evaluate("window.__webAudit.holdStream = true");
  browser("fill", "#chat-input", "Explain this process");
  browser("press", "Enter");
  wait('document.querySelector(".chat-messages").textContent.includes("Synthetic streaming") && document.querySelector(".assistant-message .process-details-trigger")');
  browser("click", ".process-details-trigger");
  wait('document.querySelectorAll(".process-step-tab").length === 12');
  for (const [stage, fields] of Object.entries(stages)) {
    browser("click", `[data-process-stage="${stage}"]`);
    openHelp(`stage-${stage}`);
    for (const [key] of fields) openHelp(key);
    console.log(`PASS ${stage}: stage and ${fields.length} field explanations`);
  }
  browser("click", '[data-process-stage="strategy"]');
  openHelp("rhythm");
  assert.ok(evaluate(`document.querySelector('${tip("rhythm")}').textContent.includes("不控制逐字显示速度")`));
  assert.equal(evaluate(`document.querySelector('${tip("rhythm")} [data-current="true"] em').textContent`), "自然（当前）");
  assert.equal(evaluate(`document.querySelector('${hint("rhythm")}').parentElement.querySelector(".process-field-value").textContent`), "：自然", "valid rhythm repairs the stale other label in the real UI");
  openHelp("openingMove");
  assert.ok(evaluate(`document.querySelector('${tip("openingMove")}').textContent.includes("听起来你今天很累")`));
  browser("press", "Escape");
  wait(`!document.querySelector('${tip("openingMove")}')`);
  assert.ok(evaluate('Boolean(document.querySelector(".process-inspector"))'), "Escape closes help without closing the dialog");
  browser("press", "Tab");
  browser("press", "Shift+Tab");
  wait(`document.querySelector('${tip("openingMove")}')`);
  browser("press", "Escape");
  console.log("PASS keyboard: focus opens help; Escape leaves the process dialog open");

  browser("set", "viewport", "390", "844");
  browser("click", '[data-process-stage="intent"]');
  openHelp("primary");
  assert.ok(evaluate(`(() => { const list = document.querySelector('${tip("primary")} .process-help-options'); return list.scrollHeight > list.clientHeight && getComputedStyle(list).overflowY === "auto"; })()`), "long enum explanations scroll inside the tooltip");
  assert.ok(evaluate(`(() => { const row = document.querySelector('${tip("primary")} .process-enum-value'); const style = getComputedStyle(row); return style.display === "block" && parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) <= 6; })()`), "enum descriptions keep compact row spacing");
  assert.ok(evaluate(`(() => { const tooltip = document.querySelector('${tip("primary")}'); return tooltip.scrollHeight <= tooltip.clientHeight + 1; })()`), "the tooltip itself does not overflow");
  assert.equal(evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  browser("press", "Escape");
  browser("click", hint("primary"));
  wait(`document.querySelector('${tip("primary")}')`);
  console.log("PASS narrow viewport: readable scrollable enums, no horizontal overflow, and click opens help");
  assert.equal(browser("errors").errors.length, 0);
} catch (error) {
  console.error(browser("snapshot", "-i").snapshot);
  console.error(browser("errors"));
  throw error;
} finally {
  browser("close");
  await rm(temp, { recursive: true, force: true });
}
