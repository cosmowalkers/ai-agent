"use client";

import { useChat } from "@ai-sdk/react";
import { TextStreamChatTransport, type UIMessage } from "ai";
import type { AgentCareEvent, AgentMessageFeedback, AgentMessageFeedbackReason, ConversationHistory } from "@repo/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StickToBottomContext } from "use-stick-to-bottom";
import { ArrowUp, Check, ChevronUp, Copy, Leaf, LoaderCircle, MessageCircle, RotateCcw, Square, Sunrise, ThumbsDown, ThumbsUp } from "lucide-react";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";
import { readEnabledLocalLlmConfig } from "@/auth/local-llm-config";
import { deleteMessageFeedback, getConversation, submitMessageFeedback } from "@/api/chat/chat.api";
import { CowMark } from "@/src/components/cow-brand";
import { MessageResponse } from "@/src/components/ai-elements/message";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/src/components/ai-elements/conversation";
import { useReducedMotion } from "@/src/hooks/use-reduced-motion";
import { mergeThreadMessages, uiMessages, type ThreadMessage } from "./state";
import { useHistoryScrollAnchor } from "./use-history-scroll-anchor";

const replyAnimation = { animation: "fadeIn", duration: 160, sep: "word", stagger: 0, easing: "ease-out" } as const;

function textOf(message: UIMessage) {
  return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
}
export function ChatThread({ history, careEvents, visible, ensureConversation, onBusyChange, onUpdated }: {
  history: ConversationHistory | null;
  careEvents: AgentCareEvent[];
  visible: boolean;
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
  const [feedbackReasonId, setFeedbackReasonId] = useState<string | null>(null);
  const [syncRequested, setSyncRequested] = useState(0);
  const [documentVisible, setDocumentVisible] = useState(true);
  const syncFinished = useRef(0);
  const mergedCareIds = useRef(new Set<string>());
  const readCareIds = useRef(new Set<string>());
  const [feedbackByMessageId, setFeedbackByMessageId] = useState<
    Record<string, AgentMessageFeedback | null>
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
  const scrollContext = useRef<StickToBottomContext | null>(null);
  const reducedMotion = useReducedMotion();
  const transport = useMemo(() => new TextStreamChatTransport<ThreadMessage>({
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
  const { messages, sendMessage, setMessages, status, error, stop, regenerate, clearError } = useChat<ThreadMessage>({
    transport, messages: uiMessages(history?.messages ?? []), throttle: 40,
    onFinish: ({ isAbort, isError }) => { setInterrupted(isAbort || isError); setSyncRequested((current) => current + 1); onUpdated(); },
    onError: () => { setInterrupted(true); setSyncRequested((current) => current + 1); onUpdated(); },
  });
  const historyAnchor = useHistoryScrollAnchor(scrollContext, messages);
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
    const sync = () => setDocumentVisible(document.visibilityState === "visible");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  useEffect(() => {
    if (streaming) return;
    const incoming = careEvents.filter((event) => !mergedCareIds.current.has(event.id));
    if (!incoming.length) return;
    for (const event of incoming) mergedCareIds.current.add(event.id);
    setMessages((current) => mergeThreadMessages(current, incoming.map((event) => ({
      id: event.messageId, conversationId: event.conversationId, agentId: event.agentId,
      role: "assistant", content: event.message, clientMessageId: null,
      status: "completed", createdAtMs: event.generatedAtMs, feedback: null,
    }))));
  }, [careEvents, streaming, setMessages]);
  useEffect(() => {
    const unread = careEvents.filter((event) => !readCareIds.current.has(event.id));
    if (!conversationId.current || streaming || !visible || !documentVisible ||
      (!unread.length && syncRequested <= syncFinished.current)) return;
    const controller = new AbortController();
    void getConversation(conversationId.current, undefined, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      setMessages((current) => mergeThreadMessages(current, fresh.messages));
      syncFinished.current = syncRequested;
      for (const event of unread) readCareIds.current.add(event.id);
      setHistoryError("");
      onUpdated();
    }).catch((error) => {
      if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : "同步消息失败");
    });
    return () => controller.abort();
  }, [careEvents, streaming, visible, documentVisible, syncRequested, setMessages, onUpdated]);

  async function submitFeedback(
    message: ThreadMessage,
    rating: "positive" | "negative",
    reason?: AgentMessageFeedbackReason,
    toggle = false,
  ) {
    const agentId = message.metadata?.agentId;
    const messageId = message.metadata?.id;
    if (
      !agentId || !messageId || message.metadata?.status !== "completed" ||
      feedbackPendingId
    ) {
      return;
    }
    setFeedbackPendingId(messageId);
    setFeedbackError("");
    try {
      const current = Object.hasOwn(feedbackByMessageId, messageId) ? feedbackByMessageId[messageId] : message.metadata?.feedback;
      if (toggle && current?.rating === rating) {
        await deleteMessageFeedback(agentId, messageId);
        if (!mounted.current) return;
        setFeedbackByMessageId((previous) => ({ ...previous, [messageId]: null }));
        setFeedbackReasonId(null);
        return;
      }
      const result = await submitMessageFeedback(agentId, messageId, { rating, reason });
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
      historyAnchor.cancel();
      setDraft("");
      await sendMessage({ text: content });
    } catch (error) {
      if (mounted.current) { setCreationError(error instanceof Error ? error.message : "发送失败，请重试"); setDraft(text); }
    } finally { if (mounted.current) { setCreating(false); textarea.current?.focus(); } }
  }
  function retryReply(messageId?: string) {
    historyAnchor.cancel();
    const failed = messages.filter((message, index) => message.metadata?.status === "failed" &&
      !messages.slice(index + 1).some((item) => item.role === "user")).at(-1);
    clearError(); setInterrupted(false);
    void regenerate({ messageId: messageId ?? failed?.id }).catch(() => {});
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
    {(creationError || error || (interrupted && !busy)) && <div className="chat-error error-notice" role="alert"><span>{creationError || error?.message || "上次回复未完成，可以重新回复。"}</span>{(error || interrupted) && <button className="text-link" type="button" disabled={busy} onClick={() => retryReply()}><RotateCcw size={14} />重新回复</button>}</div>}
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
    <Conversation className="chat-conversation" contextRef={scrollContext} initial="instant" resize={reducedMotion ? "instant" : "smooth"}>
      <ConversationContent className="chat-messages">
        {nextCursor && <button className="load-more older-messages" disabled={loadingOlder || busy} onClick={async () => {
          if (!conversationId.current || !nextCursor) return;
          setLoadingOlder(true); setHistoryError("");
          try {
            const older = await getConversation(conversationId.current, nextCursor);
            if (!mounted.current) return;
            historyAnchor.capture();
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
        {historyError && <p className="error-notice" role="alert">{historyError}<button className="text-link" onClick={() => setSyncRequested((current) => current + 1)}>重新同步</button></p>}
        {messages.map((message, index) => {
          const text = textOf(message);
          const failed = message.metadata?.status === "failed";
          if (!text && !failed) return null;
          const generating = streaming && message === messages.at(-1);
          const persistedId = message.metadata?.id;
          const feedback = persistedId && Object.hasOwn(feedbackByMessageId, persistedId) ? feedbackByMessageId[persistedId] : message.metadata?.feedback;
          const retryable = failed && !messages.slice(index + 1).some((item) => item.role === "user");
          return <article className={`chat-message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={message.id} data-message-id={persistedId ?? message.id} data-message-status={message.metadata?.status ?? (generating ? "streaming" : "pending")} aria-label={message.role === "user" ? "你的消息" : "Cow 的回复"}>
            {message.role === "assistant" && <CowMark />}
            <div className="message-body">{message.role === "user" ? <p>{text}</p> : <MessageResponse className="reply-content" isAnimating={generating}
              animated={!reducedMotion && !initialMessageIds.current.has(message.id) ? replyAnimation : false}>{text || "这条回复未完成。"}</MessageResponse>}
              {message.role === "assistant" && <div className="message-actions" data-generating={generating} inert={generating} aria-hidden={generating}>
                {!generating && !!text && <button type="button" className="icon-button copy-reply" data-copied={copiedId === message.id} aria-label={copiedId === message.id ? "已复制" : "复制回复"} title={copiedId === message.id ? "已复制" : "复制回复"} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text); setCopiedId(message.id); setCopyError("");
                  if (copyTimer.current) clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => setCopiedId(null), 1800);
                } catch { setCopyError("复制失败，请手动选择回复内容复制。"); }
              }}><span key={copiedId === message.id ? "check" : "copy"} className="copy-glyph">{copiedId === message.id ? <Check size={16} /> : <Copy size={16} />}</span></button>}
                {!generating &&
                  message.metadata?.status === "completed" && (
                    <>
                      <button
                        type="button"
                        className="icon-button feedback-button"
                        data-selected={feedback?.rating === "positive"}
                        aria-pressed={feedback?.rating === "positive"}
                        aria-label="这条回复有帮助"
                        title="这条回复有帮助"
                        disabled={feedbackPendingId !== null}
                        onClick={() => { setFeedbackReasonId(null); void submitFeedback(message, "positive", undefined, true); }}
                      >
                        <ThumbsUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-button feedback-button"
                        data-selected={feedback?.rating === "negative"}
                        aria-pressed={feedback?.rating === "negative"}
                        aria-label="这条回复不合适"
                        title="这条回复不合适"
                        disabled={feedbackPendingId !== null}
                        onClick={() => { setFeedbackReasonId(message.id); void submitFeedback(message, "negative", undefined, true); }}
                      >
                        <ThumbsDown size={15} />
                      </button>
                    </>
                  )}
                {!generating && failed && (retryable ?
                  <button className="text-link" type="button" disabled={busy} onClick={() => retryReply(message.id)}><RotateCcw size={14} />重新回复</button> :
                  <span className="field-hint">这条回复未完成</span>)}
              </div>}
              {feedbackReasonId === message.id && feedback?.rating === "negative" && <label className="field feedback-reason">哪里不合适（可选）
                <select value={feedback.reason ?? ""} disabled={feedbackPendingId !== null} onChange={(event) => void submitFeedback(message, "negative", event.target.value as AgentMessageFeedbackReason || undefined)}>
                  <option value="">选择原因</option><option value="bad_tone">语气不合适</option><option value="too_long">回复太长</option><option value="too_cold">不够体贴</option><option value="too_pushy">催促太多</option><option value="wrong_memory">记错了事情</option><option value="other">其他</option>
                </select>
              </label>}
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
