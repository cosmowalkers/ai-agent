import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { build } = workerRequire("esbuild");
const webRoot = resolve(import.meta.dirname, "../../web");
const bundle = await build({
  stdin: {
    contents:
      'export { authFetch } from "./src/lib/http-client"; export { loginByPassword } from "./src/auth/auth-api"; export { bootstrapSession } from "./src/auth/bootstrap-session";',
    resolveDir: webRoot,
  },
  tsconfig: join(webRoot, "tsconfig.json"),
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  logLevel: "silent",
});
const newTab = () => {
  const module = { exports: {} };
  new Function("module", "exports", bundle.outputFiles[0].text)(
    module,
    module.exports,
  );
  return module.exports;
};
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);
const originalEnv = { ...process.env };
try {
  process.env.NEXT_PUBLIC_APP_ENV = "production";
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example";
  const removedKeys = [];
  const window = new EventTarget();
  window.location = { origin: "https://cow.example" };
  window.localStorage = {
    removeItem: (key) => removedKeys.push(key),
    getItem: () => assert.fail("auth must not read tokens from localStorage"),
    setItem: () => assert.fail("auth must not write tokens to localStorage"),
  };
  globalThis.window = window;
  let lockTail = Promise.resolve();
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      locks: {
        request: (_name, task) => {
          const result = lockTail.then(task);
          lockTail = result.catch(() => {});
          return result;
        },
      },
    },
  });
  let accessValid = false;
  let refreshes = 0;
  let requests = 0;
  let offline = false;
  const failure = () =>
    Response.json(
      {
        ok: false,
        error: {
          code: "AUTH.UNAUTHORIZED",
          message: "Access token is invalid",
        },
      },
      { status: 401 },
    );
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    assert.equal(request.credentials, "include");
    assert.equal(request.headers.has("authorization"), false);
    assert.equal(new URL(request.url).origin, "https://cow.example");
    if (request.url.endsWith("/auth/web/password/login")) {
      assert.deepEqual(await request.json(), {
        email: "alice@example.test",
        password: "test-password",
      });
      return Response.json({
        ok: true,
        data: {
          session: {
            userId: "alice",
            sessionId: "session",
            app: "web",
            roles: ["web_user"],
            expiresAtMs: Date.now() + 3600_000,
          },
        },
      });
    }
    if (request.url.endsWith("/rpc/user/profile"))
      return accessValid ? Response.json({ ok: true }) : failure();
    if (request.url.endsWith("/auth/web/token/refresh")) {
      refreshes++;
      if (offline) throw new Error("offline");
      assert.equal(
        await request.text(),
        "",
        "refresh sends no token in the body",
      );
      accessValid = true;
      return Response.json({
        ok: true,
        data: {
          session: {
            userId: "alice",
            sessionId: "session",
            app: "web",
            roles: ["web_user"],
            expiresAtMs: Date.now() + 3600_000,
          },
        },
      });
    }
    requests++;
    const body = await request.text();
    assert.equal(body, '{"message":"hello"}');
    return accessValid ? new Response("reply") : failure();
  };
  const firstTab = newTab();
  const secondTab = newTab();
  firstTab.bootstrapSession();
  assert.deepEqual(removedKeys, ["web:client-session"]);
  await firstTab.loginByPassword("alice@example.test", "test-password");
  const post = () =>
    new Request("https://cow.example/api/rpc/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });
  const responses = await Promise.all([
    firstTab.authFetch(post()),
    firstTab.authFetch(post()),
    secondTab.authFetch(post()),
  ]);
  assert.deepEqual(
    await Promise.all(responses.map((response) => response.text())),
    ["reply", "reply", "reply"],
  );
  assert.equal(
    refreshes,
    1,
    "concurrent requests and tabs share one cookie rotation",
  );
  assert.equal(requests, 6, "Request bodies remain usable on every retry");
  accessValid = false;
  offline = true;
  let clears = 0;
  window.addEventListener("web-client-session-changed", () => clears++);
  await assert.rejects(() => firstTab.authFetch(post()), /offline/);
  assert.equal(
    clears,
    0,
    "temporary network failures do not clear session metadata",
  );
  console.log(
    "PASS: browser auth stores no tokens, removes legacy credentials, uses same-origin cookies, coordinates refresh across requests/tabs, preserves request bodies and tolerates temporary refresh failures.",
  );
} finally {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  if (originalNavigator)
    Object.defineProperty(globalThis, "navigator", originalNavigator);
  for (const name of ["NEXT_PUBLIC_APP_ENV", "NEXT_PUBLIC_API_BASE_URL"]) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
}
