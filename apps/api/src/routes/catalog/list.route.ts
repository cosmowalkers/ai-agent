import { Hono } from "hono";
import { buildSuccess } from "@repo/contracts";
import { createMeta } from "../../utils";

export default new Hono().get("/", (c) =>
  c.json(
    buildSuccess(
      { items: [{ id: "catalog-1", name: "Demo item", category: "demo" }] },
      createMeta(),
    ),
  ),
);
