"use client";

import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import { ChatWorkspace } from "./workspace";

export default function ChatPage() {
  return <WebDashboardGuard><ChatWorkspace /></WebDashboardGuard>;
}
