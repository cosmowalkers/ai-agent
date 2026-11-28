import { Hono } from "hono";
import { buildSuccess } from "@repo/contracts";
import { createMeta } from "../../utils";

export default new Hono().get("/", (c) =>
  c.json(
    buildSuccess(
      { id: "order-1", status: "paid" as const, total: 99 },
      createMeta(),
    ),
  ),
);
