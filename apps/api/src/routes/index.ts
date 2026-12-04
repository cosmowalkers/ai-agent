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
import chatRoute from "@/routes/chat/chat.route";
import conversationsRoute from "@/routes/chat/conversations.route";
import agentMyRoute from "@/routes/agent/my.route";
import skillSessionsRoute from "@/routes/skill/sessions.route";
import controlledSkillRoute from "@/routes/skill/controlled.route";
import modelTestRoute from "@/routes/chat/model-test.route";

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
  .route("/rpc/chat", conversationsRoute)
  .route("/rpc/chat", chatRoute)
  .route("/rpc/chat/model-test", modelTestRoute)
  .route("/rpc/agent/my", agentMyRoute);

const routedApp = appRoutes
  .route("/rpc/skills/sessions", skillSessionsRoute)
  .route("/rpc/skills", controlledSkillRoute);

export type RoutesType = typeof routedApp;

export default routedApp;
