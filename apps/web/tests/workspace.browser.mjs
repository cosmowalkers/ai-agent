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
const clearInput = (selector) => {
  browser("click", selector);
  browser("press", "Control+a");
  browser("press", "Backspace");
};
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
  clearInput("#chat-input");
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
  check('document.querySelector(".composer-skill-hint").textContent.includes("真实查询") && document.querySelector(".composer-skill-hint").textContent.includes("尚未授权")', "Tool selection: explains the real query and missing authorization before sending");
  clearInput("#chat-input");
  click(".composer-skill-trigger");
  wait('document.querySelector(".skill-popover")');
  button("打开完整管理");
  wait('document.querySelector(".skills-dialog")');
  check('document.querySelector(".skills-dialog").getBoundingClientRect().width >= 1100 && document.querySelector(".skills-dialog").textContent.includes("长期目标规划")', "skills: full management remains available from the compact popover");
  click('.skills-dialog [data-skill-id="long-term-goal-planning"] .skill-catalog-action');
  wait('!document.querySelector(".skills-dialog")');
  check('document.querySelector("#chat-input").value === "/long-term-goal-planning " && document.querySelector(".composer-skill-hint").textContent.includes("尚未启动") && document.querySelector(".composer-skill-hint").textContent.includes("直接回答即可继续")', "Workflow selection: returns to chat with clear sending and continuation instructions");
  browser("fill", "#chat-input", "");
  evaluate(`window.__webAudit.skillSessions = [{
    id: "workflow-session-browser",
    conversationId: "c0",
    skillId: "long-term-goal-planning",
    skillVersion: "1.0.0",
    status: "waiting_user",
    chatScope: "single_chat",
    scopeType: "conversation",
    currentStep: "collect_constraints",
    pendingQuestion: "现实约束是什么？",
    revision: 1,
    createdAtMs: Date.now() - 60_000,
    updatedAtMs: Date.now(),
    expiresAtMs: Date.now() + 86_400_000,
    completedAtMs: null,
    cancelledAtMs: null,
    skillName: "长期目标规划"
  }]; window.__webAudit.skillRuns = [{
    id: "workflow-run-browser",
    conversationId: "c0",
    skillId: "long-term-goal-planning",
    skillVersion: "1.0.0",
    skillKind: "workflow",
    status: "waiting_user",
    trigger: "session",
    selectionReason: "继续当前活动 Workflow Session。",
    sessionId: "workflow-session-browser",
    createdAtMs: Date.now(),
    completedAtMs: null
  }, {
    id: "tool-run-browser", conversationId: "c0", skillId: "memory-recall", skillVersion: "1.0.0", skillKind: "tool",
    status: "skipped", trigger: "explicit", selectionReason: "PERMISSION_DENIED", sessionId: null,
    createdAtMs: Date.now(), completedAtMs: Date.now()
  }, {
    id: "prompt-run-browser", conversationId: "c0", skillId: "active-listening", skillVersion: "1.0.0", skillKind: "prompt",
    status: "completed", trigger: "explicit", selectionReason: "explicit", sessionId: null,
    createdAtMs: Date.now(), completedAtMs: Date.now()
  }]; true`);
  click(".composer-skill-trigger");
  wait('document.querySelector(".skill-popover")');
  button("打开完整管理");
  wait('document.querySelector(".skills-dialog .skill-session-card")');
  check('document.querySelector(".skills-dialog").textContent.includes("等待你的回答") && !document.querySelector(".skills-dialog").textContent.includes("暂时没有进行中的任务")', "skills: opening the panel refreshes newly created Workflow Sessions");
  check('document.querySelector(".skills-dialog .skill-run-row strong").textContent === "长期目标规划" && !document.querySelector(".skills-dialog").textContent.includes("long-term-goal-planning") && !document.querySelector(".skills-dialog").textContent.includes("继续当前活动 Workflow Session。")', "skills: run history uses product language instead of internal identifiers");
  check('document.querySelectorAll(".skill-run-row").length === 3 && document.querySelector(".skill-run-list").textContent.includes("受控能力") && document.querySelector(".skill-run-list").textContent.includes("未执行") && document.querySelector(".skill-run-list").textContent.includes("回复方法")', "skills: history distinguishes Prompt, Workflow and denied Tool executions");
  browser("find", "role", "link", "click", "--name", "回到对话继续回答", "--exact");
  wait('!document.querySelector(".skills-dialog")');
  wait('document.querySelector(".composer-task")');
  check('document.querySelector(".composer-task").textContent.includes("现实约束是什么？") && document.querySelector(".composer-task").textContent.includes("直接回答即可继续")', "Workflow: current question and continuation instructions are visible in chat");
  click('.desktop-sidebar [data-conversation-id="c1"] .history-select');
  wait('document.querySelectorAll(".chat-message").length === 40');
  check('!document.querySelector(".composer-task")', "Workflow: another conversation does not inherit the active task");
  click('.desktop-sidebar [data-conversation-id="c0"] .history-select');
  wait('document.querySelector(".composer-task")');
  button("取消任务");
  wait('!document.querySelector(".composer-task")');
  check('window.__webAudit.skillSessions[0].status === "cancelled"', "Workflow: chat cancellation updates the stored task");
  click(".composer-permission-trigger");
  wait('document.querySelector(".permission-popover")');
  check('document.querySelector(".permission-popover").textContent.includes("当前对话和会话摘要仍会保留")', "memory permission: explains why recent conversation facts remain available");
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
  click(".composer-skill-trigger");
  button("打开完整管理");
  wait(`document.querySelector('.skills-dialog [aria-label="授权读取长期记忆"]')?.disabled === false`);
  browser("find", "role", "switch", "click", "--name", "授权读取长期记忆", "--exact");
  wait(`document.querySelector('.skills-dialog [aria-label="授权读取长期记忆"]')?.getAttribute("aria-checked") === "true"`);
  button("关闭技能与任务");
  wait('!document.querySelector(".skills-dialog") && document.querySelector(".composer-permission-trigger").classList.contains("is-authorized")');
  check('document.querySelector(".composer-permission-trigger").textContent.includes("已授权")', "permissions: authorization granted in full management is reflected in the composer");
  click(".composer-permission-trigger");
  wait('document.querySelector(".permission-popover [role=switch]")?.disabled === false');
  browser("find", "role", "switch", "click", "--name", "授权读取长期记忆", "--exact");
  wait('document.querySelector(".permission-popover [role=switch]").getAttribute("aria-checked") === "false"');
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
  check('[...document.querySelectorAll(".assistant-message")].filter(e => e.dataset.messageStatus === "completed").every(e => e.querySelectorAll(".feedback-button").length === 2)', "feedback actions: every completed Assistant message exposes both ratings");
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("An interrupted synthetic answer")).querySelectorAll(".feedback-button").length === 0', "F19: failed reply has no feedback capability");
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("An interrupted synthetic answer")).textContent.includes("重新回复")', "F19: failed reply has local retry");
  click(`${completed} [aria-label="这条回复有帮助"]`);
  wait('document.querySelector(\'[aria-label="这条回复有帮助"][aria-pressed="true"]\')');
  check(`getComputedStyle(document.querySelector('${completed} .message-actions .feedback-button')).transform === "none" && document.querySelector('${completed} .message-actions').getBoundingClientRect().height <= 36`, "feedback actions: compact row keeps the operation area tight");
  check(`(() => { const messageBody = document.querySelector('${completed} .message-body'); const row = document.querySelector('${completed} .message-actions'); const copy = row.querySelector('.copy-reply'); const body = document.querySelector('${completed} .reply-content').getBoundingClientRect(); const like = row.querySelector('[aria-label="这条回复有帮助"]'); const svg = copy.querySelector('svg'); return getComputedStyle(messageBody).gap === "14px" && getComputedStyle(row).gap === "10px" && getComputedStyle(copy).padding === "2px" && Math.abs(copy.getBoundingClientRect().left - body.left) <= 1 && like.getBoundingClientRect().left - copy.getBoundingClientRect().right >= 10 && Math.abs(svg.getBoundingClientRect().width - parseFloat(getComputedStyle(row).fontSize)) <= 0.5; })()`, "feedback actions: reply-to-actions gap is 14px, icons use 2px padding and 10px spacing");
  browser("hover", `${completed} [aria-label="这条回复有帮助"]`);
  check(`getComputedStyle(document.querySelector('${completed} [aria-label="这条回复有帮助"]')).backgroundColor === "rgba(0, 0, 0, 0)"`, "feedback actions: selected rating keeps a transparent hover background");
  check(`document.querySelector('${completed} .feedback-button[data-selected="true"] svg').getAttribute("fill") === "currentColor"`, "feedback actions: selected rating uses a filled highlighted icon");
  browser("hover", `${completed} [aria-label="复制回复"]`);
  wait('document.querySelector(\'[data-slot="tooltip-content"] .tooltip-arrow\')');
  check('(() => { const arrow = document.querySelector(\'[data-slot="tooltip-content"] .tooltip-arrow\'); const polygon = arrow?.querySelector("polygon"); return Boolean(arrow && polygon && getComputedStyle(arrow).backgroundColor === "rgba(0, 0, 0, 0)" && polygon.getAttribute("points") === "0,0 30,0 15,10"); })()', "shared tooltip: bottom action arrow has no rectangular SVG background");
  check('(() => { const tip = document.querySelector(\'[data-slot="tooltip-content"]\'); const arrow = tip?.querySelector(".tooltip-arrow"); const style = arrow && getComputedStyle(arrow); return Boolean(tip && arrow && style && style.fill === getComputedStyle(tip).backgroundColor && style.stroke === style.fill && parseFloat(style.strokeWidth) > 0); })()', "shared tooltip: bottom action arrow uses a same-color seam");
  evaluate('document.documentElement.style.zoom = "1.25"');
  browser("hover", `${completed} [aria-label="复制回复"]`);
  wait('document.querySelector(\'[data-slot="tooltip-content"][data-side="top"] .tooltip-arrow\')');
  check('(() => { const tip = document.querySelector(\'[data-slot="tooltip-content"][data-side="top"]\').getBoundingClientRect(); const arrow = document.querySelector(\'[data-slot="tooltip-content"] .tooltip-arrow\').getBoundingClientRect(); return tip.bottom - arrow.top >= 1 && arrow.bottom > tip.bottom; })()', "shared tooltip: arrow overlaps the surface at 125% zoom to prevent a subpixel seam");
  evaluate('document.documentElement.style.removeProperty("zoom")');
  browser("press", "Escape");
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
  evaluate(`setTimeout(() => { window.__webAudit.memories.push({
    id: "late-birthday-memory", agentId: "test-agent", type: "重要事实",
    content: "我的生日是5月12日", importance: 4, status: "active",
    sourceMessageId: "birthday-source", sourceExcerpt: "我生日是5月12日",
    sourceCreatedAtMs: Date.now(), createdAtMs: Date.now(), updatedAtMs: Date.now()
  }); }, 11000); true`);
  wait('document.querySelector(".settings-dialog").textContent.includes("我的生日是5月12日")');
  console.log("PASS memory: birthday committed after the former nine-second refresh window appears automatically");
  button("刷新记忆");
  wait('document.querySelector(".settings-dialog").textContent.includes("我的生日是5月12日")');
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
  evaluate("window.__webAudit.holdAssistantMessage = true; window.__webAudit.holdTextDelta = true; window.__webAudit.holdStream = true");
  click(`${failed} .text-link`);
  wait('document.querySelector(".process-inline-status-row")');
  check('document.querySelector(".process-inline-status-row") && !document.querySelector(".process-trace")', "process trace: before an Assistant message exists, only the standalone status row is shown");
  check('document.querySelectorAll(\'.assistant-message[data-message-status="streaming"]\').length === 0', "process trace: the standalone status row is used before the streaming Assistant message");
  check('![...document.querySelectorAll(".desktop-sidebar .new-chat-button, .desktop-sidebar .history-select, .desktop-sidebar .history-more")].some(button => button.disabled)', "sidebar: new conversation and history remain available during generation");
  check('document.querySelector(".process-inline-status-row .process-details-trigger")', "process trace: the standalone status avatar opens the process detail entry");
  click(".process-inline-status-row .process-details-trigger");
  wait('document.querySelector(".process-inspector")');
  button("关闭处理详情");
  wait('!document.querySelector(".process-inspector")');
  evaluate("window.__webAudit.holdAssistantMessage = false");
  wait('document.querySelector(\'.assistant-message[data-message-status="streaming"] .process-inline-status\')');
  check('document.querySelector(\'.assistant-message[data-message-status="streaming"] .process-inline-status\') && !document.querySelector(\'.assistant-message[data-message-status="streaming"] .reply-content\')', "process trace: avatar-side analysis copy remains before reply text starts");
  evaluate("window.__webAudit.holdTextDelta = false");
  wait('document.querySelector(\'[aria-label="停止回复"]\') && document.querySelector(".chat-messages").textContent.includes("Synthetic streaming")');
  check('[...document.querySelectorAll(".assistant-message")].find(e => e.textContent.includes("Synthetic streaming")).querySelectorAll(".feedback-button").length === 0', "F19: streaming retry has no premature feedback");
  check('!document.querySelector(".process-inline-status-row") && document.querySelectorAll(".process-trace").length === 0 && document.querySelectorAll(".assistant-message .process-node").length === 0', "process trace: once the Assistant message exists, process nodes are not rendered inline");
  check('!document.querySelector(\'.assistant-message[data-message-status="streaming"] .process-inline-status\') && document.querySelector(\'.assistant-message[data-message-status="streaming"] .reply-content\')', "process trace: avatar-side analysis copy hides when reply text starts");
  check('document.querySelector(\'.assistant-message[data-message-status="streaming"] .process-details-trigger\')', "process trace: the streaming Assistant avatar is the only process entry");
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
  evaluate("window.__webAudit.holdFeedback = true");
  click(`${completed} [aria-label="这条回复有帮助"]`);
  wait(`${requests}.some(r => r.path.includes("/a0/feedback") && r.method === "POST")`);
  check(`(() => { const other = [...document.querySelectorAll('.assistant-message[data-message-status="completed"]')].find(e => e !== document.querySelector('${completed}')); const buttons = [...(other?.querySelectorAll('.feedback-button') ?? [])]; return buttons.length === 2 && buttons.every(button => !button.disabled && getComputedStyle(button).opacity === "1"); })()`, "feedback actions: submitting one message does not flash or disable other messages");
  evaluate("window.__webAudit.holdFeedback = false");
  wait(`${requests}.some(r => r.path.includes("/a0/feedback") && r.method === "POST") && document.querySelector('${completed} [aria-label="这条回复有帮助"][aria-pressed="true"]')`);
  check('document.querySelectorAll(".process-details-trigger").length === 1', "process trace: completed reply turns the Agent avatar into the detail entry");
  click(".process-details-trigger");
  wait('document.querySelector(".process-inspector")');
  click('[data-process-stage="skill"]');
  check('document.querySelector(".process-detail-panel").textContent.includes("主动倾听") && document.querySelector(".process-detail-panel").textContent.includes("回复方法")', "Skill details: display the selected ability and readable kind");
  check('document.querySelector(\'[data-process-help="skillExecuted"]\') && document.querySelector(\'[data-process-help="skillApplied"]\') && document.querySelector(\'[data-process-help="skillEffect"]\')', "Skill details: distinguish execution, adoption and actual effect");
  click('[data-process-stage="receive"]');
  check('parseFloat(getComputedStyle(document.querySelector(".process-detail-panel-header h3")).fontSize) >= 21 && parseFloat(getComputedStyle(document.querySelector(".process-field-value")).fontSize) >= 12', "process trace: detail panel uses readable raw field text");
  click(".process-fields .process-enum-hint");
  wait('document.querySelector(\'[data-slot="tooltip-content"].process-enum-tooltip\')');
  check('document.querySelector(\'[data-slot="tooltip-content"].process-enum-tooltip\') && parseFloat(getComputedStyle(document.querySelector(".process-enum-tooltip span")).fontSize) >= 12', "process trace: enum hint uses the shared collision-aware tooltip");
  check('(() => { const tip = document.querySelector(".process-enum-tooltip").getBoundingClientRect(); return tip.left >= 0 && tip.top >= 0 && tip.right <= window.innerWidth + 1 && tip.bottom <= window.innerHeight + 1; })()', "process trace: enum tooltip stays inside the viewport");
  check('(() => { const tip = document.querySelector(".process-enum-tooltip"); return tip.scrollHeight <= tip.clientHeight + 1; })()', "process trace: enum tooltip has no transient vertical overflow");
  check('(() => { const arrow = document.querySelector(".process-enum-tooltip .tooltip-arrow"); const box = arrow?.getBoundingClientRect(); return Boolean(arrow && box && box.width <= 10.5 && box.height <= 5.5 && !arrow.classList.contains("rotate-45")); })()', "process trace: shared tooltip arrow remains a compact triangle");
  check('getComputedStyle(document.querySelector(".process-enum-tooltip .tooltip-arrow")).backgroundColor === "rgba(0, 0, 0, 0)"', "process trace: enum tooltip arrow has no rectangular SVG background");
  check('(() => { const tip = document.querySelector(".process-enum-tooltip"); const arrow = tip?.querySelector(".tooltip-arrow"); return Boolean(tip && arrow && getComputedStyle(tip).borderWidth === "0px" && getComputedStyle(arrow).fill === getComputedStyle(tip).backgroundColor); })()', "process trace: enum tooltip surface joins the arrow without a border seam");
  check('(() => { const arrow = document.querySelector(".process-enum-tooltip .tooltip-arrow"); const style = arrow && getComputedStyle(arrow); return Boolean(style && style.stroke === style.fill && parseFloat(style.strokeWidth) > 0); })()', "process trace: enum tooltip arrow uses a same-color seam");
  check('document.querySelector(".process-detail-panel").scrollWidth <= document.querySelector(".process-detail-panel").clientWidth', "process trace: enum tooltip does not create horizontal detail overflow");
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
  wait('!document.querySelector(".settings-dialog")');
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
  click('[aria-label="关闭设置"]');
  wait('!document.querySelector(".settings-dialog")');
  browser("set", "viewport", "1280", "900");
  evaluate(`window.__webAudit.histories.c0.find(message => message.id === "a0").memoryWrite = {
    status: "queued", writtenCount: 0, summary: "生日记忆正在后台处理", updatedAtMs: Date.now()
  }; true`);
  click('.desktop-sidebar [data-conversation-id="c1"] .history-select');
  wait('document.querySelectorAll(".chat-message").length === 40');
  click('.desktop-sidebar [data-conversation-id="c0"] .history-select');
  wait('document.querySelector(\'.assistant-message[data-message-id="a0"] .process-details-trigger\')');
  click(`${completed} .process-details-trigger`);
  wait('document.querySelector(".process-inspector").textContent.includes("生日记忆正在后台处理")');
  check('document.querySelector(".process-inspector").textContent.includes("仍在处理")', "memory details: a persisted pending result remains visibly in progress");
  evaluate(`window.__webAudit.histories.c0.find(message => message.id === "a0").memoryWrite = {
    status: "written", writtenCount: 1, summary: "已保存 1 条生日长期记忆", updatedAtMs: Date.now()
  }; true`);
  wait('document.querySelector(".process-inspector").textContent.includes("已保存 1 条生日长期记忆")');
  check(`document.querySelector('.process-inspector [data-process-help="memoryWrittenCount"]')?.closest(".process-field")?.textContent.includes("1 条")`, "memory details: the open inspector updates to the final database result and saved count");
  button("关闭处理详情");
  wait('!document.querySelector(".process-inspector")');
  click('.desktop-sidebar [data-conversation-id="c1"] .history-select');
  wait('document.querySelectorAll(".chat-message").length === 40');
  click('.desktop-sidebar [data-conversation-id="c0"] .history-select');
  wait('document.querySelector(\'.assistant-message[data-message-id="a0"] .process-details-trigger\')');
  click(`${completed} .process-details-trigger`);
  wait('document.querySelector(".process-inspector").textContent.includes("已保存 1 条生日长期记忆")');
  console.log("PASS memory details: final results survive leaving and reopening the conversation");
  button("关闭处理详情");
  wait('!document.querySelector(".process-inspector")');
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
