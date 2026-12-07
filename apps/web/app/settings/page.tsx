"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";

function SettingsEntry() {
  const router = useRouter();
  useEffect(() => { router.replace("/chat?settings=open"); }, [router]);
  return <main id="main-content" className="chat-loading" aria-busy="true">
    <h1 className="sr-only">家庭设置</h1>
    <p role="status">正在打开设置</p>
  </main>;
}

export default function SettingsPage() {
  return <WebDashboardGuard><SettingsEntry /></WebDashboardGuard>;
}
