"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  KeyRound,
  Save,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import {
  clearLocalLlmConfig,
  readLocalLlmConfig,
  saveLocalLlmConfig,
  type LocalLlmConfig,
} from "@/auth/local-llm-config";

const defaultLlmConfig: LocalLlmConfig = {
  enabled: false,
  providerName: "OpenAI Compatible",
  baseURL: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  apiKey: "",
};

type Notice = {
  tone: "success" | "error";
  message: string;
};

export default function SettingsPage() {
  const [llmConfig, setLlmConfig] = useState<LocalLlmConfig>(defaultLlmConfig);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const savedConfig = readLocalLlmConfig();

    if (savedConfig) {
      setLlmConfig({
        ...savedConfig,
        providerName: savedConfig.providerName ?? defaultLlmConfig.providerName,
      });
    }
  }, []);

  function handleSaveLlmConfig() {
    const nextConfig: LocalLlmConfig = {
      ...llmConfig,
      providerName:
        llmConfig.providerName?.trim() || defaultLlmConfig.providerName,
      baseURL: llmConfig.baseURL.trim(),
      model: llmConfig.model.trim(),
      apiKey: llmConfig.apiKey.trim(),
    };

    if (!nextConfig.baseURL || !nextConfig.model || !nextConfig.apiKey) {
      setNotice({
        tone: "error",
        message: "请完整填写 Base URL、Model 和 API Key。",
      });
      return;
    }

    try {
      new URL(nextConfig.baseURL);
    } catch {
      setNotice({
        tone: "error",
        message: "Base URL 需要是有效的服务地址。",
      });
      return;
    }

    saveLocalLlmConfig(nextConfig);
    setLlmConfig(nextConfig);
    setNotice({
      tone: "success",
      message: nextConfig.enabled
        ? "已保存到当前浏览器，聊天时会优先使用。"
        : "已保存到当前浏览器，开启后聊天才会使用。",
    });
  }

  function handleClearLlmConfig() {
    clearLocalLlmConfig();
    setLlmConfig(defaultLlmConfig);
    setNotice({
      tone: "success",
      message: "本地 API Key 已删除。",
    });
  }

  return (
    <WebDashboardGuard>
      <main className="min-h-[100dvh] px-4 pb-10 text-slate-900 sm:px-6 lg:px-8">
        <header className="mx-auto flex h-[5.25rem] w-full max-w-[1120px] items-center justify-between">
          <Link
            className="flex items-center gap-3 rounded-xl outline-none transition hover:opacity-80 focus-visible:ring-4 focus-visible:ring-[#eeeaff]"
            href="/"
          >
            <span className="flex size-10 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#6556e8,#927cf5)] text-white shadow-[0_10px_24px_rgba(101,86,232,0.28)]">
              <Sparkles className="size-5" />
            </span>
            <span>
              <span className="block font-semibold tracking-tight">Orbit</span>
              <span className="block text-[11px] font-medium tracking-[0.14em] text-slate-400 uppercase">
                AI workspace
              </span>
            </span>
          </Link>
          <Link
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-500 transition hover:bg-white/80 hover:text-slate-800 focus-visible:ring-4 focus-visible:ring-[#eeeaff]"
            href="/"
          >
            <ArrowLeft className="size-4" />
            返回工作台
          </Link>
        </header>

        <div className="mx-auto grid w-full max-w-[1120px] gap-5 lg:grid-cols-[0.72fr_1.28fr]">
          <section className="relative overflow-hidden rounded-[1.75rem] border border-white/85 bg-[linear-gradient(145deg,rgba(101,86,232,0.96),rgba(119,102,224,0.88))] p-7 text-white shadow-[0_20px_70px_rgba(73,63,126,0.16)] sm:p-9">
            <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full border border-white/15" />
            <div className="pointer-events-none absolute -bottom-28 -left-24 size-72 rounded-full border border-white/10" />
            <div className="relative">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <Settings2 className="size-5" />
              </div>
              <p className="mt-10 text-xs font-semibold tracking-[0.16em] text-violet-100 uppercase">
                Personal workspace
              </p>
              <h1 className="mt-3 max-w-[14ch] text-3xl font-semibold leading-tight tracking-[-0.04em] sm:text-4xl">
                让你熟悉的模型，进入 Orbit。
              </h1>
              <p className="mt-5 max-w-sm text-sm leading-6 text-violet-100">
                接入任意兼容 OpenAI Chat Completions
                协议的服务。配置只保存在当前浏览器，聊天时才会临时发送。
              </p>
              <div className="mt-10 flex items-center gap-3 border-t border-white/15 pt-5 text-xs text-violet-100">
                <KeyRound className="size-4 shrink-0" />
                <span>你的 API Key 不会写入 Orbit 账户或数据库。</span>
              </div>
            </div>
          </section>

          <section className="rounded-[1.75rem] border border-white/85 bg-white/75 p-6 shadow-[0_20px_70px_rgba(73,63,126,0.1)] backdrop-blur-xl sm:p-9">
            <div className="flex items-start justify-between gap-5 border-b border-slate-200/70 pb-6">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-[#6556e8] uppercase">
                  LLM connection
                </p>
                <h2 className="mt-2 text-xl font-semibold tracking-tight">
                  自定义模型
                </h2>
                <p className="mt-2 max-w-lg text-sm leading-6 text-slate-500">
                  开启后，新的聊天会优先使用这组配置；关闭时将回退到 Orbit
                  的默认模型。
                </p>
              </div>
              <button
                aria-checked={llmConfig.enabled}
                aria-label="启用本地 LLM 配置"
                className={`relative mt-1 flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition focus-visible:ring-4 focus-visible:ring-[#eeeaff] ${
                  llmConfig.enabled ? "bg-[#6556e8]" : "bg-slate-200"
                }`}
                onClick={() => {
                  setLlmConfig((current) => ({
                    ...current,
                    enabled: !current.enabled,
                  }));
                  setNotice(null);
                }}
                role="switch"
                type="button"
              >
                <span
                  className={`size-5 rounded-full bg-white shadow-sm transition ${
                    llmConfig.enabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="mt-7 grid gap-5 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600">
                Provider 名称
                <input
                  className="h-11 rounded-xl border border-slate-200 bg-white/80 px-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLlmConfig((current) => ({
                      ...current,
                      providerName: value,
                    }));
                    setNotice(null);
                  }}
                  placeholder="OpenAI Compatible"
                  value={llmConfig.providerName ?? ""}
                />
              </label>
              <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600">
                Model
                <input
                  className="h-11 rounded-xl border border-slate-200 bg-white/80 px-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLlmConfig((current) => ({ ...current, model: value }));
                    setNotice(null);
                  }}
                  placeholder="gpt-4o-mini"
                  value={llmConfig.model}
                />
              </label>
              <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600 sm:col-span-2">
                Base URL
                <input
                  className="h-11 rounded-xl border border-slate-200 bg-white/80 px-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLlmConfig((current) => ({ ...current, baseURL: value }));
                    setNotice(null);
                  }}
                  placeholder="https://api.openai.com/v1"
                  spellCheck={false}
                  type="url"
                  value={llmConfig.baseURL}
                />
                <span className="font-normal text-slate-400">
                  填写服务商的 API 根地址，不需要附加 /chat/completions。
                </span>
              </label>
              <label className="flex flex-col gap-2 text-xs font-semibold text-slate-600 sm:col-span-2">
                API Key
                <input
                  className="h-11 rounded-xl border border-slate-200 bg-white/80 px-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-[#afa3f1] focus:ring-4 focus:ring-[#eeeaff]"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLlmConfig((current) => ({ ...current, apiKey: value }));
                    setNotice(null);
                  }}
                  placeholder="sk-..."
                  autoComplete="off"
                  type="password"
                  value={llmConfig.apiKey}
                />
                <span className="font-normal text-slate-400">
                  只保存在当前浏览器。清除后，Orbit 将不再使用这把 Key。
                </span>
              </label>
            </div>

            <div aria-live="polite" className="mt-6 min-h-6">
              {notice ? (
                <p
                  className={`flex items-center gap-2 text-sm ${
                    notice.tone === "error"
                      ? "text-red-600"
                      : "text-emerald-600"
                  }`}
                  role={notice.tone === "error" ? "alert" : "status"}
                >
                  {notice.tone === "success" ? (
                    <Check className="size-4 shrink-0" />
                  ) : null}
                  {notice.message}
                </p>
              ) : null}
            </div>

            <div className="mt-1 flex flex-col-reverse gap-3 border-t border-slate-200/70 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-400 transition hover:bg-red-50 hover:text-red-600 focus-visible:ring-4 focus-visible:ring-red-100"
                onClick={handleClearLlmConfig}
                type="button"
              >
                <Trash2 className="size-4" />
                删除本地 Key
              </button>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#6556e8] px-5 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(101,86,232,0.2)] transition hover:bg-[#5748d5] focus-visible:ring-4 focus-visible:ring-[#dcd6ff] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={handleSaveLlmConfig}
                type="button"
              >
                <Save className="size-4" />
                保存配置
              </button>
            </div>
          </section>
        </div>
      </main>
    </WebDashboardGuard>
  );
}
