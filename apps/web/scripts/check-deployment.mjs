import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import worker from "../public/_worker.js";

const root = resolve(import.meta.dirname, "..");
assert.equal(
  await readFile(resolve(root, "out/_worker.js"), "utf8"),
  await readFile(resolve(root, "public/_worker.js"), "utf8"),
  "the Pages deployment must include the API proxy",
);
assert.deepEqual(
  JSON.parse(await readFile(resolve(root, "out/_routes.json"), "utf8")),
  {
    version: 1,
    include: ["/api/*"],
    exclude: [],
  },
);
const originalFetch = globalThis.fetch;
try {
  let calls = 0;
  let redirect = false;
  const tail = Promise.withResolvers();
  globalThis.fetch = async (request) => {
    calls++;
    assert.equal(request.url, "https://api.example/rpc/chat?test=1");
    assert.equal(request.redirect, "manual");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("origin"), "https://cow.example");
    assert.equal(
      request.headers.get("cookie"),
      "cow_web_access=access; cow_web_refresh=refresh",
    );
    assert.deepEqual(await request.json(), { messages: ["test"] });
    if (redirect)
      return new Response(null, {
        status: 302,
        headers: { location: "https://other.example" },
      });
    return new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode("first"));
          await tail.promise;
          controller.enqueue(new TextEncoder().encode("last"));
          controller.close();
        },
      }),
      {
        headers: {
          "content-type": "text/plain",
          "set-cookie":
            "cow_web_access=access; HttpOnly; Secure; SameSite=Lax; Path=/",
        },
      },
    );
  };
  const env = {
    API_BASE_URL: "https://api.example",
    ASSETS: { fetch: () => new Response("static asset") },
  };
  const request = () =>
    new Request("https://cow.example/api/rpc/chat?test=1", {
      method: "POST",
      headers: {
        origin: "https://cow.example",
        "content-type": "application/json",
        cookie:
          "analytics=private; cow_web_access=access; cow_web_refresh=refresh",
      },
      body: JSON.stringify({ messages: ["test"] }),
    });
  const response = await worker.fetch(request(), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, no-transform");
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  const reader = response.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "first");
  tail.resolve();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "last");
  await reader.cancel();
  assert.equal(
    await (
      await worker.fetch(new Request("https://cow.example/chat"), env)
    ).text(),
    "static asset",
  );
  assert.equal(
    (
      await worker.fetch(
        new Request("https://cow.example/api/auth/admin/logout"),
        env,
      )
    ).status,
    404,
  );
  assert.equal(calls, 1);
  redirect = true;
  assert.equal(
    (await worker.fetch(request(), env)).status,
    502,
    "API redirects must not move credentials to another host",
  );
  console.log(
    "PASS: Pages output includes proxy and routing; POSTs, auth cookies and partial streams survive forwarding; unrelated cookies and admin auth are excluded.",
  );
} finally {
  globalThis.fetch = originalFetch;
}
