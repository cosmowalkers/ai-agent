import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { planningServices } from "./helpers/planning-fixture.mjs";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { Miniflare, convertV4MiniflareOptions } = workerRequire("miniflare");
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-workflow-integration-"));
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "workflow-test",
    modules: true,
    script: "export default {fetch(){return new Response('test')}}",
    compatibilityDate: "2026-10-26",
    d1Databases: ["DB"],
  }],
}));

try {
  await build({
    stdin: {
      contents: 'export { default as app } from "./src/app"; export { signAccessToken } from "./src/modules/auth/jwt"; export { createDb } from "./src/db/client"; export { executeWorkflowTurn } from "./src/modules/skill/workflow-executor"; export { executeConfiguredSkillTurn } from "./src/modules/skill/executor";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "app.mjs"),
    logLevel: "silent",
  });
  const { app, signAccessToken, createDb, executeWorkflowTurn, executeConfiguredSkillTurn } = await import(pathToFileURL(join(temp, "app.mjs")));
  const db = await mf.getD1Database("DB", "workflow-test");
  async function migrate(file) {
    const text = await readFile(join(root, "migrations", file), "utf8");
    for (const statement of text.split(";").filter((part) => part.trim())) {
      await db.prepare(statement).run();
    }
  }
  for (const name of [
    "0001_admin_auth.sql", "0002_default_avatar_versions.sql",
    "0003_manageable_roles.sql", "0004_subscriptions.sql",
    "0005_agent_companions.sql", "0006_agent_chat_memory.sql",
    "0007_cow_conversations.sql", "0008_agent_safety_prompts.sql",
    "0009_agent_message_feedbacks.sql", "0010_agent_proactive_care.sql",
    "0011_memory_integrity.sql", "0012_skills.sql", "0013_skill_runtime.sql",
    "0018_skill_workflow_sessions.sql",
    "0019_skill_controlled_execution.sql",
    "0020_skill_tool_replay_output.sql",
    "0021_auth_login_limits.sql",
  ]) await migrate(name);
  const now = Date.now();
  await db.prepare("INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES('workflow-user','active','Workflow test',?,?)").bind(now, now).run();
  await db.prepare("INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES('workflow-role','workflow-user','role-web-user','active',?)").bind(now).run();
  await db.prepare("INSERT INTO auth_sessions(id,user_id,application_id,session_type,created_at_ms,expires_at_ms) VALUES('workflow-session','workflow-user','app-web','web',?,?)").bind(now, now + 3600000).run();
  const token = await signAccessToken({
    claims: { sub: "workflow-user", sid: "workflow-session", app: "web", roles: ["web_user"] },
    secret: "workflow-secret",
    ttlSec: 3600,
  });
  const env = {
    DB: db,
    APP_ENV: "test",
    JWT_ACCESS_SECRET: "workflow-secret",
    JWT_REFRESH_SECRET: "workflow-refresh",
    ACCESS_TOKEN_TTL_SEC: "900",
    REFRESH_TOKEN_TTL_SEC: "3600",
    DEEPSEEK_API_KEY: "test",
    DEEPSEEK_BASE_URL: "https://model.example/v1",
    WEB_ORIGIN: "http://localhost:3000",
  };
  await db.prepare(
    "INSERT INTO user_agent_companions(id,user_id,name,handle,headline,relationship,topic,chemistry,chemistry_label,rhythm,profile_note,created_at_ms,updated_at_ms) VALUES('workflow-agent','workflow-user','周野','cow','test','你的儿子','test','','','test','test',?,?) RETURNING id",
  ).bind(now, now).run();
  const conversation = await db.prepare(
    "INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms) VALUES('workflow-conversation','workflow-user','workflow-agent','测试',?,?) RETURNING id",
  ).bind(now, now).first();
  const apiDb = createDb(db);
  const signal = new AbortController().signal;
  const permissionRequest = (enabled) => app.request(
    "http://api.test/rpc/skills/permissions",
    {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        skillId: "memory-recall",
        permission: "memory:read",
        scopeType: "user",
        enabled,
      }),
    },
    env,
  );
  const grantResponse = await permissionRequest(true);
  assert.equal(grantResponse.status, 200);
  const grantPayload = await grantResponse.json();
  assert.equal(grantPayload.ok, true);
  assert.equal(grantPayload.data.grant.status, "active");
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_definitions WHERE id='memory-recall'").first()).count,
    1,
  );
  const revokeResponse = await permissionRequest(false);
  assert.equal(revokeResponse.status, 200);
  const revokePayload = await revokeResponse.json();
  assert.equal(revokePayload.ok, true);
  assert.equal(revokePayload.data.grant.status, "revoked");
  const firstTurn = await executeWorkflowTurn({
    db: apiDb,
    userId: "workflow-user",
    conversationId: "workflow-conversation",
    userText: "帮我规划未来三个月的英语学习目标",
    sourceMessageId: "workflow-source-1",
    signal,
  });
  assert.equal(firstTurn.status, "waiting_user");
  assert.equal(firstTurn.selection?.trigger, "rule");
  assert.equal(firstTurn.sessionId !== null, true);
  const replayTurn = await executeWorkflowTurn({
    db: apiDb,
    userId: "workflow-user",
    conversationId: "workflow-conversation",
    userText: "帮我规划未来三个月的英语学习目标",
    sourceMessageId: "workflow-source-1",
    signal,
  });
  assert.equal(replayTurn.reused, true);
  assert.equal(replayTurn.instruction, firstTurn.instruction);
  const explicitToolTurn = await executeConfiguredSkillTurn({
    db: apiDb,
    userId: "workflow-user",
    agentId: "workflow-agent",
    conversationId: "workflow-conversation",
    userText: "/memory-recall 我之前提过什么偏好",
    sourceMessageId: "workflow-explicit-tool",
    memoryEnabled: true,
    signal,
  });
  assert.equal(explicitToolTurn.kind, "tool", "an active Workflow must not consume an explicit Tool command as a planning answer");
  assert.equal(explicitToolTurn.status, "denied", "a denied Tool must not be reported as completed");
  assert.equal(
    (await db.prepare("SELECT revision FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).revision,
    1,
    "using another Skill leaves the Workflow question unanswered",
  );
  const naturalMemoryQueryTurn = await executeConfiguredSkillTurn({
    db: apiDb, userId: "workflow-user", agentId: "workflow-agent",
    conversationId: "workflow-conversation", userText: "你还记得我之前提过什么偏好吗",
    sourceMessageId: "workflow-natural-memory-query", memoryEnabled: true, signal,
  });
  assert.equal(naturalMemoryQueryTurn.kind, "tool", "a natural memory query is not consumed as a planning answer");
  assert.equal((await db.prepare("SELECT revision FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).revision, 1);
  const naturalMemoryTurn = await executeConfiguredSkillTurn({
    db: apiDb, userId: "workflow-user", agentId: "workflow-agent",
    conversationId: "workflow-conversation", userText: "查看当前的长期记忆",
    sourceMessageId: "workflow-natural-memory", memoryEnabled: true, signal,
  });
  assert.equal(naturalMemoryTurn.kind, "tool", "a direct memory overview is not consumed as a planning answer");
  assert.equal((await db.prepare("SELECT revision FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).revision, 1);
  const explicitPromptTurn = await executeConfiguredSkillTurn({
    db: apiDb,
    userId: "workflow-user",
    agentId: "workflow-agent",
    conversationId: "workflow-conversation",
    userText: "/active-listening 你还记得我之前说过的压力吗，先听我说",
    sourceMessageId: "workflow-explicit-prompt",
    memoryEnabled: true,
    signal,
  });
  assert.equal(explicitPromptTurn.kind, "prompt", "explicit Prompt selection takes priority over automatic memory recall and an active Workflow");
  assert.equal(explicitPromptTurn.skillId, "active-listening");
  assert.equal(
    (await db.prepare("SELECT revision FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).revision,
    1,
  );
  const secondTurn = await executeWorkflowTurn({
    db: apiDb,
    userId: "workflow-user",
    conversationId: "workflow-conversation",
    userText: "工作日每天最多一小时，周末可以多一些。",
    sourceMessageId: "workflow-source-2",
    signal,
  });
  assert.equal(secondTurn.status, "waiting_user");
  const thirdTurn = await executeWorkflowTurn({
    db: apiDb,
    userId: "workflow-user",
    conversationId: "workflow-conversation",
    userText: "三个月后能完成一次二十分钟的英文分享。",
    sourceMessageId: "workflow-source-3",
    services: planningServices,
    signal,
  });
  assert.equal(thirdTurn.status, "waiting_user");
  assert.equal(thirdTurn.sessionId, firstTurn.sessionId);
  const draftSession = await db.prepare("SELECT status, revision, current_step FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first();
  assert.deepEqual(draftSession, { status: "waiting_user", revision: 3, current_step: "review_plan" });
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM skill_artifacts").first()).count, 0, "drafts are not saved as confirmed plans");
  const advance = (userText, sourceMessageId) => executeWorkflowTurn({
    db: apiDb, userId: "workflow-user", agentId: "workflow-agent", conversationId: "workflow-conversation",
    userText, sourceMessageId, signal, services: planningServices,
  });
  assert.equal((await advance("嗯", "workflow-filler")).status, "skipped");
  assert.equal((await db.prepare("SELECT revision FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).revision, 3);
  const confirmed = await advance("确认保存这份计划", "workflow-confirm");
  assert.equal(confirmed.status, "active");
  const saved = await db.prepare("SELECT status,expires_at_ms,state_json FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first();
  assert.equal(saved.expires_at_ms, null, "a saved long-term plan must not disappear after a short draft TTL");
  assert.equal(JSON.parse(saved.state_json).plan.version, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM skill_artifacts WHERE kind='goal_plan'").first()).count, 1);
  const confirmReplay = await advance("确认保存这份计划", "workflow-confirm");
  assert.equal(confirmReplay.reused, true);
  assert.equal(confirmReplay.responseText, confirmed.responseText);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM skill_artifacts WHERE kind='goal_plan'").first()).count, 1);
  await db.prepare("CREATE TRIGGER goal_artifact_failure BEFORE UPDATE ON skill_artifacts BEGIN SELECT RAISE(ABORT, 'simulated artifact failure'); END").run();
  await assert.rejects(advance("第一阶段完成了", "workflow-progress-rollback"), /artifact failure/u);
  await db.prepare("DROP TRIGGER goal_artifact_failure").run();
  const rolledBack = await db.prepare("SELECT revision,state_json FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first();
  assert.equal(rolledBack.revision, 4);
  assert.equal(JSON.parse(rolledBack.state_json).plan.milestones[0].status, "pending", "an artifact failure rolls back the session and progress");
  await advance("第一阶段完成了", "workflow-progress-1");
  await advance("复盘：第一阶段已经完成，但晚上可用时间不够", "workflow-review");
  const pendingReview = JSON.parse((await db.prepare("SELECT state_json FROM skill_sessions WHERE id=?").bind(firstTurn.sessionId).first()).state_json);
  assert.equal(pendingReview.plan.version, 1);
  assert.equal(pendingReview.draft.version, 2);
  assert.equal(pendingReview.reviews.length, 1);
  await advance("确认保存这份计划", "workflow-confirm-v2");
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM skill_artifacts WHERE kind='goal_plan'").first()).count, 2);
  await advance("第二阶段完成了", "workflow-progress-2");
  await advance("第三阶段完成了", "workflow-progress-3");
  assert.equal((await advance("完成这项目标", "workflow-finish")).status, "completed");
  const finalPlan = JSON.parse((await db.prepare("SELECT content_json FROM skill_artifacts WHERE id=?").bind(`${firstTurn.sessionId}:goal-plan:v2`).first()).content_json);
  assert.equal(finalPlan.status, "completed");
  assert.equal(finalPlan.plan.milestones.every((milestone) => milestone.status === "done"), true);
  assert.equal(finalPlan.reviews.length, 1);
  const viewedPlan = await advance("查看计划", "workflow-view-completed");
  assert.match(viewedPlan.responseText, /已保存的计划.*v2/u, "a completed plan can still be read through the Workflow entry");
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM skill_artifacts WHERE kind='goal_plan'").first()).count, 2);
  await db.prepare(
    "INSERT INTO skill_definitions(id,name,description,kind,owner,status,current_version,created_at_ms,updated_at_ms) VALUES('long-term-goal-planning','长期目标规划','test','workflow','system','published','1.0.0',?,?) ON CONFLICT(id) DO NOTHING",
  ).bind(now, now).run();
  await db.prepare(
    "INSERT INTO skill_sessions(id,user_id,skill_id,skill_version,conversation_id,chat_scope,binding_source,scope_type,scope_id,status,current_step,state_json,pending_question,revision,expires_at_ms,created_at_ms,updated_at_ms) VALUES('workflow-session-row','workflow-user','long-term-goal-planning','1.0.0','workflow-conversation','single_chat','system','conversation','workflow-conversation','waiting_user','collect_constraints','{\"goal\":\"英语学习\",\"horizon\":\"三个月\"}','现实约束是什么？',2,?,?,?)",
  ).bind(now + 86_400_000, now, now).run();
  const request = () => app.request("http://api.test/rpc/skills/sessions?activeOnly=false", {
    method: "GET",
    headers: { authorization: `Bearer ${token}` },
  }, env);
  assert.ok(conversation?.id);
  // The runtime test exercises the deterministic graph and repository directly
  // through the chat bundle in a follow-up suite; this endpoint assertion keeps
  // ownership and response redaction covered here.
  const response = await request();
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  const publicSession = payload.data.sessions.find((session) => session.id === "workflow-session-row");
  assert.ok(publicSession);
  assert.equal(publicSession.status, "waiting_user");
  assert.equal(publicSession.conversationId, "workflow-conversation");
  assert.equal(publicSession.pendingQuestion, "现实约束是什么？");
  assert.equal("stateJson" in publicSession, false);
  assert.equal("lastSystemInstruction" in publicSession, false);
  const publicPlan = payload.data.sessions.find((session) => session.id === firstTurn.sessionId);
  assert.equal(publicPlan.planning.plan.version, 2);
  assert.equal(publicPlan.planning.reviews.length, 1);
  assert.equal("lastResponseText" in publicPlan.planning, false, "public plan details contain no internal execution instructions");
  const cancelResponse = await app.request(
    "http://api.test/rpc/skills/sessions/workflow-session-row/cancel",
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    },
    env,
  );
  assert.equal(cancelResponse.status, 200);
  const cancelled = await cancelResponse.json();
  assert.equal(cancelled.data.session.status, "cancelled");
  assert.equal(
    (await db.prepare("SELECT status FROM skill_sessions WHERE id='workflow-session-row'").first()).status,
    "cancelled",
  );
  await db.prepare(
    "INSERT INTO skill_sessions(id,user_id,skill_id,skill_version,conversation_id,chat_scope,binding_source,scope_type,scope_id,status,current_step,state_json,pending_question,revision,expires_at_ms,created_at_ms,updated_at_ms,completed_at_ms) VALUES('workflow-completed-row','workflow-user','long-term-goal-planning','1.0.0','workflow-conversation','single_chat','system','conversation','workflow-conversation','completed','build_plan','{}',NULL,3,?,?,?,?)",
  ).bind(now + 86_400_000, now, now, now).run();
  const completedCancelResponse = await app.request(
    "http://api.test/rpc/skills/sessions/workflow-completed-row/cancel",
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    },
    env,
  );
  assert.equal(completedCancelResponse.status, 409);
  assert.equal(
    (await db.prepare("SELECT status FROM skill_sessions WHERE id='workflow-completed-row'").first()).status,
    "completed",
    "cancelling a completed Session must not cancel another Session in the same conversation",
  );
  assert.ok(payload.data.runs.some((run) => run.sessionId === firstTurn.sessionId));
  assert.ok(payload.data.runs.some((run) => run.skillKind === "tool" && run.status === "skipped"));
  assert.ok(payload.data.runs.some((run) => run.skillKind === "prompt" && run.skillId === "active-listening"));
  const otherConversation = await app.request("http://api.test/rpc/skills/sessions?conversationId=unrelated", {
    headers: { authorization: `Bearer ${token}` },
  }, env);
  assert.deepEqual((await otherConversation.json()).data, { sessions: [], runs: [] }, "task progress and runs are scoped to the selected conversation");
  const cancellationDraft = await advance(
    "/long-term-goal-planning 帮我规划未来三个月的英语学习目标。每天只有半小时。完成标准是能做一次二十分钟的英文分享。",
    "workflow-cancel-new-draft",
  );
  await advance("确认保存这份计划", "workflow-cancel-new-confirm");
  const cancelSavedPlan = await app.request(`http://api.test/rpc/skills/sessions/${cancellationDraft.sessionId}/cancel`, {
    method: "POST", headers: { authorization: `Bearer ${token}` },
  }, env);
  assert.equal(cancelSavedPlan.status, 200);
  const cancelledArtifact = JSON.parse((await db.prepare("SELECT content_json FROM skill_artifacts WHERE id=?").bind(`${cancellationDraft.sessionId}:goal-plan:v1`).first()).content_json);
  assert.equal(cancelledArtifact.status, "cancelled", "cancellation keeps the saved plan but updates its execution state atomically");
  console.log("PASS: Workflow drafts, explicit confirmation, atomic plan artifacts, rollback, review versions, progress, replay, completion and scoped public summaries.");
} finally {
  await mf.dispose();
  await rm(temp, { recursive: true, force: true });
}
