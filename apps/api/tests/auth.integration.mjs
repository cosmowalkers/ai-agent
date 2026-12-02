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
const { hash } = require("bcryptjs");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-auth-"));
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "auth-test",
        modules: true,
        script: "export default {fetch(){return new Response('test')}}",
        compatibilityDate: "2026-10-26",
        d1Databases: ["DB"],
      },
    ],
  }),
);
try {
  await build({
    entryPoints: [join(root, "src/app.ts")],
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "app.mjs"),
    logLevel: "silent",
  });
  const { default: app } = await import(pathToFileURL(join(temp, "app.mjs")));
  const db = await mf.getD1Database("DB", "auth-test");
  for (const name of [
    "0001_admin_auth.sql",
    "0002_default_avatar_versions.sql",
    "0003_manageable_roles.sql",
    "0004_subscriptions.sql",
    "0005_agent_companions.sql",
    "0006_agent_chat_memory.sql",
    "0007_cow_conversations.sql",
    "0008_agent_safety_prompts.sql",
    "0009_agent_message_feedbacks.sql",
    "0010_agent_proactive_care.sql",
    "0011_memory_integrity.sql",
    "0012_skills.sql",
    "0013_skill_runtime.sql",
  ]) {
    const text = await readFile(join(root, "migrations", name), "utf8");
    for (const statement of text.split(";").filter((part) => part.trim()))
      await db.prepare(statement).run();
  }
  const now = Date.now();
  const sql = (statement, ...params) =>
    db
      .prepare(statement)
      .bind(...params)
      .run();
  await sql(
    "INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES('alice','active','Alice',?,?)",
    now,
    now,
  );
  await sql(
    "INSERT INTO user_emails(id,user_id,email,normalized_email,is_primary,source,created_at_ms,updated_at_ms) VALUES('alice-email','alice','alice@example.test','alice@example.test',1,'manual',?,?)",
    now,
    now,
  );
  await sql("UPDATE users SET primary_email_id='alice-email' WHERE id='alice'");
  await sql(
    "INSERT INTO password_credentials(id,user_id,email_id,password_hash,password_algo,password_updated_at_ms,created_at_ms,updated_at_ms) VALUES('alice-password','alice','alice-email',?,'bcrypt',?,?,?)",
    await hash("test-password", 4),
    now,
    now,
    now,
  );
  await sql(
    "INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES('alice-web','alice','role-web-user','active',?)",
    now,
  );
  const env = {
    DB: db,
    APP_ENV: "production",
    JWT_ACCESS_SECRET: "access-test-secret",
    JWT_REFRESH_SECRET: "refresh-test-secret",
    ACCESS_TOKEN_TTL_SEC: "900",
    REFRESH_TOKEN_TTL_SEC: "3600",
    WEB_ORIGIN: "https://cow.example",
    ADMIN_ORIGIN: "https://admin.example",
  };
  const loginBody = { email: "alice@example.test", password: "test-password" };
  const jar = (response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
  const request = (
    path,
    {
      method = "GET",
      cookie,
      origin = env.WEB_ORIGIN,
      body,
      headers = {},
    } = {},
  ) =>
    app.request(
      `https://api.example${path}`,
      {
        method,
        headers: {
          ...(origin ? { origin } : {}),
          ...(cookie ? { cookie } : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );

  const invalidCredentials = await request("/auth/web/password/login", {
    method: "POST",
    body: { email: loginBody.email, password: "wrong-password" },
  });
  assert.equal(invalidCredentials.status, 401);
  assert.deepEqual((await invalidCredentials.json()).error, {
    code: "AUTH.INVALID_CREDENTIALS",
    message: "Invalid credentials",
  });

  const additionalOrigin = "https://cow-fallback.example";
  assert.equal(
    (
      await request("/auth/web/password/login", {
        method: "POST",
        body: loginBody,
        origin: additionalOrigin,
      })
    ).status,
    403,
    "unconfigured fallback domains cannot authenticate",
  );
  env.WEB_ADDITIONAL_ORIGINS = ` ${additionalOrigin} `;
  const fallbackLogin = await request("/auth/web/password/login", {
    method: "POST",
    body: loginBody,
    origin: additionalOrigin,
  });
  assert.equal(fallbackLogin.status, 200);
  assert.equal(
    fallbackLogin.headers.get("access-control-allow-origin"),
    additionalOrigin,
  );
  assert.equal(
    (
      await request("/auth/web/token/refresh", {
        method: "POST",
        cookie: jar(fallbackLogin),
        origin: additionalOrigin,
      })
    ).status,
    200,
  );
  for (const origin of [
    `${additionalOrigin}.evil.example`,
    env.ADMIN_ORIGIN,
    "https://preview.cow-fallback.example",
  ]) {
    const denied = await request("/auth/web/password/login", {
      method: "POST",
      body: loginBody,
      origin,
    });
    assert.equal(denied.status, 403, "Web origins require an exact match");
  }

  const login = await request("/auth/web/password/login", {
    method: "POST",
    body: loginBody,
  });
  assert.equal(login.status, 200);
  const payload = await login.json();
  assert.equal(payload.ok, true);
  assert.equal("accessToken" in payload.data, false);
  assert.equal("refreshToken" in payload.data, false);
  assert.equal(login.headers.get("access-control-allow-credentials"), "true");
  assert.equal(
    login.headers.get("access-control-allow-origin"),
    env.WEB_ORIGIN,
  );
  assert.equal(login.headers.getSetCookie().length, 2);
  for (const cookie of login.headers.getSetCookie()) {
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.doesNotMatch(cookie, /Domain=/i);
  }
  const cookies = jar(login);
  assert.equal(
    (await request("/rpc/user/profile", { cookie: cookies })).status,
    200,
  );
  assert.equal(
    (
      await request("/rpc/chat/conversations", {
        method: "POST",
        cookie: cookies,
        origin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/rpc/chat/conversations", {
        method: "POST",
        cookie: cookies,
        origin: null,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/auth/web/password/login", {
        method: "POST",
        body: loginBody,
        origin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/auth/web/token/refresh", {
        method: "POST",
        cookie: cookies,
        origin: "https://evil.example",
      })
    ).status,
    403,
  );
  const refresh = await request("/auth/web/token/refresh", {
    method: "POST",
    cookie: cookies,
  });
  assert.equal(refresh.status, 200);
  assert.notEqual(jar(refresh), cookies);
  assert.equal("refreshToken" in (await refresh.json()).data, false);
  assert.equal(
    (await request("/rpc/user/profile", { cookie: jar(refresh) })).status,
    200,
  );
  const replay = await request("/auth/web/token/refresh", {
    method: "POST",
    cookie: cookies,
  });
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).error.code, "AUTH.REFRESH_REUSED");
  assert.equal(
    (await request("/rpc/user/profile", { cookie: jar(refresh) })).status,
    401,
    "replay revokes the session",
  );
  const secondLogin = await request("/auth/web/password/login", {
    method: "POST",
    body: loginBody,
  });
  const logout = await request("/auth/web/logout", {
    method: "POST",
    cookie: jar(secondLogin),
  });
  assert.equal(logout.status, 200);
  assert.ok(
    logout.headers.getSetCookie().every((cookie) => /Max-Age=0/i.test(cookie)),
  );
  assert.equal(
    (await request("/rpc/user/profile", { cookie: jar(secondLogin) })).status,
    401,
  );
  const anonymousLogout = await request("/auth/web/logout", { method: "POST" });
  assert.equal(anonymousLogout.status, 200, "logout is idempotent");
  assert.equal(
    (await request("/rpc/user/profile", { cookie: "cow_web_access=%invalid" }))
      .status,
    401,
  );
  assert.equal(
    (
      await request("/auth/admin/token/refresh", {
        method: "POST",
        body: {
          refreshToken: decodeURIComponent(
            jar(secondLogin).split("cow_web_refresh=")[1],
          ),
        },
      })
    ).status,
    401,
    "web refresh credentials do not authenticate admin",
  );
  console.log(
    "PASS: HttpOnly cookie login, secure production flags, CORS, CSRF, rotation, replay revocation, logout, malformed credentials and application isolation.",
  );
} finally {
  await mf.dispose();
  await rm(temp, { recursive: true, force: true });
}
