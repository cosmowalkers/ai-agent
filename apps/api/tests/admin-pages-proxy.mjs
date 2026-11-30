import assert from "node:assert/strict";
import proxy from "../../admin/pages-proxy/_worker.js";

const originalFetch = globalThis.fetch;
const publicOrigin = "https://ai-agent-admin-6nj.pages.dev";
const runtimeOrigin = "https://ai-agent-admin-runtime.mengpangyu.workers.dev";

try {
  globalThis.fetch = async (request) => {
    assert.equal(request.url, `${runtimeOrigin}/profile?view=session`);
    assert.equal(request.method, "POST");
    assert.equal(await request.text(), "deployment-probe");
    assert.equal(request.headers.get("cookie"), "admin_refresh_token=fake");
    assert.equal(
      request.headers.get("x-forwarded-host"),
      new URL(publicOrigin).host,
    );
    assert.equal(request.headers.get("x-forwarded-proto"), "https");
    assert.equal(request.redirect, "manual");
    const headers = new Headers({
      location: `${runtimeOrigin}/profile?refreshed=true`,
      "cache-control": "public, max-age=3600",
    });
    headers.append(
      "set-cookie",
      "admin_access_token=fake; HttpOnly; Secure; Path=/",
    );
    headers.append(
      "set-cookie",
      "admin_refresh_token=fake; HttpOnly; Secure; Path=/",
    );
    return new Response(null, { status: 307, headers });
  };
  const response = await proxy.fetch(
    new Request(`${publicOrigin}/profile?view=session`, {
      method: "POST",
      body: "deployment-probe",
      headers: {
        cookie: "admin_refresh_token=fake",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "http",
      },
    }),
    {},
  );
  assert.equal(response.status, 307);
  assert.equal(
    response.headers.get("location"),
    `${publicOrigin}/profile?refreshed=true`,
  );
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get("cache-control"), "private, no-store");

  let streamController;
  const stream = new ReadableStream({
    start(controller) {
      streamController = controller;
      controller.enqueue(new TextEncoder().encode("partial"));
    },
  });
  globalThis.fetch = async () => new Response(stream);
  const streamed = await proxy.fetch(new Request(publicOrigin), {});
  const reader = streamed.body.getReader();
  const first = await Promise.race([
    reader.read(),
    new Promise((_, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Proxy buffered the response")),
        1000,
      );
      timeout.unref();
    }),
  ]);
  assert.equal(new TextDecoder().decode(first.value), "partial");
  streamController.close();
  assert.equal((await reader.read()).done, true);

  globalThis.fetch = async () => {
    throw new Error("unavailable");
  };
  assert.equal((await proxy.fetch(new Request(publicOrigin), {})).status, 502);
  assert.equal(
    (
      await proxy.fetch(new Request(publicOrigin), {
        ADMIN_RUNTIME_ORIGIN: "http://invalid.example",
      })
    ).status,
    503,
  );
  console.log(
    "PASS: Admin Pages forwards bodies and cookies, replaces spoofed forwarding headers, rewrites runtime redirects, disables cookie caching and preserves partial streams.",
  );
} finally {
  globalThis.fetch = originalFetch;
}
