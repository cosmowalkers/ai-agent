"use client";

import { useEffect, useRef, useState } from "react";
import type { ConversationItem } from "@repo/contracts";
import { ArrowDown, ArrowUp, CornerDownLeft, LoaderCircle, MessageCircle, Search, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { getConversations } from "@/api/chat/chat.api";

export function SearchDialog({ open, onOpenChange, onSelect, busy, selectedId, onCloseAutoFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
  busy: boolean;
  selectedId: string | null;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="workspace-dialog search-dialog" overlayClassName="workspace-overlay" showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
      <SearchContent onSelect={(id) => { onOpenChange(false); onSelect(id); }} busy={busy} selectedId={selectedId} />
    </DialogContent>
  </Dialog>;
}

function SearchContent({ onSelect, busy, selectedId }: {
  onSelect: (id: string) => void; busy: boolean; selectedId: string | null;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ConversationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const [reload, setReload] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const normalized = query.trim();

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true); setLoadingMore(false); setError(""); setCursor(null); setActive(0);
    const timer = window.setTimeout(async () => {
      try {
        const page = await getConversations(normalized, undefined, controller.signal);
        if (!controller.signal.aborted) { setItems(page.conversations); setCursor(page.nextCursor); }
      } catch (error) {
        if (!controller.signal.aborted) { setItems([]); setError(error instanceof Error ? error.message : "搜索失败，请重试。"); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, normalized ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [normalized, reload]);

  useEffect(() => {
    resultsRef.current?.querySelector(`[data-result-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    const controller = controllerRef.current;
    setLoadingMore(true); setError("");
    try {
      const page = await getConversations(normalized, cursor, controller?.signal);
      if (controller?.signal.aborted) return;
      setItems((current) => [...current, ...page.conversations.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setCursor(page.nextCursor);
    } catch (error) {
      if (!controller?.signal.aborted) setError(error instanceof Error ? error.message : "加载失败，请重试。");
    } finally { if (!controller?.signal.aborted) setLoadingMore(false); }
  }

  return <>
    <header className="workspace-dialog-heading search-heading">
      <div><DialogTitle>搜索父子对话</DialogTitle><DialogDescription>找回和周野聊过的学校、考试和家庭话题。</DialogDescription></div>
      <DialogClose asChild><button className="icon-button" aria-label="关闭搜索"><X size={20} /></button></DialogClose>
    </header>
    <div className="search-input-row"><Search size={20} aria-hidden="true" />
      <input ref={inputRef} autoFocus type="search" aria-label="搜索和周野聊过的内容" placeholder="搜索和周野聊过的内容" value={query} maxLength={200}
        role="combobox" aria-expanded="true" aria-controls="conversation-search-results" aria-autocomplete="list"
        aria-activedescendant={!loading && !busy && items[active] ? `search-result-${items[active].id}` : undefined}
        onChange={(event) => { if (event.target.value.trim() !== normalized) setLoading(true); setQuery(event.target.value); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || loading || busy || !items.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
          } else if (event.key === "Enter" && items[active]) { event.preventDefault(); onSelect(items[active].id); }
        }} />
      {query && <button className="icon-button" aria-label="清除搜索关键词" onClick={() => { setQuery(""); inputRef.current?.focus(); }}><X size={16} /></button>}
    </div>
    <div className="search-results" ref={resultsRef}>
      <p className="search-results-label" role="status">{loading ? "正在查找" : normalized ? "搜索结果" : "最近的对话"}</p>
      {loading && items.length === 0 ? <div className="search-empty" role="status"><LoaderCircle className="spinning" size={22} /><p>正在查找对话</p></div> :
        !loading &&
        !error && items.length === 0 ? <div className="search-empty"><MessageCircle size={28} /><p>{normalized ? "没有找到相关对话" : "还没有对话"}</p><span>{normalized ? "换个关键词，试试聊过的话题。" : "和周野说说今天的事吧。"}</span></div> : null}
      <div id="conversation-search-results" role="listbox" aria-label="对话搜索结果" aria-busy={loading}>
        {items.map((item, index) => <button key={item.id} type="button" id={`search-result-${item.id}`} role="option" aria-selected={active === index}
          data-result-index={index} className={`search-result ${active === index ? "is-active" : ""}`} disabled={busy || loading}
          onFocus={() => setActive(index)} onClick={() => onSelect(item.id)}>
          <MessageCircle size={18} aria-hidden="true" /><span className="search-result-copy"><span>{item.title}</span><time dateTime={new Date(item.updatedAtMs).toISOString()}>{new Date(item.updatedAtMs).toLocaleDateString("zh-CN", { month: "long", day: "numeric" })}{item.id === selectedId ? " · 当前对话" : ""}</time></span>
          <CornerDownLeft className="search-result-enter" size={16} aria-hidden="true" />
        </button>)}
      </div>
      {error && <div className="error-notice" role="alert">{error}<button className="text-link" onClick={() => { if (items.length) void loadMore(); else setReload((value) => value + 1); }}>重新查找</button></div>}
      {!loading && cursor && <button className="load-more" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore && <LoaderCircle size={15} className="spinning" />}{loadingMore ? "正在加载" : "加载更多对话"}</button>}
    </div>
    <footer className="search-footer">{busy ? <span role="status">周野正在回复，完成后可切换对话。</span> : <span className="search-keyboard-hint"><kbd><ArrowUp size={12} /><ArrowDown size={12} /></kbd>选择<kbd><CornerDownLeft size={12} /></kbd>打开</span>}<span><kbd>Esc</kbd>关闭</span></footer>
  </>;
}
