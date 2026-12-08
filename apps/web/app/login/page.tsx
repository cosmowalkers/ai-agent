"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
import { loginByPassword } from "@/auth/auth-api";
import { getLoginErrorMessage } from "@/auth/auth-messages";
import { readClientSession } from "@/auth/client-session";
import { CowBrand, CowMark } from "@/src/components/cow-brand";
import { ThemeToggle } from "@/providers/theme-provider";

type LoginPhase = "idle" | "signing-in" | "opening";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<LoginPhase>(() =>
    readClientSession() ? "opening" : "idle",
  );
  // The slot collapses over --motion-slide, so the outgoing message has to stay
  // mounted for that long; otherwise it snaps away and the button jumps.
  const lastError = useRef("");
  useEffect(() => { if (error) lastError.current = error; }, [error]);
  useEffect(() => {
    if (readClientSession()) {
      setPhase("opening");
      router.replace("/chat");
    }
  }, [router]);
  const shownError = error || lastError.current;
  const pending = phase !== "idle";
  // Retyping is the visitor retracting the failed attempt; the notice leaves
  // then rather than surviving until the next failure replaces it.
  const clearErrorOnEdit = () => { if (error) setError(""); };
  return (
    <div className="auth-page">
      <header className="simple-header wrap"><CowBrand /><ThemeToggle /></header>
      <main className="auth-main" id="main-content">
        <div className="auth-card">
          <CowMark className="auth-mark" />
          <h1>回到父子模拟器，继续聊。</h1>
          <p className="muted">登录后，接着和周野聊学校、考试，还有你们之间没说完的话。</p>
          <form className="auth-form" onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            const data = new FormData(event.currentTarget);
            setPhase("signing-in");
            try {
              await loginByPassword(String(data.get("email")), String(data.get("password")));
              // Keep the button busy through the client-side navigation and
              // the first protected-screen bootstrap. The login page unmounts
              // after /chat is ready, so there is no stale pending state to
              // reset on the destination.
              setPhase("opening");
              router.replace("/chat");
            } catch (error) {
              setError(getLoginErrorMessage(error));
              setPhase("idle");
            }
          }}>
            <label className="field">邮箱<input name="email" type="email" autoComplete="username" placeholder="你的登录邮箱" required disabled={pending} onChange={clearErrorOnEdit} /></label>
            <label className="field">密码<input name="password" type="password" autoComplete="current-password" placeholder="输入密码" required disabled={pending} onChange={clearErrorOnEdit} /></label>
            <div className="auth-submit">
              <div className="auth-error" data-open={!!error} aria-hidden={!error} aria-live="polite">
                <div className="auth-error-inner">
                  {shownError && <p className="error-notice" role="alert">{shownError}</p>}
                </div>
              </div>
              <button className="button button-primary" disabled={pending} aria-busy={pending} type="submit">
                {phase === "opening"
                  ? <><LoaderCircle className="spinning" size={18} />正在打开应用</>
                  : phase === "signing-in"
                    ? <><LoaderCircle className="spinning" size={18} />正在登录</>
                    : <>进入父子模拟器 <ArrowRight size={18} /></>}
              </button>
            </div>
          </form>
          <p className="auth-footnote">目前使用已有账号登录，暂未开放注册。</p>
        </div>
        <Link className="text-link auth-back" href="/"><ArrowLeft size={15} />返回首页</Link>
      </main>
    </div>
  );
}
