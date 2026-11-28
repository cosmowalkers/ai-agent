import { Hono } from "hono";
import { buildSuccess } from "@repo/contracts";
import { createMeta } from "../../utils";

export default new Hono().get("/", (c) =>
  c.json(
    buildSuccess(
      { id: "user-1", name: "Demo user", email: "demo@example.com" },
      createMeta(),
    ),
  ),
);
