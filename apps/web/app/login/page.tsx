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
    <main className="flex min-h-screen items-center justify-center bg-[#f4f5f7] p-4 text-[#1f2329] sm:p-6">
      <form
        className="flex w-full max-w-[420px] flex-col gap-5 rounded-xl border border-[#e5e6e8] bg-white p-6 shadow-[0_8px_24px_rgba(31,35,41,0.06)] sm:p-8"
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
          <div className="flex size-10 items-center justify-center rounded-lg bg-[#3370b8] text-white">
            <Sparkles className="size-5" />
          </div>
          <div>
            <p className="font-semibold tracking-tight">Orbit</p>
            <p className="text-[10px] font-medium tracking-wide text-[#9aa1ac] uppercase">
              工作台
            </p>
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">欢迎回来</h1>
          <p className="mt-2 text-sm leading-6 text-[#646a73]">
            登录后继续处理邮件任务和工作流。
          </p>
        </div>
        <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73]">
          邮箱
          <input
            className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal outline-none transition focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
        </label>
        <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73]">
          密码
          <input
            className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal outline-none transition focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p
            className="rounded-lg border border-red-100 bg-red-50 px-3 py-2.5 text-sm text-red-600"
            role="alert"
          >
            {error}
          </p>
        )}
        <button
          className="mt-1 flex h-11 items-center justify-center gap-2 rounded-lg bg-[#3370b8] text-sm font-semibold text-white shadow-sm transition hover:bg-[#28609f] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending}
        >
          {pending ? "正在进入..." : "进入工作台"}
          {!pending ? (
            <ArrowRight className="size-4" />
          ) : (
            <KeyRound className="size-4 animate-pulse" />
          )}
        </button>
        <p className="text-center text-[11px] text-[#9aa1ac]">
          通过工作账户安全登录
        </p>
      </form>
    </main>
  );
}
