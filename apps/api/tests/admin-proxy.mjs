import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";

const require = createRequire(import.meta.url);
const adminRoot = resolve(import.meta.dirname, "../../admin");
const adminRequire = createRequire(join(adminRoot, "package.json"));
const { NextRequest } = adminRequire("next/server");
const workerRequire = createRequire(require.resolve("wrangler"));
const { build } = workerRequire("esbuild");
const bundle = await build({
  entryPoints: [join(adminRoot, "proxy.ts")],
  tsconfig: join(adminRoot, "tsconfig.json"),
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  external: ["next/server"],
  logLevel: "silent",
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  adminRequire,
  module,
  module.exports,
);
const { proxy } = module.exports;
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
try {
  process.env.NODE_ENV = "production";
  process.env.APP_ENV = "production";
  process.env.API_BASE_URL = "https://api.example";
  const request = () =>
    new NextRequest("https://admin.example/", {
      headers: {
        cookie:
          "admin_access_token=expired; admin_refresh_token=refresh; admin_session=session",
      },
    });
  let mode = "success";
  globalThis.fetch = async (url) => {
    if (mode === "offline") throw new Error("network failure");
    if (String(url).endsWith("/rpc/user/profile")) {
      return Response.json(
        {
          ok: false,
          error: {
            code: "AUTH.UNAUTHORIZED",
            message: "Access token is invalid",
          },
        },
        { status: 401 },
      );
    }
    if (mode === "revoked")
      return Response.json({ ok: false }, { status: 401 });
    if (mode === "unavailable")
      return Response.json({ ok: false }, { status: 503 });
    return Response.json({
      ok: true,
      data: {
        accessToken: "next-access",
        refreshToken: "next-refresh",
        expiresInSec: 120,
        refreshExpiresInSec: 1200,
        session: { sessionId: "session" },
      },
    });
  };
  const response = await proxy(request());
  assert.equal(response.cookies.get("admin_access_token").value, "next-access");
  const cookies = response.headers.getSetCookie();
  assert.ok(
    cookies.every(
      (value) => /;\s*Secure/i.test(value) && /;\s*HttpOnly/i.test(value),
    ),
  );
  assert.match(
    cookies.find((value) => value.startsWith("admin_access_token=")),
    /Max-Age=120(?:;|$)/,
  );
  assert.match(
    cookies.find((value) => value.startsWith("admin_refresh_token=")),
    /Max-Age=1200(?:;|$)/,
  );
  const expiredAccess = await proxy(
    new NextRequest("https://admin.example/", {
      headers: { cookie: "admin_refresh_token=refresh; admin_session=session" },
    }),
  );
  assert.equal(
    expiredAccess.cookies.get("admin_access_token")?.value,
    "next-access",
    "refresh survives removal of the expired access cookie",
  );
  mode = "revoked";
  assert.equal(
    (await proxy(request())).cookies.get("admin_access_token").value,
    "",
  );
  for (const failure of ["offline", "unavailable"]) {
    mode = failure;
    assert.equal(
      (await proxy(request())).headers.getSetCookie().length,
      0,
      "transient upstream failures do not delete login cookies",
    );
  }
  console.log(
    "PASS: Admin runtime proxy sets secure HttpOnly cookies, honors token TTLs, clears revoked sessions and preserves sessions on transient failures.",
  );
} finally {
  globalThis.fetch = originalFetch;
  process.env.NODE_ENV = originalEnv.NODE_ENV;
  for (const name of ["APP_ENV", "API_BASE_URL"]) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
}
