"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";

function SettingsEntry() {
  const router = useRouter();
  useEffect(() => { router.replace("/chat?settings=open"); }, [router]);
  return <p className="chat-loading" role="status">正在打开设置</p>;
}

export default function SettingsPage() {
  return <WebDashboardGuard><SettingsEntry /></WebDashboardGuard>;
}
