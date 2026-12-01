#!/usr/bin/env node
/**
 * 杀掉正在监听指定 TCP 端口的进程（含其子进程树）。
 *
 * 用途：pnpm 的 predev 钩子会在每个 app 启动 dev server 前调用本脚本，
 * 清掉上一个会话遗留的 dev server，避免端口被占用导致 `pnpm dev` 启动失败。
 *
 * 用法：node kill-port.mjs <port> [port...]
 * 例：  node kill-port.mjs 3000 3006 8787
 */
import { execFileSync } from "node:child_process";

const isWindows = process.platform === "win32";

const ports = process.argv
  .slice(2)
  .map((v) => Number(v))
  .filter((n) => Number.isInteger(n) && n > 0 && n < 65536);

if (ports.length === 0) {
  console.error("用法: node kill-port.mjs <port> [port...]");
  process.exit(1);
}

/** 找出监听指定端口的 PID 列表（无占用时返回空数组）。 */
function findListeners(port) {
  if (isWindows) {
    const out = execFileSync("netstat", ["-ano", "-p", "tcp"], { encoding: "utf8" });
    const pids = new Set();
    for (const raw of out.split(/\r?\n/)) {
      const line = raw.trim();
      // 示例: TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    12345
      //       TCP    [::]:3000       [::]:0        LISTENING    12345
      const m = line.match(/^TCP\s+(\[::\]|[0-9.]+):(\d+)\s+\S+\s+LISTENING\s+(\d+)$/i);
      if (m && Number(m[2]) === port) pids.add(m[3]);
    }
    return [...pids];
  }
  try {
    const out = execFileSync("lsof", ["-ti", `tcp:${port}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** 构建 PID -> 直接子进程 PID 列表 的映射（POSIX 用）。 */
function buildChildMap() {
  const map = new Map();
  try {
    const out = execFileSync("ps", ["-eo", "pid=", "ppid="], { encoding: "utf8" });
    for (const raw of out.split(/\r?\n/)) {
      const m = raw.trim().match(/^(\d+)\s+(\d+)$/);
      if (!m) continue;
      const [, pid, ppid] = m;
      if (!map.has(ppid)) map.set(ppid, []);
      map.get(ppid).push(pid);
    }
  } catch {
    /* ps 不可用时只杀监听进程本身 */
  }
  return map;
}

/** 杀掉 PID 及其子进程树；返回该 PID 是否被成功处理。 */
function killTree(pid) {
  if (String(pid) === String(process.pid)) return false; // 绝不当误杀自己

  if (isWindows) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  }

  // POSIX: 后进先出遍历进程树，先杀子进程再杀自身
  const children = buildChildMap();
  const stack = [String(pid)];
  const seen = new Set();
  let ok = false;
  while (stack.length > 0) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    try {
      process.kill(Number(cur), "SIGKILL");
      ok = true;
    } catch {
      /* 进程已退出，忽略 */
    }
    for (const child of children.get(cur) ?? []) stack.push(child);
  }
  return ok;
}

const killed = [];
for (const port of ports) {
  for (const pid of findListeners(port)) {
    if (killTree(pid)) killed.push({ port, pid });
  }
}

if (killed.length > 0) {
  console.log(`[kill-port] 已终止 ${killed.length} 个占用端口的进程:`);
  for (const { port, pid } of killed) {
    console.log(`  - 端口 ${port}: PID ${pid}`);
  }
} else {
  console.log(`[kill-port] 端口 ${ports.join(", ")} 无占用进程，直接启动。`);
}
