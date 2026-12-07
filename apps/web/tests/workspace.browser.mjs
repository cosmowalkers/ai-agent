import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Requires an already running Next server and agent-browser. No API or account needed.
// node tests/workspace.browser.mjs http://localhost:3000 [native-agent-browser-path]
const origin = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Use a local Next server");
const windowsBinary = path.join(path.dirname(process.execPath), "node_modules/agent-browser/bin/agent-browser-win32-x64.exe");
const binary = process.argv[3] ?? (existsSync(windowsBinary) ? windowsBinary : "agent-browser");
const session = `web-regression-${process.pid}`;
const fixturePath = fileURLToPath(new URL("./fixtures/workspace.browser.js", import.meta.url));
function browser(...args) {
  const output = execFileSync(binary, ["--session", session, "--json", ...args], {
    encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"],
  });
  const result = JSON.parse(output);
  assert.ok(result.success, JSON.stringify(result));
  return result.data;
}
const evaluate = (code) => browser("eval", "-b", Buffer.from(code).toString("base64")).result;
const wait = (condition) => browser("wait", "--fn", `Boolean(${condition})`);
const click = (selector) => browser("click", selector);
const tab = (name) => browser("find", "role", "tab", "click", "--name", name);
const button = (name) => browser("find", "role", "button", "click", "--name", name, "--exact");
const check = (condition, label) => {
  assert.equal(evaluate(`Boolean(${condition})`), true, label);
  console.log(`PASS ${label}`);
};
const requests = "window.__webAudit.requests";
const completed = '.assistant-message[data-message-id="a0"]';
const failed = '.assistant-message[data-message-id="a1"]';
const carePrompt = "Synthetic saved care draft";

try {
  browser("--init-script", fixturePath, "open", new URL("/chat?c=c0", origin).href);
  browser("set", "viewport", "1280", "900");
  wait('document.querySelectorAll(".desktop-sidebar .history-row").length === 40 && document.querySelectorAll(".assistant-message").length === 2');
  browser("fill", "#chat-input", "/");
  wait('document.querySelector("#skill-command-menu")');
  check('document.querySelectorAll("#skill-command-menu [role=option]").length === 5', "skill menu: shows current single-chat Prompt, Workflow and Tool skills");
  browser("fill", "#chat-input", "/decision");
  check('document.querySelectorAll("#skill-command-menu [role=option]").length === 1 && document.querySelector("#skill-command-menu").textContent.includes("决策澄清")', "skill menu: filters by skill id");
  browser("press", "Enter");
  check('document.querySelector("#chat-input").value === "/decision-clarifier "', "skill menu: keyboard selection inserts the explicit command");
  browser("fill", "#chat-input", "");
  browser("snapshot", "-i");
  click(".composer-skill-trigger");
  wait('document.querySelector(".skill-popover")');
  check('document.querySelectorAll(".skill-popover-item").length === 5 && document.querySelector(".skill-popover").textContent.includes("选择技能")', "skills: plus button opens a compact skill popover");
  check('document.querySelector(".skill-popover").textContent.includes("记忆检索")', "skills: memory recall is visible in the compact skill popover");
  check('document.querySelector(".skill-popover-search input") && getComputedStyle(document.querySelector(".skill-popover-list")).maxHeight !== "none"', "skills: popover provides a compact search field and bounded scroll list");
  browser("fill", ".skill-popover-search input", "多轮");
  check('document.querySelectorAll(".skill-popover-item").length >= 1 && document.querySelector(".skill-popover").textContent.includes("长期目标规划")', "skills: popover filters skills by search text");
  browser("click", ".skill-popover-search input");
  browser("press", "Control+a");
  browser("press", "Backspace");
  wait("document.querySelector('.skill-popover-item[data-skill-id=\"memory-recall\"]')");
  click('.skill-popover-item[data-skill-id="memory-recall"]');
  wait('document.querySelector("#chat-input").value === "/memory-recall "');
  wait('!document.querySelector(".skill-popover")');
  browser("fill", "#chat-input", "");
  click(".composer-skill-trigger");
  wait('document.querySelector(".skill-popover")');
  button("打开完整管理");
  wait('document.querySelector(".skills-dialog")');
  check('document.querySelector(".skills-dialog").getBoundingClientRect().width >= 1100 && document.querySelector(".skills-dialog").textContent.includes("长期目标规划")', "skills: full management remains available from the compact popover");
  button("关闭技能与任务");
  wait('!document.querySelector(".skills-dialog")');
  click(".composer-permission-trigger");
  wait('document.querySelector(".permission-popover")');
  check('document.querySelector(".permission-popover").textContent.includes("读取长期记忆")', "permissions: dedicated button opens a focused permission popover");
  check('document.querySelector(".permission-popover [role=switch]")', "permissions: memory authorization is directly actionable");
  wait('!document.querySelector(".permission-popover [role=switch]").disabled');
  browser("find", "role", "switch", "click", "--name", "授权读取长期记忆", "--exact");
  wait('document.querySelector(".permission-popover [role=switch]").getAttribute("aria-checked") === "true"');
  check(`${requests}.some(r => r.path === "/rpc/skills/permissions" && r.method === "PATCH" && r.payload?.permission === "memory:read" && r.payload?.enabled === true)`, "permissions: memory authorization can be enabled from the popover");
  browser("find", "role", "switch", "click", "--name", "授权读取长期记忆", "--exact");
  wait('document.querySelector(".permission-popover [role=switch]").getAttribute("aria-checked") === "false"');
  check(`${requests}.filter(r => r.path === "/rpc/skills/permissions" && r.method === "PATCH" && r.payload?.permission === "memory:read").length >= 2 && ${requests}.some(r => r.path === "/rpc/skills/permissions" && r.method === "PATCH" && r.payload?.permission === "memory:read" && r.payload?.enabled === false)`, "permissions: memory authorization can be revoked from the popover");
  browser("press", "Escape");
  wait('!document.querySelector(".permission-popover")');
  check('document.querySelector(".composer-model-status").textContent.includes("deepseek-chat") && document.querySelector(".composer-model-status").textContent.includes("默认")', "composer: current platform model and effort are visible");
  click(".desktop-sidebar .load-more");
  wait('document.querySelectorAll(".desktop-sidebar .history-row").length === 47');
  evaluate('const list = document.querySelector(".desktop-sidebar .history-list"); list.scrollTop = list.scrollHeight; window.__sidebarTop = list.scrollTop; window.__sidebarNode = list; true');
  click('.desktop-sidebar [data-conversation-id="c46"] .history-select');
  wait('document.querySelector(".chat-header-title").textContent.includes("46") && !document.querySelector(".chat-loading")');
  wait(`${requests}.filter(r => r.path === "/rpc/chat/conversations").length >= 3`);
  check('document.querySelectorAll(".desktop-sidebar .history-row").length === 47 && !document.querySelector(".desktop-sidebar .load-more")', "F14: all 47 rows and exhausted cursor survive refresh");
  check('document.querySelector(".desktop-sidebar .history-list") === window.__sidebarNode && Math.abs(window.__sidebarNode.scrollTop - window.__sidebarTop) < 2', "F14: sidebar DOM and scroll position survive refresh");
  click('.desktop-sidebar [data-conversation-id="c1"] .history-select');
  wait('document.querySelectorAll(".chat-message").length === 40');
  browser("fill", "#chat-input", "history reader draft");
  for (const expected of [80, 82]) {
    evaluate('document.querySelector(".chat-messages").parentElement.scrollTop = 0');
    evaluate('window.__historyAnchor = document.querySelector(".chat-message"); window.__historyAnchorTop = window.__historyAnchor.getBoundingClientRect().top; true');
    click(".older-messages");
    wait(`document.querySelectorAll(".chat-message").length === ${expected}`);
    const drift = evaluate(`(async () => {
      let maximum = 0;
      const until = performance.now() + 700;
      while (performance.now() < until) {
        await new Promise(requestAnimationFrame);
        maximum = Math.max(maximum, Math.abs(window.__historyAnchor.getBoundingClientRect().top - window.__historyAnchorTop));
      }
      return maximum;
    })()`);
    assert.ok(drift <= 2, `F21: ${expected} messages moved visible anchor by ${drift}px (limit 2px)`);
    console.log(`PASS F21: ${expected} messages preserve visible anchor through async rendering (${drift}px drift)`);
    const delayedDrift = evaluate(`(async () => {
      // Simulate a deferred renderer expanding a newly prepended message.
      await new Promise(resolve => setTimeout(resolve, 40));
      document.querySelector(".chat-message .message-body").style.paddingBottom = "48px";
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return Math.abs(window.__historyAnchor.getBoundingClientRect().top - window.__historyAnchorTop);
    })()`);
    assert.ok(delayedDrift <= 2, `F21: deferred layout moved anchor by ${delayedDrift}px`);
    console.log(`PASS F21: ${expected} messages preserve anchor after delayed row resize (${delayedDrift}px drift)`);
  }
  check('!document.querySelector(".older-messages") && document.querySelector("#chat-input").value === "history reader draft"', "F21: final history cursor exhausted without losing composer draft");
  click('[aria-label="回到最新消息"]');
  wait('(() => { const scroller = document.querySelector(".chat-messages").parentElement; return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2; })()');
  evaluate('document.querySelector(".chat-message .message-body").style.paddingBottom = "96px"');
  wait('(() => { const scroller = document.querySelector(".chat-messages").parentElement; return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2; })()');
  console.log("PASS F21: return-to-latest releases history anchor and resumes following content growth");
  click('.desktop-sidebar [data-conversation-id="c0"] .history-select');
  wait('document.querySelectorAll(".assistant-message").length === 2');
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("An interrupted synthetic answer")).querySelectorAll(".feedback-button").length === 0', "F19: failed reply has no feedback capability");
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("An interrupted synthetic answer")).textContent.includes("重新回复")', "F19: failed reply has local retry");
  click(`${completed} [aria-label="这条回复有帮助"]`);
  wait('document.querySelector(\'[aria-label="这条回复有帮助"][aria-pressed="true"]\')');
  check(`getComputedStyle(document.querySelector('${completed} .message-actions .feedback-button')).transform === "none"`, "feedback actions: hover and press keep the operation row fixed");
  click(`${completed} [aria-label="这条回复有帮助"]`);
  wait(`${requests}.some(r => r.path.includes("/a0/feedback") && r.method === "DELETE") && !document.querySelector('[aria-label="这条回复有帮助"][aria-pressed="true"]')`);
  check('window.__webAudit.histories.c0.find(m => m.id === "a0").feedback === null', "feedback: selected rating undoes persisted feedback and aria-pressed");
  click(`${completed} [aria-label="这条回复不合适"]`);
  // The reason is now chosen in a popover anchored to the thumb, not an inline
  // select: the rating and the reason land in one deliberate pick.
  wait('document.querySelectorAll(\'[data-slot="dropdown-menu-content"] [role="menuitem"]\').length === 7');
  browser("find", "role", "menuitem", "click", "--name", "回复太长", "--exact");
  wait('window.__webAudit.histories.c0.find(m => m.id === "a0").feedback?.reason === "too_long"');
  console.log("PASS feedback: optional negative reason persists");

  browser("fill", "#chat-input", "preserved composer draft");
  evaluate("window.__settingsStart = window.__webAudit.requests.length");
  click(".header-settings");
  wait('document.querySelector(".settings-dialog")');
  check(`${requests}.slice(window.__settingsStart).every(r => !/workspace|memories|care-plan|care-events/.test(r.path))`, "F16: appearance opens without settings RPC requests");
  evaluate("window.__webAudit.failMemory = true");
  tab("家庭记忆");
  wait('document.querySelector(".settings-dialog").textContent.includes("Synthetic memory read failed")');
  check('!document.querySelector(\'[aria-label="启用家庭记忆"]\').disabled', "F16: memory failure leaves independent workspace switch ready");
  evaluate("window.__webAudit.failMemory = false");
  button("重新读取记忆");
  wait('document.querySelector(".settings-dialog").textContent.includes("周野18岁，是高三学生。")');
  check('!document.querySelector(".settings-dialog").textContent.includes("[family_context]") && document.querySelector(".memory-type").textContent === "家庭设定"', "memory: preset subtype labels stay out of visible memory content");
  evaluate("window.__webAudit.failEvents = true");
  tab("家庭主动消息");
  wait('document.querySelector(".settings-dialog").textContent.includes("Synthetic events read failed") && document.querySelector(".care-fields")?.disabled === false');
  check('document.querySelector(".care-fields input[type=time]").value === "21:30"', "F16: event failure leaves saved care plan editable");
  browser("fill", ".care-fields textarea", carePrompt);
  evaluate(`window.__planReads = ${requests}.filter(r => r.path.endsWith("/care-plan") && r.method === "GET").length; window.__webAudit.failEvents = false`);
  button("重新读取记录");
  wait('!document.querySelector(".settings-dialog").textContent.includes("Synthetic events read failed")');
  check(`${requests}.filter(r => r.path.endsWith("/care-plan") && r.method === "GET").length === window.__planReads && document.querySelector(".care-fields textarea").value === ${JSON.stringify(carePrompt)}`, "F16: events retry preserves care draft and does not reload plan");
  tab("家庭记忆");
  wait('!document.querySelector(".settings-dialog").textContent.includes("Synthetic memory read failed")');
  click('[aria-label="关闭设置"]');
  wait('!document.querySelector(".settings-dialog")');
  evaluate(`window.__webAudit.memories = [{
    id: "new-memory",
    agentId: "test-agent",
    type: "偏好",
    content: "用户喜欢在周末逛书店",
    importance: 4,
    status: "active",
    sourceMessageId: null,
    sourceExcerpt: null,
    sourceCreatedAtMs: null,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now()
  }]`);
  click(".header-settings");
  wait('document.querySelector(".settings-dialog")');
  tab("家庭记忆");
  wait('document.querySelector(".settings-dialog").textContent.includes("用户喜欢在周末逛书店")');
  check(`${requests}.filter(r => r.path === "/rpc/chat/memories" && r.method === "GET").length >= 3`, "F22: reopening settings refreshes memories written after the first read");
  evaluate(`window.__memoryReadsBefore = ${requests}.filter(r => r.path === "/rpc/chat/memories" && r.method === "GET").length; window.__webAudit.memories = [...window.__webAudit.memories, {
    id: "delayed-memory",
    agentId: "test-agent",
    type: "family_context",
    content: "用户最近开始准备新的家庭旅行",
    importance: 4,
    status: "active",
    sourceMessageId: null,
    sourceExcerpt: null,
    sourceCreatedAtMs: null,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now()
  }]`);
  wait(`${requests}.filter(r => r.path === "/rpc/chat/memories" && r.method === "GET").length > window.__memoryReadsBefore && document.querySelector(".settings-dialog").textContent.includes("用户最近开始准备新的家庭旅行")`);
  console.log("PASS memory: open settings refreshes delayed background memory writes");
  tab("家庭主动消息");
  wait('document.querySelector(".care-fields")?.disabled === false');
  evaluate("window.__webAudit.holdSave = true; window.__webAudit.holdGenerate = true; window.__careStart = window.__webAudit.requests.length");
  browser("fill", ".care-fields textarea", carePrompt);
  button("保存并生成一条");
  wait(`${requests}.slice(window.__careStart).some(r => r.method === "PATCH")`);
  check('document.querySelector(".care-fields").disabled && document.querySelector(\'[aria-label="关闭设置"]\').disabled', "F20: pending care save locks edits and close");
  check(`!${requests}.slice(window.__careStart).some(r => r.path.endsWith("/generate"))`, "F20: generate waits for dirty plan save");
  browser("press", "Escape");
  check('!!document.querySelector(".settings-dialog")', "F20: Escape preserves pending save");
  evaluate("window.__webAudit.holdSave = false");
  wait(`${requests}.slice(window.__careStart).some(r => r.path.endsWith("/generate"))`);
  check('document.querySelector(".care-fields").disabled', "F20: care stays protected through generation");
  evaluate("window.__webAudit.holdGenerate = false");
  wait('document.querySelector(".settings-dialog").textContent.includes("关怀消息已经留在聊天里。")');
  check(`window.__webAudit.plan.customPrompt === ${JSON.stringify(carePrompt)} && window.__webAudit.unread`, "F20/F15: generate uses saved draft; covered thread remains unread");
  click('[aria-label="关闭设置"]');
  browser("press", "Escape");
  wait(`document.querySelector(".chat-messages").textContent.includes(${JSON.stringify(carePrompt)}) && !window.__webAudit.unread`);
  wait('!document.querySelector(".settings-dialog")');
  check(`document.querySelector("#chat-input").value === "preserved composer draft" && [...document.querySelectorAll(".assistant-message")].filter(e => e.textContent.includes(${JSON.stringify(carePrompt)})).length === 1`, "F15: care merges once into active thread, preserves composer, marks read on reveal");

  // Hold a retry stream while generating care to exercise deferred event merge.
  // Real API rejects concurrent normal generation; fixture deliberately stresses UI ordering.
  evaluate("window.__webAudit.holdStream = true");
  click(`${failed} .text-link`);
  wait('document.querySelector(\'[aria-label="停止回复"]\') && document.querySelector(".chat-messages").textContent.includes("Synthetic streaming")');
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("Synthetic streaming")).querySelectorAll(".feedback-button").length === 0', "F19: streaming retry has no premature feedback");
  check('document.querySelectorAll(".process-details-trigger").length === 0 && document.querySelectorAll(".process-details-button").length === 0', "process trace: streaming keeps the avatar passive and the legacy button is removed");
  check('document.querySelectorAll(".process-inline-status-row .assistant-avatar-column").length === 0 && document.querySelectorAll(\'.assistant-message[data-message-status="streaming"] .assistant-avatar-core\').length >= 1', "process trace: streaming status shares the Assistant avatar column");
  browser("fill", "#chat-input", "next draft during stream");
  click(".header-settings");
  tab("家庭主动消息");
  wait('document.querySelector(".care-fields")?.disabled === false');
  browser("fill", ".care-fields textarea", "Synthetic care message");
  button("保存并生成一条");
  wait('window.__webAudit.events.length === 2 && document.querySelector(".settings-dialog").textContent.includes("关怀消息已经留在聊天里。")');
  click('[aria-label="关闭设置"]');
  check('!!document.querySelector(\'[aria-label="停止回复"]\') && document.querySelector("#chat-input").value === "next draft during stream"', "F15: generated care preserves active stream and next draft");
  evaluate("window.__webAudit.holdStream = false");
  wait('!document.querySelector(\'[aria-label="停止回复"]\') && [...document.querySelectorAll(".assistant-message")].some(e => e.textContent.includes("Synthetic streaming completed") && e.querySelectorAll(".feedback-button").length === 2)');
  wait('document.querySelector(".chat-messages").textContent.includes("Synthetic care message")');
  check('document.querySelector("#chat-input").value === "next draft during stream" && [...document.querySelectorAll(".assistant-message")].filter(e => e.textContent.includes("Synthetic streaming completed")).length === 1', "finish: persisted feedback capability appears immediately; reply and draft survive reconciliation");
  check('document.querySelectorAll(".process-details-trigger").length === 1', "process trace: completed reply turns the Agent avatar into the detail entry");
  click(".process-details-trigger");
  wait('document.querySelector(".process-inspector")');
  check('parseFloat(getComputedStyle(document.querySelector(".process-detail-panel-header h3")).fontSize) >= 21 && parseFloat(getComputedStyle(document.querySelector(".process-field-value")).fontSize) >= 12', "process trace: detail panel uses readable raw field text");
  click(".process-enum-hint");
  check('parseFloat(getComputedStyle(document.querySelector(".process-enum-tooltip span")).fontSize) >= 12', "process trace: enum tooltip uses readable text");
  check('getComputedStyle(document.querySelector(".process-step-tabs")).overflowY === "auto" && getComputedStyle(document.querySelector(".process-inspector-detail-scroll")).overflowY === "auto" && getComputedStyle(document.querySelector(".process-inspector-body")).overflowY === "hidden"', "process trace: step navigation and detail content scroll independently");
  check('parseFloat(getComputedStyle(document.querySelector(".process-enum-hint")).height) >= 44 && parseFloat(getComputedStyle(document.querySelector(".process-enum-hint"), "::before").width) <= 12', "process trace: enum hint keeps a 44px touch target with a compact visual marker");
  check('document.querySelector(".process-step-tabs").scrollHeight >= document.querySelector(".process-step-tabs").clientHeight || document.querySelector(".process-inspector-detail-scroll").scrollHeight >= document.querySelector(".process-inspector-detail-scroll").clientHeight', "process trace: at least one detail column owns its overflow");
  button("关闭处理详情");
  wait('!document.querySelector(".process-inspector")');
  check('document.querySelectorAll(".desktop-sidebar .history-row").length === 47', "F14: care and stream refreshes retain paginated sidebar");
  click(".header-settings");
  tab("模型服务");
  browser("find", "role", "switch", "click", "--name", "启用自定义模型", "--exact");
  browser("find", "role", "textbox", "fill", "--name", "API Key 配置保存在当前浏览器，聊天时经父子模拟器服务转发至你指定的模型服务，不同步保存到账户。", "browser-e2e-key");
  button("测试连接");
  wait('document.querySelector(".settings-dialog").textContent.includes("连接成功")');
  check(`${requests}.some(r => r.path === "/rpc/chat/model-test" && r.method === "POST" && r.payload?.apiKey === "browser-e2e-key")`, "custom model: connection test uses the current unsaved configuration");
  button("保存配置");
  wait('document.querySelector(".settings-dialog").textContent.includes("配置已保存")');
  click('[aria-label="关闭设置"]');
  browser("fill", "#chat-input", "custom model smoke test");
  browser("press", "Enter");
  wait(`${requests}.some(r => r.path === "/rpc/chat" && r.payload?.llmConfig?.apiKey === "browser-e2e-key")`);
  check(`${requests}.some(r => r.path === "/rpc/chat" && r.payload?.llmConfig?.apiKey === "browser-e2e-key")`, "custom model: saved API Key is sent only in the chat request payload");
  click(".header-settings");
  tab("家庭主动消息");
  wait('document.querySelector(".care-fields")?.disabled === false');
  browser("set", "viewport", "390", "844");
  check('getComputedStyle(document.querySelector(".care-fields textarea")).fontSize === "16px"', "mobile: settings textarea uses 16px");
  check('document.documentElement.scrollWidth <= window.innerWidth', "mobile: no horizontal page overflow");
  check('getComputedStyle(document.querySelector(".history-select small")).webkitLineClamp === "2"', "sidebar: preview remains clamped to two lines");
  const errors = browser("errors");
  assert.deepEqual(errors.errors ?? [], [], "No uncaught browser exceptions");
  console.log("PASS no uncaught browser exceptions");
} catch (error) {
  console.error(error.message);
  if (error.stderr) console.error(String(error.stderr));
  if (error.stdout) console.error(String(error.stdout));
  try { console.error(browser("snapshot", "-i").snapshot); } catch { /* Browser might have failed to launch. */ }
  process.exitCode = 1;
} finally {
  try { browser("close"); } catch { /* Preserve original failure. */ }
}
