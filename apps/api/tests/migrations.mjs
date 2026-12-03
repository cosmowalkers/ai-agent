import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const wrangler = resolve(
  dirname(require.resolve("wrangler")),
  "../bin/wrangler.js",
);
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-migrations-"));
const run = (args) =>
  spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
  });
const execute = (path, statement) =>
  run([
    wrangler,
    "d1",
    "execute",
    "ai-agent-local-auth",
    "--local",
    "--persist-to",
    path,
    "--json",
    "--command",
    statement,
  ]);
try {
  const fresh = join(temp, "fresh");
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = run(["scripts/migrate-local.mjs", "--persist-to", fresh]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  const history = execute(fresh, "SELECT COUNT(*) AS count FROM d1_migrations");
  assert.equal(history.status, 0, history.stderr);
  const migrationCount = JSON.parse(history.stdout)[0].results[0].count;
  const migrationFiles = await readdir(join(root, "migrations"));
  assert.equal(
    migrationCount,
    migrationFiles.filter((name) => name.endsWith(".sql")).length,
    "repeated setup does not reapply migrations",
  );
  const legacy = join(temp, "legacy");
  assert.equal(
    execute(legacy, "CREATE TABLE users(id TEXT PRIMARY KEY)").status,
    0,
  );
  const refusal = run(["scripts/migrate-local.mjs", "--persist-to", legacy]);
  assert.notEqual(refusal.status, 0);
  assert.match(refusal.stderr, /no migration baseline/);
  const tables = execute(
    legacy,
    "SELECT COUNT(*) AS count FROM sqlite_master WHERE name='agent_conversations'",
  );
  assert.equal(
    JSON.parse(tables.stdout)[0].results[0].count,
    0,
    "legacy data is left untouched pending baseline reconciliation",
  );
  console.log(
    "PASS: versioned local migrations apply once, repeated runs succeed, and raw-SQL legacy databases are rejected before schema changes.",
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
