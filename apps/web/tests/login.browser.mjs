import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const origin = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Use a local Next server");
const windowsBinary = path.join(
  path.dirname(process.execPath),
  "node_modules/agent-browser/bin/agent-browser-win32-x64.exe",
);
const binary = process.argv[3] ?? (existsSync(windowsBinary) ? windowsBinary : "agent-browser");
const session = `web-login-regression-${process.pid}`;
const fixturePath = fileURLToPath(new URL("./fixtures/login.browser.js", import.meta.url));

function browser(...args) {
  const output = execFileSync(binary, ["--session", session, "--json", ...args], {
    encoding: "utf8",
    timeout: 60_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const result = JSON.parse(output);
  assert.ok(result.success, JSON.stringify(result));
  return result.data;
}

const evaluate = (code) =>
  browser("eval", "-b", Buffer.from(code).toString("base64")).result;
const wait = (condition) =>
  browser("wait", "--fn", `Boolean(${condition})`);
const check = (condition, label) => {
  assert.equal(evaluate(`Boolean(${condition})`), true, label);
  console.log(`PASS ${label}`);
};

try {
  browser(
    "--init-script",
    fixturePath,
    "open",
    new URL("/login", origin).href,
  );
  browser("set", "viewport", "1280", "900");
  wait('document.querySelector(".auth-form")');
  evaluate("window.__loginAudit.holdLogin = true; window.__loginAudit.holdProfile = true");
  browser("fill", 'input[name="email"]', "qa@example.test");
  browser("fill", 'input[name="password"]', "test-password");
  browser("click", 'button[type="submit"]');
  wait('document.querySelector(\'button[type="submit"]\').textContent.includes("正在登录")');
  check(
    'document.querySelector(\'button[type="submit"]\').disabled && document.querySelector(\'button[type="submit"]\').getAttribute("aria-busy") === "true"',
    "login: the submit button exposes a disabled busy state during authentication",
  );
  evaluate("window.__loginAudit.holdLogin = false");
  wait('location.pathname === "/chat"');
  check(
    'document.querySelector(".chat-shell") && document.querySelector(".chat-loading") === null',
    "login: the chat shell renders while the post-login profile check is still pending",
  );
  check(
    'window.__loginAudit.requests.some((request) => request.path.endsWith("/rpc/user/profile"))',
    "login: profile validation still runs in the background",
  );
  evaluate("window.__loginAudit.holdProfile = false");
  wait('document.querySelector(".chat-shell")');
  check(
    '!document.querySelector(".chat-loading")',
    "login: releasing profile validation leaves the application usable",
  );
  const errors = browser("errors");
  assert.deepEqual(errors.errors ?? [], [], "No uncaught browser exceptions");
  console.log("PASS login: no uncaught browser exceptions");
} catch (error) {
  console.error(error.message);
  if (error.stderr) console.error(String(error.stderr));
  if (error.stdout) console.error(String(error.stdout));
  try {
    console.error(browser("snapshot", "-i").snapshot);
  } catch {
    // Browser might have failed to launch.
  }
  process.exitCode = 1;
} finally {
  try {
    browser("close");
  } catch {
    // Preserve the original failure.
  }
}
