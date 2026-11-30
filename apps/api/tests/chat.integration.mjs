// Runs against an isolated, in-memory D1. No account or model credentials needed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { Miniflare, convertV4MiniflareOptions } = workerRequire("miniflare");
const { build } = workerRequire("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-integration-"));
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "cow-test", modules: true, script: "export default {fetch(){return new Response('test')}}",
    compatibilityDate: "2026-10-26", d1Databases: ["DB"],
  }],
}));
const originalFetch = globalThis.fetch;
try {
  await build({
    stdin: { contents: 'export { default as app } from "./src/app"; export { signAccessToken } from "./src/modules/auth/jwt";', resolveDir: root },
    tsconfig: join(root, "tsconfig.json"), bundle: true, platform: "node", format: "esm",
    outfile: join(temp, "app.mjs"), logLevel: "silent",
  });
  const { app, signAccessToken } = await import(pathToFileURL(join(temp, "app.mjs")));
  const db = await mf.getD1Database("DB", "cow-test");
  const sql = (statement, ...params) => db.prepare(statement).bind(...params).run();
  async function migrate(file) {
    const text = await readFile(join(root, "migrations", file), "utf8");
    for (const statement of text.split(";").filter((part) => part.trim())) await db.prepare(statement).run();
  }
  for (const name of ["0001_admin_auth.sql", "0002_default_avatar_versions.sql", "0003_manageable_roles.sql", "0004_subscriptions.sql", "0005_agent_companions.sql", "0006_agent_chat_memory.sql"]) await migrate(name);
  const now = Date.now();
  for (const id of ["alice", "bob"]) {
    await sql("INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES(?,'active',?, ?, ?)", id, id, now, now);
    await sql("INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES(?,?,'role-web-user','active',?)", id, id, now);
    await sql("INSERT INTO auth_sessions(id,user_id,application_id,session_type,created_at_ms,expires_at_ms) VALUES(?,?,'app-web','web',?,?)", id, id, now, now + 3600000);
  }
  await sql("INSERT INTO user_agent_companions(id,user_id,name,handle,headline,relationship,topic,chemistry,chemistry_label,rhythm,profile_note,created_at_ms,updated_at_ms) VALUES('legacy-agent','alice','Legacy','legacy','old','old','old','','','old','old',?,?)", now, now);
  await sql("INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms) VALUES('legacy-conv','alice','legacy-agent','保留的旧对话',?,?)", now, now);
  await migrate("0007_cow_conversations.sql");
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM agent_conversations WHERE id='legacy-conv'").first()).n, 1);
  const secret = "cow-test-only-access-secret";
  const tokens = {};
  for (const id of ["alice", "bob"]) tokens[id] = await signAccessToken({ claims: { sub: id, sid: id, app: "web", roles: ["web_user"] }, secret, ttlSec: 3600 });
  const env = { DB: db, APP_ENV: "test", JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: "test-refresh", ACCESS_TOKEN_TTL_SEC: "900", REFRESH_TOKEN_TTL_SEC: "3600", DEEPSEEK_API_KEY: "test", DEEPSEEK_BASE_URL: "https://model.example/v1", WEB_ORIGIN: "http://localhost:3000" };
  let tasks = [];
  async function request(path, method = "GET", body, user = "alice") {
    return app.request(`http://api.test/rpc/chat${path}`, { method, headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer ${tokens[user]}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, env, { waitUntil: (task) => tasks.push(task), passThroughOnException() {} });
  }
  async function data(path, method, body, user) {
    const response = await request(path, method, body, user);
    const result = await response.json();
    assert.ok(response.ok && result.ok, JSON.stringify(result));
    return result.data;
  }
  async function drain() { await Promise.all(tasks); tasks = []; }
  assert.equal((await request("/conversations", "GET", undefined, null)).status, 401);
  const first = await data("/conversations", "POST");
  const second = await data("/conversations", "POST");
  assert.notEqual(first.id, second.id);
  assert.equal((await request(`/conversations/${first.id}`, "GET", undefined, "bob")).status, 404);
  assert.equal((await request(`/conversations/${first.id}`, "PATCH", { title: "盗取" }, "bob")).status, 404);
  assert.equal((await request(`/conversations/${first.id}`, "DELETE", undefined, "bob")).status, 404);
  await data(`/conversations/${first.id}`, "PATCH", { title: "书店 100%_日常" });
  assert.equal((await data("/conversations?q=100%25_")).conversations.length, 1);
  assert.equal((await request("/conversations?cursor=bad")).status, 400);
  let mode = "success";
  let capturedPrompt;
  let upstreamCalls = 0;
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith("https://model.example/")) return originalFetch(url, options);
    upstreamCalls++;
    capturedPrompt = JSON.parse(options.body).messages;
    if (mode === "failure") return new Response("unavailable", { status: 503 });
    if (mode === "slow") {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"先说一点"}}]}\n\n'));
          options.signal.addEventListener("abort", () => controller.error(new Error("aborted")), { once: true });
        },
      }));
    }
    const text = mode === "broken"
      ? 'data: {"choices":[{"delta":{"content":"未完成"}}]}\n\n'
      : 'data: {"choices":[{"delta":{"content":"听到你说的了。"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"一起慢慢聊。"},"finish_reason":null}]}\n\ndata: [DONE]\n\n';
    const bytes = new TextEncoder().encode(text);
    return new Response(new ReadableStream({
      start(controller) {
        // Split inside multibyte UTF-8 characters and across SSE lines.
        for (let offset = 0; offset < bytes.length; offset += 7) controller.enqueue(bytes.slice(offset, offset + 7));
        controller.close();
      },
    }));
  };
  const turn = (id, text = "请记住，我喜欢逛小书店。", conversationId = first.id) => ({ conversationId, messages: [{ id, role: "user", parts: [{ type: "text", text }] }] });
  const response = await request("", "POST", turn("turn-one"));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "听到你说的了。一起慢慢聊。");
  await drain();
  const calls = upstreamCalls;
  assert.equal(await (await request("", "POST", turn("turn-one"))).text(), "听到你说的了。一起慢慢聊。");
  assert.equal(upstreamCalls, calls, "completed retries replay without a second model call");
  assert.equal((await data(`/conversations/${first.id}`)).messages.length, 2);
  assert.ok((await data("/conversations?q=小书店")).conversations.some((row) => row.id === first.id));
  assert.ok((await data("/memories")).memories.length > 0);
  await data("/preferences", "PATCH", { memoryEnabled: false });
  assert.equal((await data("/workspace")).memoryEnabled, false);
  assert.equal((await db.prepare("SELECT memory_enabled enabled FROM user_agent_companions WHERE id='legacy-agent'").first()).enabled, 0);
  const beforeMemories = (await data("/memories")).memories.length;
  const disabled = await request("", "POST", turn("turn-off", "请记住，我最喜欢看天文书。", second.id));
  await disabled.text(); await drain();
  assert.ok(!capturedPrompt[0].content.includes("小书店"), "disabled memories must not enter another conversation");
  assert.equal((await data("/memories")).memories.length, beforeMemories);
  mode = "failure";
  assert.equal((await request("", "POST", turn("retry-me", "重试测试", second.id))).status, 502);
  mode = "success";
  await (await request("", "POST", turn("retry-me", "重试测试", second.id))).text(); await drain();
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM agent_conversation_messages WHERE conversation_id=? AND client_message_id='retry-me'").bind(second.id).first()).n, 1);
  mode = "broken";
  await assert.rejects(async () => (await request("", "POST", turn("broken", "断流测试", second.id))).text());
  await drain();
  assert.equal((await db.prepare("SELECT status FROM agent_conversation_messages WHERE conversation_id=? AND client_message_id='broken:assistant'").bind(second.id).first()).status, "failed");
  mode = "slow";
  const slow = await request("", "POST", turn("stop", "停止测试", second.id));
  const reader = slow.body.getReader();
  assert.ok((await reader.read()).value.length);
  assert.equal((await request("", "POST", turn("collision", "并发测试", second.id))).status, 409);
  await reader.cancel(); await drain();
  assert.equal((await db.prepare("SELECT active_turn_id lease FROM agent_conversations WHERE id=?").bind(second.id).first()).lease, null);
  assert.equal((await db.prepare("SELECT status FROM agent_conversation_messages WHERE conversation_id=? AND client_message_id='stop:assistant'").bind(second.id).first()).status, "failed");
  mode = "success";
  // History and conversation cursors must not skip rows sharing one timestamp.
  for (let i = 0; i < 45; i++) {
    await sql("INSERT INTO agent_conversation_messages(id,conversation_id,user_id,agent_id,role,content,created_at_ms) SELECT ?,id,user_id,agent_id,'user',?,? FROM agent_conversations WHERE id=?", `tie-${String(i).padStart(3, "0")}`, `分页消息 ${i}`, now + 999999, first.id);
    await sql("INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms) SELECT ?,'alice',agent_id,?, ?, ? FROM agent_conversations WHERE id=?", `page-${String(i).padStart(3, "0")}`, `分页会话 ${i}`, now, now + 999999, first.id);
  }
  const seen = new Set();
  let cursor;
  do {
    const page = await data(`/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    page.conversations.forEach((row) => { assert.ok(!seen.has(row.id)); seen.add(row.id); });
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(seen.size, 48);
  const messageIds = new Set();
  do {
    const page = await data(`/conversations/${first.id}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    page.messages.forEach((row) => { assert.ok(!messageIds.has(row.id)); messageIds.add(row.id); });
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(messageIds.size, 47);
  const memory = (await data("/memories")).memories[0];
  assert.equal((await request(`/memories/${memory.id}`, "DELETE", undefined, "bob")).status, 404);
  await data(`/conversations/${first.id}`, "DELETE");
  assert.equal((await data("/memories")).memories.length, beforeMemories, "deleting a conversation must preserve independent memories");
  assert.equal((await db.prepare("SELECT source_message_id source FROM agent_memories WHERE id=?").bind(memory.id).first()).source, null);
  await data("/memories", "DELETE");
  assert.equal((await data("/memories")).memories.length, 0);
  assert.equal((await request("/inbox", "POST", {})).status, 404);
  console.log("PASS: legacy migration, ownership, search escaping, tied cursors, shared memory controls, stream chunks, replay, failure retry, stop, leases, and deletion.");
  if (process.argv.includes("--serve")) {
    const { hash } = require("bcryptjs");
    const password = await hash("cow-browser-test", 4);
    await sql("INSERT INTO user_emails(id,user_id,email,normalized_email,is_primary,source,created_at_ms,updated_at_ms) VALUES('browser-email','alice','cow@example.test','cow@example.test',1,'manual',?,?)", now, now);
    await sql("UPDATE users SET primary_email_id='browser-email' WHERE id='alice'");
    await sql("INSERT INTO password_credentials(id,user_id,email_id,password_hash,password_algo,password_updated_at_ms,created_at_ms,updated_at_ms) VALUES('browser-password','alice','browser-email',?,'bcrypt',?,?,?)", password, now, now, now);
    await data("/preferences", "PATCH", { memoryEnabled: true });
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith("https://model.example/")) return originalFetch(url, options);
      const lastText = JSON.parse(options.body).messages.at(-1).content;
      if (lastText.includes("触发失败")) return new Response("fixture failure", { status: 503 });
      return new Response(new ReadableStream({
        start(controller) {
          const chunks = ["听到你说的了。", "\n\n", "今天有什么", "想和我分享的", "小事吗？"];
          let index = 0;
          const timer = setInterval(() => {
            if (options.signal.aborted) { clearInterval(timer); return; }
            if (index < chunks.length) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[index++] } }] })}\n\n`));
            else { clearInterval(timer); controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); controller.close(); }
          }, 350);
          options.signal.addEventListener("abort", () => { clearInterval(timer); try { controller.error(new Error("aborted")); } catch {} }, { once: true });
        },
      }));
    };
    const server = createServer(async (incoming, outgoing) => {
      try {
        const chunks = [];
        for await (const chunk of incoming) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        const response = await app.fetch(new Request(`http://127.0.0.1:8787${incoming.url}`, {
          method: incoming.method, headers: incoming.headers,
          ...(body.length ? { body } : {}),
        }), env, { waitUntil: (task) => { void task.catch(console.error); }, passThroughOnException() {} });
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        const reader = response.body?.getReader();
        if (!reader) { outgoing.end(); return; }
        outgoing.on("close", () => { void reader.cancel().catch(() => {}); });
        while (true) {
          const result = await reader.read();
          if (result.done) break;
          outgoing.write(result.value);
        }
        outgoing.end();
      } catch { outgoing.destroy(); }
    });
    await new Promise((resolve) => server.listen(8787, "127.0.0.1", resolve));
    console.log("Isolated browser fixture: http://127.0.0.1:8787 (cow@example.test / cow-browser-test).");
    await new Promise((resolve) => {
      const stop = () => server.close(resolve);
      process.once("SIGINT", stop); process.once("SIGTERM", stop);
    });
  }
} finally {
  globalThis.fetch = originalFetch;
  await mf.dispose();
  await rm(temp, { recursive: true, force: true });
}
