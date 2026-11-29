"use client";

import { TextStreamChatTransport, type UIMessage } from "ai";
import { useChat } from "@ai-sdk/react";
import { useEffect, useMemo, useState } from "react";
import type { InboxChatRequest } from "@repo/contracts";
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

export function InboxChat({ mail }: { mail: InboxMail }) {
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
        prepareSendMessagesRequest: ({ messages, body }) => ({
          body: { ...body, mail, messages: messages.slice(-19) },
        }),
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

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white [--background:#ffffff] [--foreground:#0f172a]">
      <header className="border-b border-slate-200 px-6 py-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
          AI assistant
        </p>
        <h2 className="mt-1 text-lg font-semibold text-slate-900">
          {mail.subject}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {mail.sender} · {mail.senderEmail}
        </p>
      </header>

      <Conversation className="min-h-0">
        <ConversationContent>
          {messages.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 p-5 text-sm leading-6 text-slate-600">
              我可以根据这封邮件的上下文帮你起草回复、提炼重点或调整语气。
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
              <Message from={message.role} key={message.id}>
                <MessageContent>
                  <MessageResponse>{visibleMessageText}</MessageResponse>
                </MessageContent>
              </Message>
            );
          })}
          {shouldShowTypingBubble ? (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <span>正在回复</span>
              <span className="animate-bounce">·</span>
              <span className="animate-bounce [animation-delay:100ms]">·</span>
              <span className="animate-bounce [animation-delay:200ms]">·</span>
            </div>
          ) : null}
          {error ? (
            <p className="text-sm text-red-600">{error.message}</p>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="border-t border-slate-200 p-4">
        <PromptInput
          onSubmit={async (message) => {
            const text = message.text.trim();
            if (text && !isSending) await sendMessage({ text });
          }}
        >
          <PromptInputTextarea
            disabled={isSending}
            placeholder="输入你的问题..."
            maxLength={16_000}
          />
          <PromptInputSubmit
            status={status}
            onStop={() => {
              void stop();
            }}
          />
        </PromptInput>
      </div>
    </section>
  );
}
