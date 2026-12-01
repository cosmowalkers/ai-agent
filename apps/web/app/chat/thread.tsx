"use client";

import { useChat } from "@ai-sdk/react";
import { TextStreamChatTransport, type UIMessage } from "ai";
import type { AgentMessageFeedback, ConversationHistory } from "@repo/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, ChevronUp, Copy, Leaf, LoaderCircle, MessageCircle, RotateCcw, Square, Sunrise, ThumbsDown, ThumbsUp } from "lucide-react";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";
import { readEnabledLocalLlmConfig } from "@/auth/local-llm-config";
import { getConversation, submitMessageFeedback } from "@/api/chat/chat.api";
import { CowMark } from "@/src/components/cow-brand";
import { MessageResponse } from "@/src/components/ai-elements/message";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/src/components/ai-elements/conversation";
import { useReducedMotion } from "@/src/hooks/use-reduced-motion";

const replyAnimation = { animation: "fadeIn", duration: 160, sep: "word", stagger: 0, easing: "ease-out" } as const;

function textOf(message: UIMessage) {
  return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
}
function uiMessages(messages: ConversationHistory["messages"]): UIMessage[] {
  return messages.map((message) => ({ id: message.role === "user" ? message.clientMessageId ?? message.id : message.id, role: message.role, parts: [{ type: "text", text: message.content }] }));
}

export function ChatThread({ history, ensureConversation, onBusyChange, onUpdated }: {
  history: ConversationHistory | null;
  ensureConversation: () => Promise<string>;
  onBusyChange: (busy: boolean) => void;
  onUpdated: () => void;
}) {
  const conversationId = useRef(history?.conversation.id ?? null);
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState("");
  const [nextCursor, setNextCursor] = useState(history?.nextCursor ?? null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackPendingId, setFeedbackPendingId] = useState<string | null>(null);
  const [feedbackByMessageId, setFeedbackByMessageId] = useState<
    Record<string, AgentMessageFeedback>
  >(() =>
    Object.fromEntries(
      (history?.messages ?? [])
        .filter((message) => message.role === "assistant" && message.feedback)
        .map((message) => [message.id, message.feedback!]),
    ),
  );
  const [interrupted, setInterrupted] = useState(() => {
    const last = history?.messages.at(-1);
    return last?.status === "failed" || last?.role === "user";
  });
  const composing = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const initialMessageIds = useRef(new Set(history?.messages.map((message) => message.id)));
  const persistedAssistantMessageIds = useRef(
    new Set(
      (history?.messages ?? [])
        .filter((message) => message.role === "assistant")
        .map((message) => message.id),
    ),
  );
  const reducedMotion = useReducedMotion();
  const transport = useMemo(() => new TextStreamChatTransport({
    api: webApiUrl("/rpc/chat").toString(),
    fetch: async (input, init) => {
      const response = await authFetch(input, init);
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? "回复失败，请稍后重试");
      }
      return response;
    },
    prepareSendMessagesRequest: ({ messages }) => {
      const config = readEnabledLocalLlmConfig();
      return { body: {
        conversationId: conversationId.current, messages: messages.slice(-19),
        ...(config ? { llmConfig: config } : {}),
      } };
    },
  }), []);
  const { messages, sendMessage, setMessages, status, error, stop, regenerate, clearError } = useChat({
    transport, messages: uiMessages(history?.messages ?? []), throttle: 40,
    onFinish: ({ isAbort, isError }) => { setInterrupted(isAbort || isError); onUpdated(); },
    onError: () => { setInterrupted(true); onUpdated(); },
  });
  const streaming = status === "submitted" || status === "streaming";
  const busy = streaming || creating;
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false; void stop();
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, [stop]);
  useEffect(() => {
    if (!textarea.current) return;
    textarea.current.style.height = "auto";
    textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 200)}px`;
  }, [draft]);
  useEffect(() => {
    for (const message of history?.messages ?? []) {
      if (message.role !== "assistant") continue;
      persistedAssistantMessageIds.current.add(message.id);
    }
    setFeedbackByMessageId((current) => {
      const next = { ...current };
      for (const message of history?.messages ?? []) {
        if (message.role !== "assistant") continue;
        if (message.feedback) next[message.id] = message.feedback;
        else delete next[message.id];
      }
      return next;
    });
  }, [history]);

  async function submitFeedback(
    messageId: string,
    rating: "positive" | "negative",
  ) {
    const agentId = history?.conversation.agentId;
    if (
      !agentId ||
      !persistedAssistantMessageIds.current.has(messageId) ||
      feedbackPendingId
    ) {
      return;
    }
    setFeedbackPendingId(messageId);
    setFeedbackError("");
    try {
      const result = await submitMessageFeedback(agentId, messageId, { rating });
      if (!mounted.current) return;
      setFeedbackByMessageId((current) => ({
        ...current,
        [messageId]: result.feedback,
      }));
    } catch (error) {
      if (mounted.current) {
        setFeedbackError(
          error instanceof Error ? error.message : "反馈提交失败，请重试",
        );
      }
    } finally {
      if (mounted.current) setFeedbackPendingId(null);
    }
  }

  async function submit(text = draft) {
    const content = text.trim();
    if (!content || busy) return;
    setCreationError(""); setInterrupted(false); clearError();
    try {
      if (!conversationId.current) {
        setCreating(true);
        conversationId.current = await ensureConversation();
        if (!mounted.current) return;
      }
      setDraft("");
      await sendMessage({ text: content });
    } catch (error) {
      if (mounted.current) { setCreationError(error instanceof Error ? error.message : "发送失败，请重试"); setDraft(text); }
    } finally { if (mounted.current) { setCreating(false); textarea.current?.focus(); } }
  }
  const empty = messages.length === 0;
  const prompts = [
    { icon: Sunrise, title: "分享今天的小事", text: "今天有件小事，我想和你分享。" },
    { icon: Leaf, title: "理一理最近的想法", text: "最近脑子里有些乱，陪我一起理一理好吗？" },
    { icon: MessageCircle, title: "随便聊点什么", text: "我们随便聊聊吧，你先开个话题。" },
  ];
  const composer = <div className={`composer-area ${empty ? "composer-empty" : ""}`}>
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label className="sr-only" htmlFor="chat-input">给 Cow 的消息</label>
      <textarea ref={textarea} id="chat-input" value={draft} placeholder="慢慢说，我在听。" maxLength={16_000} rows={2}
        onChange={(event) => setDraft(event.target.value)} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229) {
            event.preventDefault(); if (!busy) void submit();
          }
        }} />
      <div className="composer-toolbar"><span>Cow <span className="toolbar-divider">/</span> 陪你聊聊</span><div><span className="enter-hint">Shift + Enter 换行</span>
        {streaming ? <button type="button" className="send-button stop-button" onClick={() => void stop()} aria-label="停止回复"><Square size={16} fill="currentColor" /></button> :
          <button type="submit" className="send-button" aria-label="发送消息" disabled={!draft.trim() || busy}>{creating ? <LoaderCircle className="spinning" size={19} /> : <ArrowUp size={21} />}</button>}
      </div></div>
    </form>
    {(creationError || error || (interrupted && !busy)) && <div className="chat-error error-notice" role="alert"><span>{creationError || error?.message || "上次回复未完成，可以重新回复。"}</span>{(error || interrupted) && <button className="text-link" type="button" disabled={busy} onClick={() => { clearError(); setInterrupted(false); void regenerate().catch(() => {}); }}><RotateCcw size={14} />重新回复</button>}</div>}
    <p className="composer-footnote">Cow 是 AI，重要信息请再确认。<span>按你的节奏聊。</span></p>
  </div>;

  if (empty) return <div className="empty-thread"><div className="empty-thread-inner">
    <div className="empty-greeting"><CowMark /><span>很高兴，今天也能和你聊聊。</span></div>
    <h1>今天，想从哪里说起？</h1>
    <p className="empty-description">一件小事，一个念头，都可以。</p>
    {composer}
    <div className="starter-prompts">{prompts.map(({ icon: Icon, title, text }) => <button type="button" key={title} disabled={busy} onClick={() => { setDraft(text); textarea.current?.focus(); }}><Icon size={17} /><span>{title}</span></button>)}</div>
  </div></div>;

  return <div className="active-thread">
    <Conversation className="chat-conversation" initial="instant" resize={reducedMotion ? "instant" : "smooth"}>
      <ConversationContent className="chat-messages">
        {nextCursor && <button className="load-more older-messages" disabled={loadingOlder || busy} onClick={async () => {
          if (!conversationId.current || !nextCursor) return;
          setLoadingOlder(true); setHistoryError("");
          try {
            const older = await getConversation(conversationId.current, nextCursor);
            if (!mounted.current) return;
            for (const message of older.messages) {
              if (message.role === "assistant") {
                persistedAssistantMessageIds.current.add(message.id);
              }
            }
            setFeedbackByMessageId((current) => {
              const next = { ...current };
              for (const message of older.messages) {
                if (message.role !== "assistant") continue;
                if (message.feedback) next[message.id] = message.feedback;
                else delete next[message.id];
              }
              return next;
            });
            setMessages((current) => [...uiMessages(older.messages).filter((message) => !current.some((item) => item.id === message.id)), ...current]); setNextCursor(older.nextCursor);
          } catch (error) { if (mounted.current) setHistoryError(error instanceof Error ? error.message : "读取失败"); }
          finally { if (mounted.current) setLoadingOlder(false); }
        }}>{loadingOlder ? <LoaderCircle className="spinning" size={15} /> : <ChevronUp size={15} />}加载更早的消息</button>}
        {historyError && <p className="error-notice" role="alert">{historyError}</p>}
        {messages.map((message) => {
          const text = textOf(message);
          if (!text) return null;
          const generating = streaming && message === messages.at(-1);
          return <article className={`chat-message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={message.id} aria-label={message.role === "user" ? "你的消息" : "Cow 的回复"}>
            {message.role === "assistant" && <CowMark />}
            <div className="message-body">{message.role === "user" ? <p>{text}</p> : <MessageResponse className="reply-content" isAnimating={generating}
              animated={!reducedMotion && !initialMessageIds.current.has(message.id) ? replyAnimation : false}>{text}</MessageResponse>}
              {message.role === "assistant" && <div className="message-actions" data-generating={generating} inert={generating} aria-hidden={generating}>
                {!generating && <button type="button" className="icon-button copy-reply" data-copied={copiedId === message.id} aria-label={copiedId === message.id ? "已复制" : "复制回复"} title={copiedId === message.id ? "已复制" : "复制回复"} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text); setCopiedId(message.id); setCopyError("");
                  if (copyTimer.current) clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => setCopiedId(null), 1800);
                } catch { setCopyError("复制失败，请手动选择回复内容复制。"); }
              }}><span key={copiedId === message.id ? "check" : "copy"} className="copy-glyph">{copiedId === message.id ? <Check size={16} /> : <Copy size={16} />}</span></button>}
                {!generating &&
                  persistedAssistantMessageIds.current.has(message.id) && (
                    <>
                      <button
                        type="button"
                        className="icon-button feedback-button"
                        data-selected={feedbackByMessageId[message.id]?.rating === "positive"}
                        aria-label="这条回复有帮助"
                        title="这条回复有帮助"
                        disabled={feedbackPendingId !== null}
                        onClick={() => void submitFeedback(message.id, "positive")}
                      >
                        <ThumbsUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-button feedback-button"
                        data-selected={feedbackByMessageId[message.id]?.rating === "negative"}
                        aria-label="这条回复不合适"
                        title="这条回复不合适"
                        disabled={feedbackPendingId !== null}
                        onClick={() => void submitFeedback(message.id, "negative")}
                      >
                        <ThumbsDown size={15} />
                      </button>
                    </>
                  )}
              </div>}
            </div>
          </article>;
        })}
        {status === "submitted" && <div className="thinking" role="status"><CowMark /><LoaderCircle size={17} className="spinning" /><span>Cow 正在想一想</span></div>}
        {(copyError || feedbackError) && <p className="error-notice" role="status">{copyError || feedbackError}</p>}
      </ConversationContent>
      <ConversationScrollButton aria-label="回到最新消息" className="scroll-bottom-button" />
    </Conversation>
    {composer}
  </div>;
}
