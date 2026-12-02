// Runs against an isolated, in-memory D1. No account or model credentials needed.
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
const temp = await mkdtemp(join(tmpdir(), "cow-integration-"));
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "cow-test",
        modules: true,
        script: "export default {fetch(){return new Response('test')}}",
        compatibilityDate: "2026-10-26",
        d1Databases: ["DB"],
      },
    ],
  }),
);
const originalFetch = globalThis.fetch;
try {
  await build({
    stdin: {
      contents:
        'export { default as app } from "./src/app"; export { signAccessToken } from "./src/modules/auth/jwt"; export { getDb } from "./src/db/client"; export { commitAssistantReply } from "./src/modules/agent/message-commit";',
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "app.mjs"),
    logLevel: "silent",
  });
  const { app, signAccessToken, getDb, commitAssistantReply } = await import(
    pathToFileURL(join(temp, "app.mjs"))
  );
  const db = await mf.getD1Database("DB", "cow-test");
  const sql = (statement, ...params) =>
    db
      .prepare(statement)
      .bind(...params)
      .run();
  async function migrate(file) {
    const text = await readFile(join(root, "migrations", file), "utf8");
    for (const statement of text.split(";").filter((part) => part.trim()))
      await db.prepare(statement).run();
  }
  for (const name of [
    "0001_admin_auth.sql",
    "0002_default_avatar_versions.sql",
    "0003_manageable_roles.sql",
    "0004_subscriptions.sql",
    "0005_agent_companions.sql",
    "0006_agent_chat_memory.sql",
  ])
    await migrate(name);
  const now = Date.now();
  for (const id of ["alice", "bob"]) {
    await sql(
      "INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES(?,'active',?, ?, ?)",
      id,
      id,
      now,
      now,
    );
    await sql(
      "INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES(?,?,'role-web-user','active',?)",
      id,
      id,
      now,
    );
    await sql(
      "INSERT INTO auth_sessions(id,user_id,application_id,session_type,created_at_ms,expires_at_ms) VALUES(?,?,'app-web','web',?,?)",
      id,
      id,
      now,
      now + 3600000,
    );
  }
  await sql(
    "INSERT INTO user_agent_companions(id,user_id,name,handle,headline,relationship,topic,chemistry,chemistry_label,rhythm,profile_note,created_at_ms,updated_at_ms) VALUES('legacy-agent','alice','Legacy','legacy','old','old','old','','','old','old',?,?)",
    now,
    now,
  );
  await sql(
    "INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms) VALUES('legacy-conv','alice','legacy-agent','保留的旧对话',?,?)",
    now,
    now,
  );
  await migrate("0007_cow_conversations.sql");
  await migrate("0008_agent_safety_prompts.sql");
  await migrate("0009_agent_message_feedbacks.sql");
  await migrate("0010_agent_proactive_care.sql");
  await migrate("0011_memory_integrity.sql");
  await migrate("0012_skills.sql");
  await migrate("0013_skill_runtime.sql");
  assert.deepEqual(
    await db
      .prepare(
        "SELECT default_prompt, guardrails_prompt FROM user_agent_companions WHERE id='legacy-agent'",
      )
      .first(),
    { default_prompt: null, guardrails_prompt: null },
    "new prompt columns preserve legacy rows",
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) n FROM agent_conversations WHERE id='legacy-conv'",
        )
        .first()
    ).n,
    1,
  );
  const secret = "cow-test-only-access-secret";
  const tokens = {};
  for (const id of ["alice", "bob"])
    tokens[id] = await signAccessToken({
      claims: { sub: id, sid: id, app: "web", roles: ["web_user"] },
      secret,
      ttlSec: 3600,
    });
  const env = {
    DB: db,
    APP_ENV: "test",
    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: "test-refresh",
    ACCESS_TOKEN_TTL_SEC: "900",
    REFRESH_TOKEN_TTL_SEC: "3600",
    DEEPSEEK_API_KEY: "test",
    DEEPSEEK_BASE_URL: "https://model.example/v1",
    WEB_ORIGIN: "http://localhost:3000",
  };
  let tasks = [];
  async function request(path, method = "GET", body, user = "alice") {
    return app.request(
      `http://api.test/rpc/chat${path}`,
      {
        method,
        headers: {
          "content-type": "application/json",
          ...(user ? { authorization: `Bearer ${tokens[user]}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
      { waitUntil: (task) => tasks.push(task), passThroughOnException() {} },
    );
  }
  async function requestAgent(path, method = "GET", body, user = "alice") {
    return app.request(
      `http://api.test/rpc/agent/my${path}`,
      {
        method,
        headers: {
          "content-type": "application/json",
          ...(user ? { authorization: `Bearer ${tokens[user]}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
      { waitUntil: (task) => tasks.push(task), passThroughOnException() {} },
    );
  }
  async function data(path, method, body, user) {
    const response = await request(path, method, body, user);
    const result = await response.json();
    assert.ok(response.ok && result.ok, JSON.stringify(result));
    return result.data;
  }
  async function dataAgent(path, method, body, user) {
    const response = await requestAgent(path, method, body, user);
    const result = await response.json();
    assert.ok(response.ok && result.ok, JSON.stringify(result));
    return result.data;
  }
  async function drain() {
    await Promise.all(tasks);
    tasks = [];
  }

  const first = await data("/conversations", "POST");
  const row = await db
    .prepare("SELECT agent_id FROM agent_conversations WHERE id=?")
    .bind(first.id)
    .first();
  const target = "/" + row.agent_id + "/care-events/generate";
  await dataAgent("/" + row.agent_id + "/care-plan");
  const count = () =>
    db
      .prepare(
        "SELECT COUNT(*) n FROM agent_conversation_messages WHERE conversation_id=?",
      )
      .bind(first.id)
      .first();
  const before = await count();
  await sql(
    "CREATE TRIGGER fail_care_event BEFORE INSERT ON agent_care_events BEGIN SELECT RAISE(ABORT, 'audit simulated failure'); END",
  );
  const failed = await requestAgent(target, "POST", {});
  const after = await count();
  const failedEventCount = await db
    .prepare("SELECT COUNT(*) n FROM agent_care_events")
    .first();
  console.log(
    "CARE_ROLLBACK",
    JSON.stringify({
      http: failed.status,
      before,
      after,
      eventCount: failedEventCount,
    }),
  );
  assert.equal(failed.status, 500);
  assert.equal(
    after.n,
    before.n,
    "failed care batch must roll back its message",
  );
  assert.equal(failedEventCount.n, 0);
  await sql("DROP TRIGGER fail_care_event");
  const outcomes = await Promise.all(
    Array.from({ length: 8 }, () => dataAgent(target, "POST", {})),
  );
  const counts = await db
    .prepare("SELECT message_count FROM agent_conversations WHERE id=?")
    .bind(first.id)
    .first();
  const actual = await count();
  const ids = outcomes.map((x) => x.event.id);
  assert.equal(new Set(ids).size, 8, "each caller receives its own event");
  assert.equal(actual.n, 8);
  assert.equal(
    counts.message_count,
    actual.n,
    "counter reflects persisted rows",
  );
  for (const { event } of outcomes) {
    const persisted = await db
      .prepare(
        "SELECT message_id, conversation_id FROM agent_care_events WHERE id=?",
      )
      .bind(event.id)
      .first();
    assert.equal(persisted.message_id, event.messageId);
    assert.equal(persisted.conversation_id, event.conversationId);
  }
  await sql(
    "UPDATE agent_conversations SET summary='用户的重要上下文', active_turn_id='live-turn', active_turn_started_at_ms=? WHERE id=?",
    Date.now(),
    first.id,
  );
  const busy = await requestAgent(target, "POST", {});
  assert.equal(
    busy.status,
    409,
    "care cannot interleave with interactive generation",
  );
  assert.equal((await count()).n, 8);
  await sql(
    "UPDATE agent_conversations SET active_turn_id=NULL, active_turn_started_at_ms=NULL WHERE id=?",
    first.id,
  );
  await dataAgent(target, "POST", {});
  assert.equal(
    (
      await db
        .prepare("SELECT summary FROM agent_conversations WHERE id=?")
        .bind(first.id)
        .first()
    ).summary,
    "用户的重要上下文",
  );
  await sql(
    "CREATE TRIGGER fail_care_preview BEFORE UPDATE OF last_assistant_message ON user_agent_companions BEGIN SELECT RAISE(ABORT, 'simulated preview failure'); END",
  );
  assert.equal((await requestAgent(target, "POST", {})).status, 500);
  assert.equal(
    (await count()).n,
    9,
    "late batch failure rolls back messages too",
  );
  assert.equal(
    (await db.prepare("SELECT COUNT(*) n FROM agent_care_events").first()).n,
    9,
  );
  await sql("DROP TRIGGER fail_care_preview");
  await sql(
    "UPDATE agent_conversations SET active_turn_id='atomic-test' WHERE id=?",
    first.id,
  );
  const normalCommit = {
    db: getDb(db),
    userId: "alice",
    agentId: row.agent_id,
    conversationId: first.id,
    turnId: "atomic-test",
    messageId: "atomic-assistant",
    replaceExisting: false,
    clientMessageId: "atomic-assistant-client",
    content: "完整回复",
    status: "completed",
    metadataJson: "{}",
    summary: "新的可靠摘要",
    nowMs: Date.now(),
  };
  await sql(
    "CREATE TRIGGER fail_normal_preview BEFORE UPDATE OF last_assistant_message ON user_agent_companions BEGIN SELECT RAISE(ABORT, 'simulated reply preview failure'); END",
  );
  await assert.rejects(commitAssistantReply(normalCommit));
  assert.equal(
    (await count()).n,
    9,
    "normal assistant also rolls back all derived writes",
  );
  assert.equal(
    (
      await db
        .prepare("SELECT summary FROM agent_conversations WHERE id=?")
        .bind(first.id)
        .first()
    ).summary,
    "用户的重要上下文",
  );
  await sql("DROP TRIGGER fail_normal_preview");
  await commitAssistantReply(normalCommit);
  assert.equal((await count()).n, 10);
  assert.equal(
    (
      await db
        .prepare("SELECT message_count FROM agent_conversations WHERE id=?")
        .bind(first.id)
        .first()
    ).message_count,
    10,
  );
  await sql(
    "CREATE TRIGGER fail_normal_preview BEFORE UPDATE OF last_assistant_message ON user_agent_companions BEGIN SELECT RAISE(ABORT, 'simulated retry preview failure'); END",
  );
  await assert.rejects(
    commitAssistantReply({
      ...normalCommit,
      replaceExisting: true,
      content: "替换中的回复",
    }),
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT content FROM agent_conversation_messages WHERE id='atomic-assistant'",
        )
        .first()
    ).content,
    "完整回复",
    "failed retry commit preserves the previous reply",
  );
  await sql("DROP TRIGGER fail_normal_preview");
  await sql(
    "UPDATE agent_conversations SET active_turn_id='replacement-turn' WHERE id=?",
    first.id,
  );
  assert.equal(
    await commitAssistantReply({
      ...normalCommit,
      replaceExisting: true,
      content: "失去租约的过期回复",
    }),
    false,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT content FROM agent_conversation_messages WHERE id='atomic-assistant'",
        )
        .first()
    ).content,
    "完整回复",
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT last_assistant_message FROM user_agent_companions WHERE id=?",
        )
        .bind(row.agent_id)
        .first()
    ).last_assistant_message,
    "完整回复",
    "a stale retry cannot change the preview after losing its lease",
  );
  await sql("DELETE FROM agent_conversations WHERE agent_id=?", row.agent_id);
  const fresh = await Promise.all(
    Array.from({ length: 8 }, () => dataAgent(target, "POST", {})),
  );
  assert.equal(
    new Set(fresh.map(({ event }) => event.conversationId)).size,
    1,
    "simultaneous first care creates one destination",
  );
  assert.equal(new Set(fresh.map(({ event }) => event.id)).size, 8);
  assert.equal(
    (
      await db
        .prepare(
          "SELECT message_count FROM agent_conversations WHERE agent_id=?",
        )
        .bind(row.agent_id)
        .first()
    ).message_count,
    8,
  );
  await sql("DELETE FROM agent_care_plans WHERE agent_id=?", row.agent_id);
  const carePlanPath = `/${row.agent_id}/care-plan`;
  const savedDraft = {
    enabled: true,
    frequency: "weekly",
    preferredTime: "20:15",
    scenes: ["stress_support"],
    tone: "light",
    customPrompt: "并发创建默认计划不能覆盖这份已保存草稿。",
  };
  const planResponses = await Promise.all([
    ...Array.from({ length: 8 }, () => dataAgent(carePlanPath)),
    dataAgent(carePlanPath, "PATCH", savedDraft),
  ]);
  const finalPlan = (await dataAgent(carePlanPath)).plan;
  for (const { plan } of planResponses) {
    assert.equal(plan.id, finalPlan.id);
    assert.equal(plan.createdAtMs, finalPlan.createdAtMs);
  }
  for (const [field, value] of Object.entries(savedDraft)) {
    assert.deepEqual(
      finalPlan[field],
      value,
      "default-plan races preserve saved settings",
    );
  }
  console.log(
    "PASS: shared assistant/care rollback, retry preservation, 8-way concurrency, own-event responses, live-turn exclusion, summary retention, concurrent first conversation and conflict-safe plan initialization.",
  );
} finally {
  globalThis.fetch = originalFetch;
  await mf.dispose();
  await rm(temp, { recursive: true, force: true });
}
