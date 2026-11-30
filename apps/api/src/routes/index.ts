import { Hono } from "hono";
import healthRoute from "@/routes/system/health.route";
import pingRoute from "@/routes/system/ping.route";
import catalogListRoute from "@/routes/catalog/list.route";
import userProfileRoute from "@/routes/user/profile.route";
import orderDetailRoute from "@/routes/order/detail.route";
import roleManagementRoute from "@/routes/role/management.route";
import adminAuthRoute from "@/routes/auth/admin.route";
import webAuthRoute from "@/routes/auth/web.route";
import avatarRoute from "@/routes/user/avatar.route";
import type { ApiBindings } from "@/types";
import inboxChatRoute from "@/routes/chat/inbox.route";
import inboxHistoryRoute from "@/routes/chat/inbox-history.route";

const routes = new Hono<{ Bindings: ApiBindings }>();

const appRoutes = routes
  .route("/health", healthRoute)
  .route("/rpc/system/ping", pingRoute)
  .route("/rpc/catalog/list", catalogListRoute)
  .route("/rpc/user/profile", userProfileRoute)
  .route("/rpc/order/detail", orderDetailRoute)
  .route("/rpc/role", roleManagementRoute)
  .route("/auth/admin", adminAuthRoute)
  .route("/auth/web", webAuthRoute)
  .route("/rpc/user/profile", avatarRoute)
  .route("/rpc/chat/inbox", inboxHistoryRoute)
  .route("/rpc/chat/inbox", inboxChatRoute);

export type RoutesType = typeof appRoutes;

export default appRoutes;
