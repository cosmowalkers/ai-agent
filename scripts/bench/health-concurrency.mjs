#!/usr/bin/env node
/**
 * Repeatable local /health concurrency baseline.
 *
 * By default this script starts an isolated Wrangler dev server on an
 * available port, exercises it, and removes the server before exiting.
 *
 * Examples:
 *   node scripts/bench/health-concurrency.mjs
 *   node scripts/bench/health-concurrency.mjs --url http://127.0.0.1:8788 --requests 100
 *   node scripts/bench/health-concurrency.mjs --concurrency 1,5,10 --format json
 */
import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const apiRoot = resolve(root, "apps/api");

const defaults = {
  host: "127.0.0.1",
  concurrency: [1, 5, 10, 20, 50],
  requests: 50,
  timeoutMs: 10_000,
  startupTimeoutMs: 45_000,
  format: "table",
};

function parseArgs(argv) {
  const values = { ...defaults };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      printHelp();
      process.exit(0);
    }
    if (!argument.startsWith("--")) throw new Error(`未知参数: ${argument}`);
    const [key, inlineValue] = argument.slice(2).split("=", 2);
    const value = inlineValue ?? argv[++index];
    if (value === undefined) throw new Error(`参数缺少值: --${key}`);
    if (key === "url") values.url = value;
    else if (key === "host") values.host = value;
    else if (key === "port") values.port = parsePositiveInteger(value, "port");
    else if (key === "concurrency") {
      values.concurrency = value
        .split(/[,\s]+/)
        .map((item) => parsePositiveInteger(item, "concurrency"));
    } else if (key === "requests") values.requests = parsePositiveInteger(value, "requests");
    else if (key === "timeout-ms") values.timeoutMs = parsePositiveInteger(value, "timeout-ms");
    else if (key === "startup-timeout-ms") values.startupTimeoutMs = parsePositiveInteger(value, "startup-timeout-ms");
    else if (key === "format" && ["table", "json"].includes(value)) values.format = value;
    else throw new Error(`未知参数或参数值无效: --${key}`);
  }
  if (values.concurrency.length === 0) throw new Error("至少需要一个并发档位");
  return values;
}

function parsePositiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`--${name} 必须是正整数`);
  }
  return parsed;
}

function printHelp() {
  console.log(`本地 /health 并发基线

默认行为：启动临时 Wrangler 本地 Worker，自动选择可用端口，测试完成后清理进程。

选项：
  --url <url>                  复用已经运行的 API，不启动 Wrangler
  --host <host>                临时 Worker 监听地址，默认 127.0.0.1
  --port <port>                指定临时端口；省略时动态申请
  --concurrency <1,5,10>       并发档位，默认 1,5,10,20,50
  --requests <n>               每个档位总请求数，默认 50
  --timeout-ms <n>             单请求超时，默认 10000
  --startup-timeout-ms <n>     Worker 启动超时，默认 45000
  --format <table|json>        输出格式，默认 table
`);
}

async function findAvailablePort(host, requestedPort) {
  if (requestedPort) return requestedPort;
  const server = net.createServer();
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolvePromise);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : undefined;
  await new Promise((resolvePromise) => server.close(resolvePromise));
  if (!port) throw new Error("无法申请临时端口");
  return port;
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const index = Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1);
  return values[index];
}

function round(value) {
  return value === null ? null : Number(value.toFixed(2));
}

async function waitForHealth(url, timeoutMs, child) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "尚未收到响应";
  while (Date.now() < deadline) {
    if (child?.exitCode !== null) {
      throw new Error(`本地 API 在启动阶段退出，exitCode=${child.exitCode}\n${child.stderrTail}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
  }
  throw new Error(`本地 API 未在 ${timeoutMs}ms 内就绪: ${lastError}\n${child?.stderrTail ?? ""}`);
}

function startApi({ host, port, persistence }) {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const child = spawn(
    command,
    [
      "--filter",
      "@repo/api",
      "exec",
      "wrangler",
      "dev",
      "--local",
      "--ip",
      host,
      "--port",
      String(port),
      "--persist-to",
      persistence,
      "--show-interactive-dev-session=false",
      "--log-level",
      "error",
    ],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32",
    },
  );
  child.stderrTail = "";
  child.stdoutTail = "";
  child.stderr.on("data", (chunk) => {
    child.stderrTail = `${child.stderrTail}${chunk}`.slice(-4_000);
  });
  child.stdout.on("data", (chunk) => {
    child.stdoutTail = `${child.stdoutTail}${chunk}`.slice(-4_000);
  });
  return child;
}

async function stopProcessTree(child, port) {
  if (!child) return;
  if (process.platform === "win32") {
    try {
      await execFileAsync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
    } catch {
      /* The process may have exited before cleanup. */
    }
  } else {
    child.kill("SIGTERM");
  }
  await new Promise((resolvePromise) => {
    const timer = setTimeout(resolvePromise, 3_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolvePromise();
    });
  });
  // A child wrapper can survive taskkill/termination on some shells. The
  // selected port belongs to this benchmark, so a final port cleanup is safe.
  if (port) {
    const cleanup = resolve(root, "scripts/kill-port.mjs");
    try {
      await execFileAsync(process.execPath, [cleanup, String(port)], { cwd: root });
    } catch {
      /* No listener is the desired final state. */
    }
  }
}

async function runLevel(url, concurrency, totalRequests, timeoutMs) {
  const startedAt = performance.now();
  let nextRequest = 0;
  const samples = [];
  const errors = [];
  async function worker() {
    while (true) {
      const requestIndex = nextRequest++;
      if (requestIndex >= totalRequests) return;
      const requestStartedAt = performance.now();
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(timeoutMs),
          headers: { accept: "application/json" },
        });
        await response.arrayBuffer();
        const latencyMs = performance.now() - requestStartedAt;
        if (response.ok) samples.push(latencyMs);
        else errors.push({ kind: "http", status: response.status, latencyMs });
      } catch (error) {
        errors.push({
          kind: "network",
          message: error instanceof Error ? error.message : String(error),
          latencyMs: performance.now() - requestStartedAt,
        });
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  samples.sort((a, b) => a - b);
  const total = samples.length + errors.length;
  const errorCounts = {};
  for (const error of errors) {
    const key = error.kind === "http" ? `http_${error.status}` : "network";
    errorCounts[key] = (errorCounts[key] ?? 0) + 1;
  }
  return {
    concurrency,
    requests: total,
    successful: samples.length,
    errors: errors.length,
    successRate: round(total === 0 ? 0 : (samples.length / total) * 100),
    errorRate: round(total === 0 ? 0 : (errors.length / total) * 100),
    p50Ms: round(percentile(samples, 0.5)),
    p95Ms: round(percentile(samples, 0.95)),
    p99Ms: round(percentile(samples, 0.99)),
    minMs: round(samples[0] ?? null),
    maxMs: round(samples.at(-1) ?? null),
    elapsedMs: round(performance.now() - startedAt),
    errorCounts,
  };
}

function printTable({ url, results, startedServer }) {
  console.log(`Target: ${url}`);
  console.log(`Server: ${startedServer ? "temporary Wrangler (auto-cleaned)" : "existing URL"}`);
  console.table(results.map(({ errorCounts, ...result }) => ({
    ...result,
    errorCounts: Object.keys(errorCounts).length ? JSON.stringify(errorCounts) : "",
  })));
}

const options = parseArgs(process.argv.slice(2));
let child;
let persistence;
let port;
try {
  let targetUrl;
  if (options.url) {
    targetUrl = new URL(options.url);
  } else {
    port = await findAvailablePort(options.host, options.port);
    persistence = await mkdtemp(resolve(tmpdir(), "ai-agent-health-bench-"));
    child = startApi({ host: options.host, port, persistence });
    targetUrl = new URL(`http://${options.host}:${port}/health`);
    await waitForHealth(targetUrl, options.startupTimeoutMs, child);
  }
  if (targetUrl.pathname !== "/health") targetUrl.pathname = "/health";
  const results = [];
  for (const concurrency of options.concurrency) {
    results.push(await runLevel(
      targetUrl,
      concurrency,
      options.requests,
      options.timeoutMs,
    ));
  }
  const report = {
    generatedAt: new Date().toISOString(),
    target: targetUrl.toString(),
    startedServer: Boolean(child),
    options: {
      concurrency: options.concurrency,
      requestsPerLevel: options.requests,
      timeoutMs: options.timeoutMs,
    },
    results,
  };
  if (options.format === "json") console.log(JSON.stringify(report, null, 2));
  else printTable({ url: targetUrl, results, startedServer: Boolean(child) });
} finally {
  await stopProcessTree(child, port);
  if (persistence) await rm(persistence, { recursive: true, force: true });
}
