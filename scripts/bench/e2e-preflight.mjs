#!/usr/bin/env node
/**
 * Check the local prerequisites for the browser regression suite.
 *
 * This deliberately does not deploy anything, start a server, log in, or
 * touch production. It checks an already-running local Web origin and prints
 * the exact command needed to continue.
 */
import { access, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import process from "node:process";

const root = resolve(import.meta.dirname, "../..");
const webRoot = resolve(root, "apps/web");
const checks = [];

function addCheck(name, ok, detail, required = true) {
  checks.push({ name, ok, detail, required });
}

function parseArgs(argv) {
  const values = {
    url: "http://127.0.0.1:3000",
    requireBuild: true,
  };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      console.log(`浏览器 E2E 启动条件检查

用法：
  pnpm --filter web build
  pnpm --filter web test:browser:preflight -- --url http://127.0.0.1:3000
  pnpm --filter web test:browser -- http://127.0.0.1:3000

说明：
  workspace.browser.mjs 使用真实浏览器和真实 DOM，但默认用 Fixture
  拦截 /rpc 请求，因此它是 Web 交互回归，不是生产 API E2E。
  真实 API E2E 需要另行提供本地 API、测试账号和模型替身。
`);
      process.exit(0);
    }
    if (argument === "--url") values.url = argv[++index];
    else if (argument.startsWith("--url=")) values.url = argument.slice("--url=".length);
    else if (argument === "--no-build-check") values.requireBuild = false;
    else throw new Error(`未知参数: ${argument}`);
  }
  return values;
}

async function fileExists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function commandExists(command) {
  try {
    execFileSync(process.platform === "win32" ? "where.exe" : "which", [command], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

async function checkOrigin(url) {
  try {
    const response = await fetch(new URL("/chat", url), {
      signal: AbortSignal.timeout(5_000),
      redirect: "manual",
    });
    const body = await response.text();
    return {
      ok: response.ok && body.includes("chat"),
      detail: `HTTP ${response.status}, ${body.length} bytes`,
    };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

const options = parseArgs(process.argv.slice(2));
const url = new URL(options.url);
addCheck(
  "Node.js",
  Number(process.versions.node.split(".")[0]) >= 24,
  `当前 ${process.version}，仓库要求 Node >=24`,
);
addCheck(
  "Web browser script",
  await fileExists(resolve(webRoot, "tests/workspace.browser.mjs")),
  "apps/web/tests/workspace.browser.mjs",
);
addCheck(
  "Browser fixture",
  await fileExists(resolve(webRoot, "tests/fixtures/workspace.browser.js")),
  "apps/web/tests/fixtures/workspace.browser.js",
);
addCheck(
  "agent-browser",
  commandExists("agent-browser") ||
    await fileExists(resolve(dirname(process.execPath), "node_modules/agent-browser/bin/agent-browser-win32-x64.exe")),
  "需要 agent-browser CLI 或本机 agent-browser 二进制",
);
if (options.requireBuild) {
  addCheck(
    "Web build output",
    await fileExists(resolve(webRoot, "out/chat.html")),
    "请先运行 pnpm --filter web build",
  );
}
addCheck(
  "Local origin",
  ["127.0.0.1", "localhost"].includes(url.hostname),
  `仅允许本地浏览器回归地址，当前为 ${url.origin}`,
);
const originResult = await checkOrigin(url);
addCheck("Web server", originResult.ok, originResult.detail);

for (const check of checks) {
  console.log(`${check.ok ? "PASS" : check.required ? "FAIL" : "WARN"} ${check.name}: ${check.detail}`);
}

const failures = checks.filter((check) => check.required && !check.ok);
if (failures.length > 0) {
  console.error(`\nE2E preflight failed: ${failures.length} 个必需条件未满足。`);
  process.exitCode = 1;
} else {
  console.log("\nE2E preflight passed. 下一步：");
  console.log(`  pnpm --filter web test:browser -- ${url.origin}`);
}
