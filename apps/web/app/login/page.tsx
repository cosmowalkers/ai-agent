"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Sparkles } from "lucide-react";
import { loginByPassword } from "@/auth/auth-api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <main className="flex min-h-screen items-center justify-center p-6 text-slate-900">
      <div className="pointer-events-none fixed left-[-8rem] top-[-10rem] size-[30rem] rounded-full bg-[#ded8ff]/70 blur-3xl" />
      <div className="pointer-events-none fixed bottom-[-14rem] right-[-8rem] size-[30rem] rounded-full bg-[#dff1ff]/80 blur-3xl" />
      <form
        className="relative flex w-full max-w-[420px] flex-col gap-5 rounded-[2rem] border border-white/90 bg-white/80 p-7 shadow-[0_24px_80px_rgba(73,63,126,0.13)] backdrop-blur-xl sm:p-9"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending) return;
          const data = new FormData(event.currentTarget);
          setPending(true);
          setError("");
          try {
            await loginByPassword(
              String(data.get("email")),
              String(data.get("password")),
            );
            router.replace("/");
          } catch (error) {
            setError(
              error instanceof Error ? error.message : "登录失败，请重试",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        <div className="mb-2 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#6556e8,#927cf5)] text-white shadow-[0_10px_22px_rgba(101,86,232,0.25)]">
            <Sparkles className="size-5" />
          </div>
          <div>
            <p className="font-semibold tracking-tight">Orbit</p>
            <p className="text-[11px] font-medium tracking-[0.14em] text-slate-400 uppercase">
              AI workspace
            </p>
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            欢迎回来
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            登录后继续处理你的邮件，让每个工作日都更从容。
          </p>
        </div>
        <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600">
          邮箱
          <input
            className="h-11 rounded-xl border border-slate-200 bg-white/70 px-3 text-sm font-normal outline-none transition focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
        </label>
        <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600">
          密码
          <input
            className="h-11 rounded-xl border border-slate-200 bg-white/70 px-3 text-sm font-normal outline-none transition focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <button
          className="mt-1 flex h-11 items-center justify-center gap-2 rounded-xl bg-[#6556e8] text-sm font-semibold text-white shadow-[0_10px_20px_rgba(101,86,232,0.22)] transition hover:bg-[#5748d5] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending}
        >
          {pending ? "正在进入..." : "进入工作台"}
          {!pending ? <ArrowRight className="size-4" /> : <KeyRound className="size-4 animate-pulse" />}
        </button>
        <p className="text-center text-[11px] text-slate-400">
          本地测试账号：staff@example.com
        </p>
      </form>
    </main>
  );
}
