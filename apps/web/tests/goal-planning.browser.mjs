import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { goalPlanDraft } from "../../api/tests/helpers/planning-fixture.mjs";

const origin = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname));
const session = execFileSync("agent-browser", ["session", "id", "--scope", "worktree", "--prefix", "goal-plan"], { encoding: "utf8" }).trim();
function browser(...args) {
  const result = JSON.parse(execFileSync("agent-browser", ["--session", session, "--json", ...args], { encoding: "utf8", timeout: 60000 }));
  assert.ok(result.success, JSON.stringify(result));
  return result.data;
}
const evaluate = (code) => browser("eval", "-b", Buffer.from(code).toString("base64")).result;
const wait = (code) => browser("wait", "--fn", `Boolean(${code})`);
const button = (name) => browser("find", "role", "button", "click", "--name", name, "--exact");
const check = (code, label) => { assert.equal(evaluate(`Boolean(${code})`), true, label); console.log(`PASS ${label}`); };

try {
  browser("--init-script", fileURLToPath(new URL("./fixtures/workspace.browser.js", import.meta.url)), "open", new URL("/chat?c=c0", origin).href);
  browser("set", "viewport", "1280", "900");
  wait('document.querySelectorAll(".assistant-message").length === 2');
  evaluate(`window.__webAudit.skillSessions = [{
    id:"goal-session",conversationId:"c0",skillId:"long-term-goal-planning",skillVersion:"1.0.0",
    status:"waiting_user",chatScope:"single_chat",scopeType:"conversation",currentStep:"review_plan",
    pendingQuestion:"请确认保存这份计划，或说明想修改的地方。",revision:1,
    createdAtMs:Date.now(),updatedAtMs:Date.now(),expiresAtMs:Date.now()+86400000,
    completedAtMs:null,cancelledAtMs:null,skillName:"长期目标规划",
    planning:{goal:"三个月英语分享",horizon:"三个月",constraints:"每天半小时",successCriteria:"完成二十分钟分享",
      draft:{...${JSON.stringify(goalPlanDraft)},version:1,confirmedAtMs:null,
        milestones:${JSON.stringify(goalPlanDraft.milestones)}.map((item,index)=>({...item,id:"m"+index,status:"pending"}))},
      plan:null,reviews:[],error:null}
  }]; true`);
  browser("click", ".composer-skill-trigger");
  button("打开完整管理");
  wait('document.querySelector(".skills-dialog .goal-plan-document")');
  check('document.querySelector(".skills-dialog").textContent.includes("草案待确认") && document.querySelector(".skills-dialog").textContent.includes("尚未保存")', "management shows a real structured draft that has not yet been saved");
  browser("find", "role", "link", "click", "--name", "回到对话继续回答", "--exact");
  wait('!document.querySelector(".skills-dialog") && document.querySelector(".composer-task .goal-plan-details")');
  check('document.querySelector(".goal-plan-facts").textContent.includes("4/4") && document.querySelectorAll(".composer-task .goal-plan-milestones > li").length === 3', "chat exposes the collected facts and actionable milestones");
  button("确认保存计划");
  wait('document.querySelector(".composer-task").textContent.includes("已保存计划") && !document.querySelector(".stop-button")');
  check('window.__webAudit.skillSessions[0].status === "active" && window.__webAudit.skillSessions[0].planning.plan.version === 1', "confirmation saves the plan and starts execution instead of completing the goal");
  check('[...document.querySelectorAll(".goal-plan-actions button")].find(item => item.textContent === "完成目标").disabled', "the goal cannot be finished before its milestones");
  browser("click", ".composer-task .goal-plan-document > summary");
  browser("select", '.composer-task select[aria-label="建立练习基线的进度"]', "done");
  wait('document.querySelector(".composer-task").textContent.includes("1/3") && !document.querySelector(".stop-button")');
  check('window.__webAudit.requests.some(request => request.path === "/rpc/chat" && request.payload?.messages?.at(-1)?.parts?.some(part => part.text === "更新计划进度：第1阶段 已完成"))', "milestone controls send a readable progress update");
  button("记录复盘并调整");
  check('document.querySelector("#chat-input").value === "复盘："', "review action guides the user to provide actual progress");
  browser("fill", "#chat-input", "复盘：本周完成了第一阶段，但晚上时间不够");
  browser("press", "Enter");
  wait('document.querySelector(".composer-task").textContent.includes("草案待确认") && document.querySelector(".composer-task").textContent.includes("v2") && !document.querySelector(".stop-button")');
  check('window.__webAudit.skillSessions[0].planning.plan.version === 1 && window.__webAudit.skillSessions[0].planning.draft.version === 2', "a review creates a new draft without silently replacing the saved plan");
  browser("set", "viewport", "390", "844");
  check('document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll(".goal-plan-actions button")].every(item => item.getBoundingClientRect().height >= 44)', "draft controls stay usable on mobile without horizontal overflow");
  browser("set", "viewport", "1280", "900");
  button("确认保存计划");
  wait('document.querySelector(".composer-task").textContent.includes("已保存计划") && document.querySelector(".composer-task").textContent.includes("v2") && !document.querySelector(".stop-button")');
  browser("click", ".composer-task .goal-plan-document > summary");
  browser("select", '.composer-task select[aria-label="逐步增加表达长度的进度"]', "done");
  wait('document.querySelector(".composer-task").textContent.includes("2/3") && !document.querySelector(".stop-button")');
  browser("select", '.composer-task select[aria-label="完成模拟分享的进度"]', "done");
  wait('document.querySelector(".composer-task").textContent.includes("3/3") && !document.querySelector(".stop-button")');
  button("完成目标");
  wait('window.__webAudit.skillSessions[0].status === "completed" && document.querySelector(".composer-task").textContent.includes("目标已完成") && !document.querySelector(".stop-button")');
  browser("click", '.desktop-sidebar [data-conversation-id="c1"] .history-select');
  wait('document.querySelectorAll(".chat-message").length === 40');
  check('!document.querySelector(".goal-plan-details")', "another conversation cannot show this plan");
  browser("click", '.desktop-sidebar [data-conversation-id="c0"] .history-select');
  wait('document.querySelector(".composer-task").textContent.includes("目标已完成")');
  check('document.querySelector(".composer-task").textContent.includes("3/3") && document.querySelector(".composer-task").textContent.includes("复盘记录（1）")', "saved plan, progress and review survive reopening the conversation");
  browser("click", ".composer-skill-trigger");
  button("打开完整管理");
  wait('document.querySelector(".skills-dialog").textContent.includes("已保存的历史计划")');
  check('document.querySelector(".skills-dialog").textContent.includes("v2")', "completed plans remain available in full management");
  assert.deepEqual(browser("errors").errors ?? [], []);
  console.log("PASS no uncaught browser exceptions");
} catch (error) {
  console.error(error.message);
  if (error.stdout) console.error(String(error.stdout));
  try {
    console.error(browser("snapshot", "-i").snapshot);
  } catch (snapshotError) {
    console.error(snapshotError);
  }
  process.exitCode = 1;
} finally {
  try {
    browser("close");
  } catch (closeError) {
    console.error(closeError);
  }
}
