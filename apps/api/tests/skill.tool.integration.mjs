import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { Miniflare, convertV4MiniflareOptions } = workerRequire("miniflare");
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "skill-tool-integration-"));
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "skill-tool-test",
    modules: true,
    script: "export default {fetch(){return new Response('test')}}",
    compatibilityDate: "2026-10-26",
    d1Databases: ["DB"],
  }],
}));

try {
  await build({
    stdin: {
      contents: [
        'export { createDb } from "./src/db/client";',
        'export { executeToolTurn } from "./src/modules/skill/tool-executor";',
        'export { selectTool } from "./src/modules/skill/tool-registry";',
      ].join(" "),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "tool.mjs"),
    logLevel: "silent",
  });
  const { createDb, executeToolTurn, selectTool } = await import(
    pathToFileURL(join(temp, "tool.mjs")),
  );
  const db = await mf.getD1Database("DB", "skill-tool-test");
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
    "0018_skill_workflow_sessions.sql", "0019_skill_controlled_execution.sql",
    "0020_skill_tool_replay_output.sql",
    "0021_auth_login_limits.sql",
  ]) await migrate(name);
  const now = Date.now();
  await db.prepare(
    "INSERT INTO users(id,status,created_at_ms,updated_at_ms) VALUES('tool-user','active',?,?)",
  ).bind(now, now).run();
  await db.prepare(
    "INSERT INTO user_agent_companions(id,user_id,name,handle,headline,relationship,topic,chemistry,chemistry_label,rhythm,profile_note,created_at_ms,updated_at_ms) VALUES('tool-agent','tool-user','周野','cow','test','儿子','test','','','test','test',?,?)",
  ).bind(now, now).run();
  await db.prepare(
    "INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms) VALUES('tool-conversation','tool-user','tool-agent','测试',?,?)",
  ).bind(now, now).run();
  await db.prepare(
    "INSERT INTO agent_memories(id,user_id,agent_id,type,content,importance,status,created_at_ms,updated_at_ms) VALUES('tool-memory','tool-user','tool-agent','偏好','用户喜欢逛小书店',5,'active',?,?)",
  ).bind(now, now).run();
  const apiDb = createDb(db);
  const base = {
    db: apiDb,
    userId: "tool-user",
    agentId: "tool-agent",
    conversationId: "tool-conversation",
    signal: new AbortController().signal,
  };
  const denied = await executeToolTurn({
    ...base,
    sourceMessageId: "tool-denied",
    userText: "/memory-recall",
  });
  assert.equal(denied.status, "denied");
  assert.match(denied.instruction, /授权/u);
  assert.match(denied.responseText, /尚未授权读取长期记忆/u);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_tool_executions").first()).count,
    0,
  );
  await db.prepare(`
    INSERT INTO skill_permission_grants
      (id,user_id,skill_id,skill_version,permission,scope_type,scope_id,granted_by_user_id,status,granted_at_ms,created_at_ms,updated_at_ms)
    VALUES('tool-grant','tool-user','memory-recall','1.0.0','memory:read','user','tool-user','tool-user','active',?,?,?)
  `).bind(now, now, now).run();
  const completed = await executeToolTurn({
    ...base,
    sourceMessageId: "tool-completed",
    userText: "/memory-recall",
  });
  assert.equal(completed.status, "completed");
  assert.equal(completed.executed, true, "a fresh completed Tool reports its real handler execution");
  assert.match(completed.instruction, /小书店/u);
  assert.match(completed.responseText, /小书店/u, "a bare command after granting permission lists saved memories in a user-facing result");
  assert.equal(selectTool({ text: "查看当前的长期记忆", scope: "single_chat" })?.definition.manifest.id, "memory-recall");
  const disabledWhileGranted = await executeToolTurn({
    ...base,
    sourceMessageId: "tool-memory-disabled",
    userText: "/memory-recall",
    memoryEnabled: false,
  });
  assert.equal(disabledWhileGranted.status, "denied");
  assert.match(disabledWhileGranted.instruction, /关闭家庭记忆/u);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_tool_executions").first()).count,
    1,
    "global memory switch prevents a granted Tool from touching memory storage",
  );
  await db.prepare("DELETE FROM agent_memories WHERE id='tool-memory'").run();
  const replay = await executeToolTurn({
    ...base,
    sourceMessageId: "tool-completed",
    userText: "/memory-recall",
  });
  assert.equal(replay.status, "completed");
  assert.equal(replay.reused, true, "a persisted Tool result is explicitly marked as reused");
  assert.notEqual(replay.executed, true, "a reused Tool result cannot claim another handler execution");
  assert.match(replay.instruction, /小书店/u);
  assert.equal(replay.responseText, completed.responseText);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_tool_executions").first()).count,
    1,
  );
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_runs WHERE skill_kind='tool'").first()).count,
    3,
  );
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS count FROM skill_audit_events WHERE action='tool.execute'").first()).count >= 2,
    true,
  );
  console.log("PASS: Tool authorization, current-Agent memory scope, idempotent replay, audit and unified SkillRun are persisted.");
} finally {
  await mf.dispose();
  await rm(temp, { recursive: true, force: true });
}
