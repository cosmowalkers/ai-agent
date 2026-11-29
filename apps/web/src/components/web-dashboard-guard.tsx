"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getUserProfile } from "@/api/user/profile.api";
import {
  clearClientSession,
  readClientSession,
  subscribeClientSession,
} from "@/auth/client-session";

export function WebDashboardGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function loadProfile() {
      if (!readClientSession()) {
        router.replace("/login");
        return;
      }

      const response = await getUserProfile();
      if (!response.ok) {
        clearClientSession();
        router.replace("/login");
        return;
      }

      if (mounted) setReady(true);
    }

    void loadProfile().catch(() => {
      clearClientSession();
      router.replace("/login");
    });

    return () => {
      mounted = false;
    };
  }, [router]);

  useEffect(() => {
    return subscribeClientSession(() => {
      if (!readClientSession()) router.replace("/login");
    });
  }, [router]);

  if (!ready) return null;
  return children;
}
