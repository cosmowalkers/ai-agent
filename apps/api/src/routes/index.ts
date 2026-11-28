import { Hono } from "hono";
import healthRoute from "./system/health.route";
import pingRoute from "./system/ping.route";
import catalogListRoute from "./catalog/list.route";
import userProfileRoute from "./user/profile.route";
import orderDetailRoute from "./order/detail.route";

type Bindings = {
  APP_ENV: "development" | "test" | "production";
};

const routes = new Hono<{ Bindings: Bindings }>();

const appRoutes = routes
  .route("/health", healthRoute)
  .route("/rpc/system/ping", pingRoute)
  .route("/rpc/catalog/list", catalogListRoute)
  .route("/rpc/user/profile", userProfileRoute)
  .route("/rpc/order/detail", orderDetailRoute);

export type RoutesType = typeof appRoutes;

export default appRoutes;
