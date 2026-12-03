// Exercise the HTTP compression layer as well as the Worker stream.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { classificationResponse } from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { Miniflare, convertV4MiniflareOptions } = workerRequire("miniflare");
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const secret = "cow-stream-test-only-access-secret";
const tail = Promise.withResolvers();
let upstreamRequests = 0;
let safetyRequests = 0;
const model = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (!body.stream) {
    safetyRequests++;
    const classification = classificationResponse(body);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(await classification.text());
    return;
  }
  upstreamRequests++;
  response.writeHead(200, { "content-type": "text/event-stream" });
  const write = (content) => response.write(`data: ${JSON.stringify({
    choices: [{ delta: { content } }],
  })}\n\n`);
  write("先说一点。");
  // The rest cannot be generated until the client receives the first text.
  await tail.promise;
  if (response.destroyed) return;
  write("再慢慢聊。");
  response.end("data: [DONE]\n\n");
});
let mf;
let reader;
try {
  await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
  const bundle = await build({
    entryPoints: [join(root, "src/index.ts")],
    tsconfig: join(root, "tsconfig.json"),
    bundle: true, platform: "browser", format: "esm", write: false,
    logLevel: "silent",
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", port: 0,
    workers: [{
      name: "cow-stream-test", modules: true, script: bundle.outputFiles[0].text,
      compatibilityDate: "2026-10-26", d1Databases: ["DB"],
      bindings: {
        APP_ENV: "test", JWT_ACCESS_SECRET: secret,
        JWT_REFRESH_SECRET: "test-refresh", ACCESS_TOKEN_TTL_SEC: "900",
        REFRESH_TOKEN_TTL_SEC: "3600", DEEPSEEK_API_KEY: "test",
        DEEPSEEK_BASE_URL: `http://127.0.0.1:${model.address().port}/v1`,
        WEB_ORIGIN: "http://localhost:3000",
      },
    }],
  }));
  const origin = await mf.ready;
  const db = await mf.getD1Database("DB", "cow-stream-test");
  for (const name of [
    "0001_admin_auth.sql", "0002_default_avatar_versions.sql",
    "0003_manageable_roles.sql", "0004_subscriptions.sql",
    "0005_agent_companions.sql", "0006_agent_chat_memory.sql",
    "0007_cow_conversations.sql", "0008_agent_safety_prompts.sql",
    "0009_agent_message_feedbacks.sql",
    "0010_agent_proactive_care.sql",
    "0011_memory_integrity.sql",
    "0012_skills.sql",
    "0013_skill_runtime.sql",
    "0018_skill_workflow_sessions.sql",
    "0019_skill_controlled_execution.sql",
    "0020_skill_tool_replay_output.sql",
    "0021_auth_login_limits.sql",
  ]) {
    const migration = await readFile(join(root, "migrations", name), "utf8");
    for (const statement of migration.split(";").filter((part) => part.trim())) {
      await db.prepare(statement).run();
    }
  }
  const now = Date.now();
  await db.prepare("INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES('stream-user','active','Stream test',?,?)").bind(now, now).run();
  await db.prepare("INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES('stream-role','stream-user','role-web-user','active',?)").bind(now).run();
  await db.prepare("INSERT INTO auth_sessions(id,user_id,application_id,session_type,created_at_ms,expires_at_ms) VALUES('stream-session','stream-user','app-web','web',?,?)").bind(now, now + 60_000).run();
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: "stream-user", sid: "stream-session", app: "web", roles: ["web_user"],
    exp: Math.floor(now / 1000) + 60,
  })}`;
  const token = `${input}.${createHmac("sha256", secret).update(input).digest("base64url")}`;
  const headers = {
    authorization: `Bearer ${token}`, "content-type": "application/json",
    // Browsers negotiate compression; testing identity requests hid this bug.
    "accept-encoding": "gzip, deflate, br",
  };
  const created = await fetch(new URL("/rpc/chat/conversations", origin), {
    method: "POST", headers,
  });
  assert.equal(created.status, 201);
  const conversationId = (await created.json()).data.id;
  const body = JSON.stringify({
    conversationId, messages: [
      {
        id: "previous-user", role: "user",
        parts: [{ type: "text", text: "上一条消息" }],
      },
      {
        id: "previous-user:assistant", role: "assistant",
        parts: [],
      },
      {
        id: "stream-turn", role: "user",
        parts: [{ type: "text", text: "流式测试" }],
      },
    ],
  });
  const response = await fetch(new URL("/rpc/chat", origin), {
    method: "POST", headers, body, signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200);
  reader = response.body.getReader();
  let timer;
  let firstChunk = "";
  const first = await Promise.race([
    (async () => {
      while (!firstChunk.includes('"type":"text-delta"')) {
        const next = await reader.read();
        if (next.done) return next;
        firstChunk += new TextDecoder().decode(next.value, { stream: true });
      }
      return { done: false, value: new TextEncoder().encode(firstChunk) };
    })(),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(
        "Stream buffered: first text did not arrive before the remaining text was generated",
      )), 5_000);
    }),
  ]).finally(() => clearTimeout(timer));
  assert.equal(first.done, false);
  assert.match(firstChunk, /"type":"data-process"/);
  assert.match(firstChunk, /"type":"text-delta"/);
  assert.match(firstChunk, /先说一点。/);
  tail.resolve();
  let rest = "";
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
  }
  rest += decoder.decode();
  assert.match(rest, /再慢慢聊。/);
  const streamPayload = `${firstChunk}${rest}`;
  const parts = streamPayload
    .split(/\r?\n\r?\n/)
    .filter((part) => part.startsWith("data: "))
    .map((part) => part.slice(6).trim())
    .filter((part) => part !== "[DONE]")
    .map((part) => JSON.parse(part));
  assert.equal(parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join(""), "先说一点。再慢慢聊。");
  assert.ok(parts.some((part) => part.type === "data-process" && part.data.stage === "safety"));
  const replay = await fetch(new URL("/rpc/chat", origin), {
    method: "POST", headers, body,
  });
  assert.equal(replay.status, 200);
  const replayParts = (await replay.text())
    .split(/\r?\n\r?\n/)
    .filter((part) => part.startsWith("data: "))
    .map((part) => part.slice(6).trim())
    .filter((part) => part !== "[DONE]")
    .map((part) => JSON.parse(part));
  assert.equal(replayParts.filter((part) => part.type === "text-delta").map((part) => part.delta).join(""), "先说一点。再慢慢聊。");
  assert.equal(upstreamRequests, 1, "completed retries must replay stored text");
  assert.equal(safetyRequests, 4, "Worker executes safety, intent, emotion and relationship analysis once and replays without reclassification");
  const metadata = await db.prepare("SELECT metadata_json FROM agent_conversation_messages WHERE role='user'").first();
  const metadataJson = JSON.parse(metadata.metadata_json);
  assert.equal(metadataJson.analysisVersion, "conversation-understanding-v2");
  assert.equal(metadataJson.safety.safetyLevel, "safe", "Worker must parse structured output, not silently fall back");
  assert.equal(metadataJson.intent.primary, "casual_chat", "Worker must persist intent analysis");
  assert.equal(metadataJson.emotion.primaryEmotion, "neutral", "Worker must persist emotion analysis");
  assert.equal(metadataJson.relationshipStage.stage, "new_connection", "Worker must persist relationship stage analysis");
  assert.equal(metadataJson.route.route, "light_companion", "Worker must persist emotion route");
  assert.equal(metadataJson.replyPolicy.policy, "warm_companion", "Worker must persist reply policy");
  const assistantMetadata = await db.prepare(
    "SELECT metadata_json FROM agent_conversation_messages WHERE role='assistant'",
  ).first();
  const assistantMetadataJson = JSON.parse(assistantMetadata.metadata_json);
  assert.equal(assistantMetadataJson.analysisVersion, "reply-quality-guard-v1");
  assert.equal(assistantMetadataJson.replyPolicy.policy, "warm_companion");
  assert.equal(assistantMetadataJson.guard.status, "pass");
  console.log("PASS: HTTP client receives partial text before generation finishes, with browser compression negotiation; completed retries still replay.");
} finally {
  tail.resolve();
  await reader?.cancel().catch(() => {});
  await mf?.dispose();
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
}
