"use client";

import { TextStreamChatTransport, type UIMessage } from "ai";
import { useChat } from "@ai-sdk/react";
import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  ArrowLeft,
  ChevronDown,
  Copy,
  Mail,
  MoreHorizontal,
  Paperclip,
  PanelRight,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import type { InboxChatRequest } from "@repo/contracts";
import { readClientSession } from "@/auth/client-session";
import { readEnabledLocalLlmConfig } from "@/auth/local-llm-config";
import { getWebClientEnv } from "@/env.client";
import { authFetch } from "@/lib/http-client";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/src/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/src/components/ai-elements/message";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputSubmit,
} from "@/src/components/ai-elements/prompt-input";

export type InboxMail = InboxChatRequest["mail"];

const TYPEWRITER_INTERVAL_MS = 18;
const TYPEWRITER_CHARS_PER_STEP = 1;

function getTextLength(text: string) {
  return Array.from(text).length;
}

function sliceText(text: string, length: number) {
  return Array.from(text).slice(0, length).join("");
}

function getMessageText(message: UIMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => ("text" in part ? part.text : ""))
    .join("");
}

export function InboxChat({
  mail,
  onBack,
  onUnsupported,
}: {
  mail: InboxMail;
  onBack?: () => void;
  onUnsupported?: (title: string) => void;
}) {
  const [visibleAssistantTextById, setVisibleAssistantTextById] = useState<
    Record<string, string>
  >({});
  const transport = useMemo(
    () =>
      new TextStreamChatTransport({
        api: new URL(
          "/rpc/chat/inbox",
          getWebClientEnv().NEXT_PUBLIC_API_BASE_URL,
        ).toString(),
        body: { mail },
        fetch: async (input, init) => {
          const response = await authFetch(input, init);
          if (
            !response.ok &&
            response.headers.get("content-type")?.includes("application/json")
          ) {
            const payload = await response.clone().json();
            throw new Error(payload.error?.message ?? "聊天请求失败");
          }
          return response;
        },
        prepareSendMessagesRequest: ({ messages, body }) => {
          const storedSession = readClientSession();
          const localLlmConfig = readEnabledLocalLlmConfig();

          return {
            body: {
              ...body,
              mail,
              messages: messages.slice(-19),
              ...(localLlmConfig ? { llmConfig: localLlmConfig } : {}),
            },
            headers: storedSession
              ? { authorization: `Bearer ${storedSession.accessToken}` }
              : undefined,
          };
        },
      }),
    [mail],
  );
  const { messages, sendMessage, status, error, stop } = useChat({ transport });
  const isSending = status === "submitted" || status === "streaming";
  const assistantFullTextById = useMemo(() => {
    const textById: Record<string, string> = {};

    for (const message of messages) {
      if (message.role !== "assistant") continue;
      const text = getMessageText(message);
      if (text) textById[message.id] = text;
    }

    return textById;
  }, [messages]);
  const latestMessage = messages.at(-1);
  const latestAssistantText =
    latestMessage?.role === "assistant" ? getMessageText(latestMessage) : "";
  const hasTypewriterWork = Object.entries(assistantFullTextById).some(
    ([id, fullText]) =>
      getTextLength(visibleAssistantTextById[id] ?? "") <
      getTextLength(fullText),
  );
  const shouldShowTypingBubble =
    status === "submitted" ||
    (status === "streaming" && latestMessage?.role !== "assistant") ||
    (status === "streaming" &&
      latestMessage?.role === "assistant" &&
      !latestAssistantText);

  useEffect(() => {
    setVisibleAssistantTextById((current) => {
      const next: Record<string, string> = {};
      let changed = false;

      for (const [id, fullText] of Object.entries(assistantFullTextById)) {
        const visibleText = current[id];
        if (visibleText === undefined || !fullText.startsWith(visibleText)) {
          next[id] = sliceText(fullText, TYPEWRITER_CHARS_PER_STEP);
          changed = true;
        } else {
          next[id] = visibleText;
        }
      }

      if (Object.keys(current).length !== Object.keys(next).length) {
        changed = true;
      }
      return changed ? next : current;
    });
  }, [assistantFullTextById]);

  useEffect(() => {
    if (!hasTypewriterWork) return;

    const timer = window.setTimeout(() => {
      setVisibleAssistantTextById((current) => {
        const next = { ...current };
        let changed = false;

        for (const [id, fullText] of Object.entries(assistantFullTextById)) {
          const visibleText = current[id] ?? "";
          const visibleLength = getTextLength(visibleText);
          if (visibleLength >= getTextLength(fullText)) continue;

          next[id] = sliceText(
            fullText,
            visibleLength + TYPEWRITER_CHARS_PER_STEP,
          );
          changed = true;
        }

        return changed ? next : current;
      });
    }, TYPEWRITER_INTERVAL_MS);

    return () => window.clearTimeout(timer);
  }, [assistantFullTextById, hasTypewriterWork, visibleAssistantTextById]);

  useEffect(
    () => () => {
      void stop();
    },
    [stop],
  );

  const sendPrompt = async (text: string) => {
    if (!text.trim() || isSending) return;
    try {
      await sendMessage({ text });
    } catch {
      // The transport exposes the failure through `error`; keep the composer usable.
    }
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white [--background:#ffffff] [--foreground:#1f2329]">
      <header className="flex items-center justify-between gap-3 border-b border-[#e5e6e8] bg-white px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            aria-label="返回收件箱"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[#646a73] transition hover:bg-[#f2f3f5] hover:text-[#1f2329] lg:hidden"
            onClick={onBack}
            title="返回收件箱"
            type="button"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#e8f3ff] text-[#3370b8]">
            <Mail className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-[#1f2329] md:text-[15px]">
                {mail.subject}
              </h2>
              <span className="hidden rounded-md bg-[#edf8f2] px-2 py-0.5 text-[10px] font-medium text-[#2d8a5b] sm:inline-flex">
                待处理
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[#8a919f]">
              {mail.sender} <span className="mx-1 text-[#c8ccd2]">·</span>
              {mail.senderEmail}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            aria-label="查看邮件"
            className="hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#646a73] transition hover:bg-[#f2f3f5] hover:text-[#1f2329] sm:flex"
            onClick={() => onUnsupported?.("查看原邮件")}
            type="button"
          >
            查看原邮件
            <ChevronDown className="size-3.5" />
          </button>
          <button
            aria-label="打开详情面板"
            className="flex size-9 items-center justify-center rounded-lg text-[#8a919f] transition hover:bg-[#f2f3f5] hover:text-[#1f2329]"
            onClick={() => onUnsupported?.("邮件详情")}
            title="邮件详情"
            type="button"
          >
            <PanelRight className="size-4" />
          </button>
          <button
            aria-label="更多操作"
            className="flex size-9 items-center justify-center rounded-lg text-[#8a919f] transition hover:bg-[#f2f3f5] hover:text-[#1f2329]"
            onClick={() => onUnsupported?.("更多操作")}
            title="更多操作"
            type="button"
          >
            <MoreHorizontal className="size-4" />
          </button>
        </div>
      </header>

      <Conversation className="min-h-0">
        <ConversationContent className="mx-auto w-full max-w-3xl gap-7 px-4 py-6 sm:px-6 md:py-8">
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center py-12 text-center sm:py-20">
              <div className="relative mb-5">
                <div className="relative flex size-12 items-center justify-center rounded-xl bg-[#e8f3ff] text-[#3370b8]">
                  <WandSparkles className="size-7" />
                </div>
              </div>
              <p className="text-xs font-medium tracking-wide text-[#3370b8]">
                当前任务
              </p>
              <h3 className="mt-2 text-2xl font-semibold tracking-tight text-[#1f2329] md:text-[26px]">
                这封邮件，想怎么处理？
              </h3>
              <p className="mt-3 max-w-md text-sm leading-6 text-[#646a73]">
                我已经读过邮件上下文，可以帮你快速提炼重点、起草回复，或者调整表达语气。
              </p>
              <div className="mt-7 grid w-full max-w-lg gap-2 sm:grid-cols-3">
                {[
                  {
                    icon: WandSparkles,
                    label: "起草回复",
                    prompt: "请帮我起草一封简洁、专业的回复。",
                  },
                  {
                    icon: Sparkles,
                    label: "提炼重点",
                    prompt: "请帮我提炼这封邮件的三个重点。",
                  },
                  {
                    icon: Mail,
                    label: "调整语气",
                    prompt: "请把回复调整得更友好、更自然。",
                  },
                ].map(({ icon: Icon, label, prompt }) => (
                  <button
                    className="group rounded-xl border border-[#e5e6e8] bg-white px-3 py-3 text-left transition hover:-translate-y-0.5 hover:border-[#9bc5eb] hover:bg-[#f8fbff]"
                    key={label}
                    onClick={() => void sendPrompt(prompt)}
                    type="button"
                  >
                    <Icon className="size-4 text-[#3370b8] transition group-hover:scale-110" />
                    <span className="mt-2 block text-xs font-medium text-[#3d434c]">
                      {label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-7 flex items-center gap-2 rounded-md bg-[#f2f3f5] px-3 py-1.5 text-[11px] text-[#646a73]">
                <Bot className="size-3.5" />
                当前上下文：{mail.sender}
              </div>
            </div>
          ) : null}
          {messages.map((message) => {
            const text = getMessageText(message);
            if (message.role === "assistant" && !text.trim()) return null;
            const visibleMessageText =
              message.role === "assistant"
                ? (visibleAssistantTextById[message.id] ??
                  sliceText(text, TYPEWRITER_CHARS_PER_STEP))
                : text;

            return (
              <Message
                className="max-w-[min(48rem,92%)]"
                from={message.role}
                key={message.id}
              >
                <div className="group flex items-end gap-2">
                  {message.role === "assistant" ? (
                    <div className="mb-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#e8f3ff] text-[#3370b8]">
                      <Sparkles className="size-3.5" />
                    </div>
                  ) : null}
                  <MessageContent
                    className={
                      message.role === "user"
                        ? "rounded-xl rounded-br-md bg-[#3370b8] px-4 py-3 text-white shadow-sm group-[.is-user]:text-white"
                        : "rounded-xl rounded-bl-md border border-[#e5e6e8] bg-white px-4 py-3 text-[#3d434c]"
                    }
                  >
                    <MessageResponse>{visibleMessageText}</MessageResponse>
                  </MessageContent>
                </div>
                {message.role === "assistant" && visibleMessageText ? (
                  <div className="ml-9 flex items-center gap-1 text-[11px] text-slate-400 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                    <button
                      aria-label="复制回复"
                      className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-white hover:text-slate-600"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(text)
                          .catch(() => onUnsupported?.("复制回复"));
                      }}
                      type="button"
                    >
                      <Copy className="size-3" />
                      复制
                    </button>
                    <span className="text-slate-300">·</span>
                    <span>AI 生成</span>
                  </div>
                ) : null}
              </Message>
            );
          })}
          {shouldShowTypingBubble ? (
            <div className="flex items-end gap-2">
              <div className="flex size-7 items-center justify-center rounded-lg bg-[#e8f3ff] text-[#3370b8]">
                <Sparkles className="size-3.5" />
              </div>
              <div className="flex items-center gap-2 rounded-xl rounded-bl-md border border-[#e5e6e8] bg-white px-4 py-3 text-sm text-[#8a919f]">
                <span>正在思考</span>
                <span className="flex gap-1">
                  <i className="size-1.5 animate-bounce rounded-full bg-[#8ab6db]" />
                  <i className="size-1.5 animate-bounce rounded-full bg-[#8ab6db] [animation-delay:120ms]" />
                  <i className="size-1.5 animate-bounce rounded-full bg-[#8ab6db] [animation-delay:240ms]" />
                </span>
              </div>
            </div>
          ) : null}
          {error ? (
            <p className="rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
              {error.message}
            </p>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="border-t border-[#e5e6e8] bg-[#fafbfc] px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 md:py-5">
        <div className="mx-auto w-full max-w-3xl">
          {messages.length > 0 ? (
            <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
              {["继续完善这封回复", "换一种更简短的说法"].map((prompt) => (
                <button
                  className="shrink-0 rounded-md border border-[#dfe1e5] bg-white px-3 py-1.5 text-xs text-[#646a73] transition hover:border-[#9bc5eb] hover:text-[#3370b8]"
                  key={prompt}
                  onClick={() => void sendPrompt(prompt)}
                  type="button"
                >
                  {prompt}
                </button>
              ))}
            </div>
          ) : null}
          <PromptInput
            className="rounded-xl border-[#dfe1e5] bg-white shadow-[0_3px_12px_rgba(31,35,41,0.06)] focus-within:border-[#75add8] focus-within:ring-4 focus-within:ring-[#e8f3ff]"
            onSubmit={async (message) => {
              await sendPrompt(message.text);
            }}
          >
            <div className="flex items-center gap-1 px-2 pt-2">
              <button
                aria-label="添加附件"
                className="flex size-8 items-center justify-center rounded-lg text-[#8a919f] transition hover:bg-[#e8f3ff] hover:text-[#3370b8]"
                onClick={() => onUnsupported?.("附件")}
                title="添加附件"
                type="button"
              >
                <Paperclip className="size-4" />
              </button>
              <span className="text-[11px] text-[#8a919f]">
                Shift + Enter 换行
              </span>
            </div>
            <PromptInputTextarea
              className="min-h-14 px-3 py-2 text-sm leading-6 placeholder:text-[#9aa1ac]"
              disabled={isSending}
              placeholder="输入下一步任务，或询问邮件处理建议..."
              maxLength={16_000}
            />
            <div className="flex items-center justify-between px-3 pb-2">
              <span className="flex items-center gap-1.5 text-[11px] text-[#8a919f]">
                <span className="size-1.5 rounded-full bg-[#35a66f]" />
                AI 将基于当前邮件回答
              </span>
              <PromptInputSubmit
                className="size-8 rounded-lg bg-[#3370b8] text-white shadow-sm hover:bg-[#28609f]"
                status={status}
                onStop={() => {
                  void stop();
                }}
              />
            </div>
          </PromptInput>
          <p className="mt-2 text-center text-[10px] text-[#9aa1ac]">
            AI 可能会犯错，请在发送前检查重要信息
          </p>
        </div>
      </div>
    </section>
  );
}
