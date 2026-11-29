"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CircleHelp,
  KeyRound,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  X,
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

type DialogNotice = {
  title: string;
  description: string;
};

function SettingsDialog({
  notice,
  onClose,
}: {
  notice: DialogNotice | null;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!notice) return;

    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [notice, onClose]);

  if (!notice) return null;

  return (
    <div
      aria-describedby="settings-dialog-description"
      aria-labelledby="settings-dialog-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1f2329]/35 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
      role="dialog"
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#e5e6e8] bg-white p-6 shadow-[0_18px_48px_rgba(31,35,41,0.18)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex size-10 items-center justify-center rounded-lg bg-[#e8f3ff] text-[#3370b8]">
            <CircleHelp className="size-5" />
          </div>
          <button
            aria-label="关闭弹窗"
            className="flex size-9 items-center justify-center rounded-lg text-[#8a919f] transition hover:bg-[#f2f3f5] hover:text-[#1f2329]"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2
          className="mt-5 text-[18px] font-semibold tracking-tight"
          id="settings-dialog-title"
        >
          {notice.title}
        </h2>
        <p
          className="mt-2 text-sm leading-6 text-[#646a73]"
          id="settings-dialog-description"
        >
          {notice.description}
        </p>
        <div className="mt-6 flex justify-end">
          <button
            className="rounded-lg bg-[#3370b8] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#28609f]"
            onClick={onClose}
            type="button"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [llmConfig, setLlmConfig] = useState<LocalLlmConfig>(defaultLlmConfig);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dialogNotice, setDialogNotice] = useState<DialogNotice | null>(null);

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
      <main className="min-h-[100dvh] bg-[#f4f5f7] px-4 pb-10 text-[#1f2329] sm:px-6 lg:px-8">
        <header className="mx-auto flex h-14 w-full max-w-[1120px] items-center justify-between border-b border-[#e5e6e8]">
          <Link
            className="flex items-center gap-3 rounded-lg outline-none transition hover:opacity-80 focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
            href="/"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#3370b8] text-white">
              <Sparkles className="size-5" />
            </span>
            <span>
              <span className="block text-[15px] font-semibold tracking-tight">
                Orbit
              </span>
              <span className="block text-[10px] font-medium tracking-wide text-[#9aa1ac] uppercase">
                工作台
              </span>
            </span>
          </Link>
          <Link
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#646a73] transition hover:bg-white hover:text-[#1f2329] focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
            href="/"
          >
            <ArrowLeft className="size-4" />
            返回工作台
          </Link>
        </header>

        <div className="mx-auto grid w-full max-w-[1120px] gap-4 pt-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="rounded-xl border border-[#e5e6e8] bg-white p-3">
            <p className="px-3 py-2 text-[11px] font-medium tracking-wide text-[#9aa1ac]">
              设置
            </p>
            <div className="flex items-center gap-3 rounded-lg bg-[#e8f3ff] px-3 py-2.5 text-sm font-medium text-[#28609f]">
              <Settings2 className="size-4" />
              模型与服务
            </div>
            <button
              className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-[#646a73] transition hover:bg-[#f2f3f5]"
              onClick={() =>
                setDialogNotice({
                  title: "账户与安全",
                  description:
                    "账户资料、登录设备和安全审计正在接入中，当前可以先管理本地模型配置。",
                })
              }
              type="button"
            >
              <KeyRound className="size-4" />
              账户与安全
            </button>
            <div className="mt-5 border-t border-[#eef0f2] px-3 pt-4 text-xs leading-5 text-[#8a919f]">
              <p className="font-medium text-[#646a73]">当前浏览器配置</p>
              <p className="mt-1">API Key 只保存在本机，不会同步到账户。</p>
            </div>
          </aside>

          <section className="rounded-xl border border-[#e5e6e8] bg-white p-5 shadow-[0_3px_12px_rgba(31,35,41,0.04)] sm:p-6">
            <div className="flex items-start justify-between gap-5 border-b border-[#eef0f2] pb-5">
              <div>
                <p className="text-xs font-medium tracking-wide text-[#3370b8]">
                  模型与服务
                </p>
                <h1 className="mt-2 text-xl font-semibold tracking-tight">
                  自定义模型
                </h1>
                <p className="mt-2 max-w-lg text-sm leading-6 text-[#646a73]">
                  开启后，新的聊天会优先使用这组配置；关闭时将回退到 Orbit
                  的默认模型。
                </p>
                <button
                  className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-[#dfe1e5] px-3 text-xs font-medium text-[#646a73] transition hover:border-[#9bc5eb] hover:bg-[#f8fbff] hover:text-[#3370b8]"
                  onClick={() =>
                    setDialogNotice({
                      title: "测试连接",
                      description:
                        "连接测试功能正在接入中。保存后，聊天会在请求级别使用这组配置；关闭开关即可回退平台模型。",
                    })
                  }
                  type="button"
                >
                  测试连接
                </button>
              </div>
              <button
                aria-checked={llmConfig.enabled}
                aria-label="启用本地 LLM 配置"
                className={`relative mt-1 flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition focus-visible:ring-2 focus-visible:ring-[#9bc5eb] ${
                  llmConfig.enabled ? "bg-[#3370b8]" : "bg-[#dfe1e5]"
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

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73]">
                Provider 名称
                <input
                  className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal text-[#1f2329] outline-none transition placeholder:text-[#b0b5bd] focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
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
              <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73]">
                Model
                <input
                  className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal text-[#1f2329] outline-none transition placeholder:text-[#b0b5bd] focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLlmConfig((current) => ({ ...current, model: value }));
                    setNotice(null);
                  }}
                  placeholder="gpt-4o-mini"
                  value={llmConfig.model}
                />
              </label>
              <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73] sm:col-span-2">
                Base URL
                <input
                  className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal text-[#1f2329] outline-none transition placeholder:text-[#b0b5bd] focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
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
                <span className="font-normal text-[#8a919f]">
                  填写服务商的 API 根地址，不需要附加 /chat/completions。
                </span>
              </label>
              <label className="flex flex-col gap-2 text-xs font-medium text-[#646a73] sm:col-span-2">
                API Key
                <input
                  className="h-11 rounded-lg border border-[#dfe1e5] bg-white px-3 text-sm font-normal text-[#1f2329] outline-none transition placeholder:text-[#b0b5bd] focus:border-[#75add8] focus:ring-4 focus:ring-[#e8f3ff]"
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
                <span className="font-normal text-[#8a919f]">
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

            <div className="mt-1 flex flex-col-reverse gap-3 border-t border-[#eef0f2] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-[#8a919f] transition hover:bg-red-50 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-red-100"
                onClick={handleClearLlmConfig}
                type="button"
              >
                <Trash2 className="size-4" />
                删除本地 Key
              </button>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#3370b8] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#28609f] focus-visible:ring-2 focus-visible:ring-[#9bc5eb] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={handleSaveLlmConfig}
                type="button"
              >
                <Save className="size-4" />
                保存配置
              </button>
            </div>
          </section>
        </div>
        <SettingsDialog
          notice={dialogNotice}
          onClose={() => setDialogNotice(null)}
        />
      </main>
    </WebDashboardGuard>
  );
}
