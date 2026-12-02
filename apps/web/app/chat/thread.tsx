"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import type { ConversationProcessEvent } from "@repo/contracts";
import type { AgentCareEvent, AgentMessageFeedback, AgentMessageFeedbackReason, ConversationHistory } from "@repo/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StickToBottomContext } from "use-stick-to-bottom";
import { Activity, ArrowUp, Check, ChevronUp, CircleCheck, CircleX, Copy, Leaf, LoaderCircle, MessageCircle, RotateCcw, Square, Sunrise, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";
import { readEnabledLocalLlmConfig } from "@/auth/local-llm-config";
import { deleteMessageFeedback, getConversation, submitMessageFeedback } from "@/api/chat/chat.api";
import { CowMark } from "@/src/components/cow-brand";
import { MessageResponse } from "@/src/components/ai-elements/message";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/src/components/ai-elements/conversation";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { useReducedMotion } from "@/src/hooks/use-reduced-motion";
import { mergeThreadMessages, uiMessages, type ThreadMessage } from "./state";
import { applyProcessEvent, emptyProcessTrace, type ProcessTrace } from "./process-trace";
import { useHistoryScrollAnchor } from "./use-history-scroll-anchor";

const replyAnimation = { animation: "fadeIn", duration: 160, sep: "word", stagger: 0, easing: "ease-out" } as const;

function textOf(message: UIMessage) {
  return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
}
const processLabels: Record<string, string> = {
  receive: "收到这句话", context: "看看上下文", safety: "安全边界",
  intent: "听懂你的意思", emotion: "感受语气", relationship: "看看父子关系",
  routing: "选择回应方向", strategy: "定下周野的说法", memory: "检查家庭记忆",
  generation: "组织回复", quality: "检查回复", finish: "回复你",
};

function ProcessRail({ trace, streaming }: { trace: ProcessTrace; streaming: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const active = selected ? trace.nodes[selected] : trace.nodes[trace.order.at(-1) ?? ""];
  if (trace.order.length === 0) return null;
  return <section className="process-trace" aria-label="本轮对话处理过程">
    <div className="process-trace-heading"><span>{streaming ? "周野正在想一想" : "这句话是这样接住的"}</span><span>{trace.order.length} 个节点</span></div>
    <div className="process-rail" role="list">
      {trace.order.map((stage) => {
        const node = trace.nodes[stage]!;
        return <button type="button" role="listitem" className={`process-node process-node-${node.status}`} data-selected={selected === stage}
          aria-pressed={selected === stage} key={stage} onClick={() => setSelected((value) => value === stage ? null : stage)}>
          <span className="process-node-icon" aria-hidden="true">{node.status === "completed" ? "✓" : node.status === "started" || node.status === "running" ? "◌" : node.status === "skipped" ? "–" : "!"}</span>
          <span className="process-node-copy"><strong>{processLabels[stage] ?? node.title}</strong><small>{node.summary}</small></span>
        </button>;
      })}
    </div>
    {active && <div className="process-detail">
      <div><strong>{processLabels[active.stage] ?? active.title}</strong><span className={`process-status process-status-${active.status}`}>{active.status === "completed" ? "已完成" : active.status === "skipped" ? "已跳过" : active.status === "failed" ? "已降级" : active.status === "canceled" ? "已中断" : "进行中"}</span></div>
      <p>{active.details?.conclusion ?? active.summary}</p>
      {(active.details?.observed?.length || active.details?.planned?.length || active.details?.avoid?.length) ? <dl>
        {active.details?.observed?.length ? <><dt>我观察到</dt><dd>{active.details.observed.join("；")}</dd></> : null}
        {active.details?.planned?.length ? <><dt>我准备</dt><dd>{active.details.planned.join("；")}</dd></> : null}
        {active.details?.avoid?.length ? <><dt>我会避免</dt><dd>{active.details.avoid.join("；")}</dd></> : null}
      </dl> : null}
    </div>}
  </section>;
}

function processStatusLabel(status: ConversationProcessEvent["status"]) {
  return status === "completed" ? "已完成" : status === "failed" ? "异常" : status === "canceled" ? "已中断" : status === "skipped" ? "已跳过" : "处理中";
}

function processValue(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.join("、") : "[]";
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function ProcessInspector({ trace, open, onOpenChange }: {
  trace: ProcessTrace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const completed = trace.order.filter((stage) => trace.nodes[stage]?.status === "completed").length;
  const abnormal = trace.order.filter((stage) => ["failed", "canceled"].includes(trace.nodes[stage]?.status ?? "")).length;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="process-inspector" showCloseButton={false}>
      <header className="process-inspector-header">
        <div>
          <DialogTitle>本轮处理详情</DialogTitle>
          <DialogDescription>Agent Runtime Trace · 结构化公开字段</DialogDescription>
        </div>
        <DialogClose asChild><button className="icon-button" aria-label="关闭处理详情"><X size={19} /></button></DialogClose>
      </header>
      <div className="process-inspector-summary">
        <span className={abnormal ? "process-summary-danger" : "process-summary-ok"}>{abnormal ? "存在异常" : "处理完成"}</span>
        <span>{trace.order.length} 个阶段</span>
        <span>{completed} 个完成</span>
        {trace.turnId && <code>{trace.turnId.slice(0, 8)}…</code>}
      </div>
      <div className="process-inspector-body">
        <div className="process-inspector-list" role="list" aria-label="处理阶段列表">
          {trace.order.map((stage, index) => {
            const node = trace.nodes[stage]!;
            const isError = node.status === "failed" || node.status === "canceled";
            return <article className={`process-inspector-node process-inspector-node-${node.status}`} key={stage} role="listitem">
              <div className="process-inspector-node-head">
                <span className="process-inspector-status-icon" aria-label={processStatusLabel(node.status)}>
                  {node.status === "completed" ? <CircleCheck size={19} /> : isError ? <CircleX size={19} /> : node.status === "started" || node.status === "running" ? <LoaderCircle size={18} className="spinning" /> : <span className="process-status-dot">·</span>}
                </span>
                <span className="process-inspector-index">{String(index + 1).padStart(2, "0")}</span>
                <div className="process-inspector-node-title"><strong>{processLabels[stage] ?? node.title}</strong><code>{stage}</code></div>
                <span className="process-inspector-node-meta">{node.durationMs !== undefined ? `${node.durationMs} ms` : processStatusLabel(node.status)}</span>
              </div>
              <div className="process-inspector-summary-line">{node.summary}</div>
              {node.details?.fields?.length ? <div className="process-fields">
                {node.details.fields.map((field) => <div className="process-field" key={field.key}>
                  <div className="process-field-label"><span>{field.label}</span><code>{field.key}</code></div>
                  <code className="process-field-value">{processValue(field.value)}</code>
                  {field.displayValue !== undefined && <span className="process-field-display">{processValue(field.displayValue)}</span>}
                  {field.description && <small>{field.description}</small>}
                </div>)}
              </div> : <p className="process-inspector-conclusion">{node.details?.conclusion ?? "暂无更多公开字段。"}</p>}
            </article>;
          })}
        </div>
      </div>
    </DialogContent>
  </Dialog>;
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
  const [processTrace, setProcessTrace] = useState(emptyProcessTrace);
  const [processDialogOpen, setProcessDialogOpen] = useState(false);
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
  const transport = useMemo(() => new DefaultChatTransport<ThreadMessage>({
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
    onData: (part) => {
      if (part.type === "data-process") {
        setProcessTrace((current) => applyProcessEvent(current, part.data as ConversationProcessEvent));
      }
    },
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
    setProcessTrace(emptyProcessTrace);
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
    { icon: Sunrise, title: "爸爸刚下班", text: "爸刚下班，今天有点累，但想和你聊两句。" },
    { icon: Leaf, title: "聊聊最近的考试", text: "最近考试有点多，你是不是也有压力？" },
    { icon: MessageCircle, title: "问问奶奶近况", text: "奶奶今天怎么样？你有没有和她聊会儿？" },
  ];
  const composer = <div className={`composer-area ${empty ? "composer-empty" : ""}`}>
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label className="sr-only" htmlFor="chat-input">给周野的消息</label>
      <textarea ref={textarea} id="chat-input" value={draft} placeholder="慢慢说，我在听。" maxLength={16_000} rows={2}
        onChange={(event) => setDraft(event.target.value)} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229) {
            event.preventDefault(); if (!busy) void submit();
          }
        }} />
      <div className="composer-toolbar"><span>周野 <span className="toolbar-divider">/</span> 父子聊聊</span><div><span className="enter-hint">Shift + Enter 换行</span>
        {streaming ? <button type="button" className="send-button stop-button" onClick={() => void stop()} aria-label="停止回复"><Square size={16} fill="currentColor" /></button> :
          <button type="submit" className="send-button" aria-label="发送消息" disabled={!draft.trim() || busy}>{creating ? <LoaderCircle className="spinning" size={19} /> : <ArrowUp size={21} />}</button>}
      </div></div>
    </form>
    {(creationError || error || (interrupted && !busy)) && <div className="chat-error error-notice" role="alert"><span>{creationError || error?.message || "上次回复未完成，可以重新回复。"}</span>{(error || interrupted) && <button className="text-link" type="button" disabled={busy} onClick={() => retryReply()}><RotateCcw size={14} />重新回复</button>}</div>}
    <p className="composer-footnote">周野是 AI 角色，重要信息请再确认。<span>按你的节奏聊。</span></p>
  </div>;

  if (empty) return <div className="empty-thread"><div className="empty-thread-inner">
    <div className="empty-greeting"><CowMark /><span>周野在这儿，爸。</span></div>
    <h1>今天，想从哪句开始？</h1>
    <p className="empty-description">你可以先说一句近况，他会接住这个话题。</p>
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
          return <article className={`chat-message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={message.id} data-message-id={persistedId ?? message.id} data-message-status={message.metadata?.status ?? (generating ? "streaming" : "pending")} aria-label={message.role === "user" ? "你的消息" : "周野的回复"}>
            {message.role === "assistant" && <CowMark />}
            <div className="message-body">{message.role === "user" ? <p>{text}</p> : <MessageResponse className="reply-content" isAnimating={generating}
              animated={!reducedMotion && !initialMessageIds.current.has(message.id) ? replyAnimation : false}>{text || "这条回复未完成。"}</MessageResponse>}
              {message.role === "assistant" && <div className="message-actions" data-generating={generating}>
                {!generating && !!text && <button type="button" className="icon-button copy-reply" data-copied={copiedId === message.id} aria-label={copiedId === message.id ? "已复制" : "复制回复"} title={copiedId === message.id ? "已复制" : "复制回复"} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text); setCopiedId(message.id); setCopyError("");
                  if (copyTimer.current) clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => setCopiedId(null), 1800);
                } catch { setCopyError("复制失败，请手动选择回复内容复制。"); }
              }}><span key={copiedId === message.id ? "check" : "copy"} className="copy-glyph">{copiedId === message.id ? <Check size={16} /> : <Copy size={16} />}</span></button>}
                {message === messages.at(-1) && processTrace.order.length > 0 && <button type="button" className="icon-button process-details-button" aria-label="查看本轮处理详情" title="查看本轮处理详情" onClick={() => setProcessDialogOpen(true)}><Activity size={16} /></button>}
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
        {streaming && <div className="process-inline-status" role="status"><Activity size={15} /><span>{processTrace.nodes[processTrace.order.at(-1) ?? ""]?.summary ?? "正在准备处理流程"}</span></div>}
        {(copyError || feedbackError) && <p className="error-notice" role="status">{copyError || feedbackError}</p>}
      </ConversationContent>
      <ConversationScrollButton aria-label="回到最新消息" className="scroll-bottom-button" />
    </Conversation>
    {composer}
    <ProcessInspector trace={processTrace} open={processDialogOpen} onOpenChange={setProcessDialogOpen} />
  </div>;
}
