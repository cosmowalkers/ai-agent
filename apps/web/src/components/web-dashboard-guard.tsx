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
  // A successful password login already established the HttpOnly cookie and
  // stored session metadata in this client runtime. Render the application
  // shell optimistically in that same navigation while profile validation
  // continues in the background; direct visits without metadata still wait
  // for the protected profile check.
  const [ready, setReady] = useState(() => Boolean(readClientSession()));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;

    async function loadProfile() {
      setError("");
      const response = await getUserProfile();
      if (!mounted) return;
      if (!response.ok) {
        if (response.error.code.startsWith("AUTH.")) {
          clearClientSession();
          setReady(false);
          router.replace("/login");
        } else {
          // Keep an optimistically rendered shell usable during a transient
          // profile timeout. Its own authenticated requests can recover or
          // surface a local error without trapping the user on a blank gate.
          if (!readClientSession()) {
            setError("暂时无法连接服务，请检查网络后重试。");
          }
        }
        return;
      }

      if (mounted) setReady(true);
    }

    void loadProfile().catch(() => {
      if (mounted) setError("暂时无法连接服务，请检查网络后重试。");
    });

    return () => {
      mounted = false;
    };
  }, [router, attempt]);

  useEffect(() => {
    return subscribeClientSession(() => {
      if (!readClientSession()) {
        setReady(false);
        router.replace("/login");
      }
    });
  }, [router]);

  if (!ready) return <main id="main-content" className="chat-loading" aria-busy={!error}>
    <h1 className="sr-only">父子模拟器</h1>
    {error
      ? <div className="error-notice" role="alert">
        {error}<button className="text-link" onClick={() => setAttempt((current) => current + 1)}>重试</button>
      </div>
      : <p role="status">正在打开父子模拟器</p>}
  </main>;
  return children;
}
