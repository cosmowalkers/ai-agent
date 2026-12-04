import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

test("Hono RPC compatibility entry point remains part of the Web source", () => {
  const file = resolve(import.meta.dirname, "../src/api/client.ts");
  assert.equal(existsSync(file), true);
});
