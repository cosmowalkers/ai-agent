"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { loginByPassword } from "@/auth/auth-api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
      <form
        className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"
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
        <h1 className="text-xl font-semibold">登录 AI 工作台</h1>
        <label className="flex flex-col gap-2 text-sm">
          邮箱
          <input
            className="rounded-lg border border-slate-300 p-3"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
        </label>
        <label className="flex flex-col gap-2 text-sm">
          密码
          <input
            className="rounded-lg border border-slate-300 p-3"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <button
          className="rounded-lg bg-slate-900 p-3 text-white disabled:opacity-50"
          disabled={pending}
        >
          {pending ? "正在登录..." : "登录"}
        </button>
      </form>
    </main>
  );
}
