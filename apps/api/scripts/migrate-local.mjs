import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const wrangler = resolve(
  dirname(require.resolve("wrangler")),
  "../bin/wrangler.js",
);
const database = "ai-agent-local-auth";
const options = process.argv.slice(2);
if (
  options.length &&
  !(options.length === 2 && options[0] === "--persist-to")
) {
  throw new Error(
    "Usage: node scripts/migrate-local.mjs [--persist-to directory]",
  );
}
const persistence = options.length ? ["--persist-to", resolve(options[1])] : [];
const execute = (command) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        wrangler,
        "d1",
        "execute",
        database,
        "--local",
        ...persistence,
        "--json",
        "--command",
        command,
      ],
      { cwd: resolve(import.meta.dirname, ".."), encoding: "utf8" },
    ),
  )[0].results;

const tables = execute(
  "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','d1_migrations')",
);
const hasUsers = tables.some((row) => row.name === "users");
const hasHistory =
  tables.some((row) => row.name === "d1_migrations") &&
  execute("SELECT name FROM d1_migrations WHERE name='0001_admin_auth.sql'")
    .length > 0;
if (hasUsers && !hasHistory) {
  console.error(
    "This database was initialized with raw SQL and has no migration baseline. Back it up and reconcile its schema/history first; see apps/api/README.md. No migrations were applied.",
  );
  process.exitCode = 1;
} else {
  const result = spawnSync(
    process.execPath,
    [
      wrangler,
      "d1",
      "migrations",
      "apply",
      database,
      "--local",
      ...persistence,
    ],
    { cwd: resolve(import.meta.dirname, ".."), stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
