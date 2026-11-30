"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ConversationHistory, ConversationItem } from "@repo/contracts";
import { ArrowUpRight, BookOpen, Check, ChevronDown, LoaderCircle, LogOut, MessageCircle, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/src/components/ui/dropdown-menu";
import { CowBrand } from "@/src/components/cow-brand";
import { ThemeToggle } from "@/providers/theme-provider";
import { createConversation, deleteConversation, getConversation, getConversations, renameConversation } from "@/api/chat/chat.api";
import { logout } from "@/auth/logout";
import { clearClientSession } from "@/auth/client-session";
import { ChatThread } from "./thread";

type EditDialog = { kind: "rename" | "delete"; conversation: ConversationItem };
function setConversationUrl(id: string | null) {
  window.history.replaceState(null, "", id ? `/chat?c=${encodeURIComponent(id)}` : "/chat");
}

function groupDate(time: number) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (time >= today.getTime()) return "今天";
  if (time >= today.getTime() - 6 * 86_400_000) return "最近七天";
  return "更早的对话";
}

export function ChatWorkspace() {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<ConversationHistory | null>(null);
  const [threadKey, setThreadKey] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<EditDialog | null>(null);
  const [title, setTitle] = useState("");
  const [mutationPending, setMutationPending] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const historyAbort = useRef<AbortController | null>(null);
  const listAbort = useRef<AbortController | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [reload, setReload] = useState(0);
  const refreshList = useCallback(() => setReload((current) => current + 1), []);

  const selectConversation = useCallback(async (id: string) => {
    historyAbort.current?.abort();
    const controller = new AbortController();
    historyAbort.current = controller;
    setSelectedId(id); setHistory(null); setLoadingHistory(true); setHistoryFailed(false); setError(""); setConversationUrl(id);
    if (window.innerWidth < 768) setSidebarOpen(false);
    try {
      const data = await getConversation(id, undefined, controller.signal);
      if (controller.signal.aborted) return;
      setHistory(data); setThreadKey((current) => current + 1);
    } catch (error) {
      if (!controller.signal.aborted) { setHistoryFailed(true); setError(error instanceof Error ? error.message : "读取对话失败"); }
    } finally { if (!controller.signal.aborted) setLoadingHistory(false); }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => { setIsMobile(media.matches); setSidebarOpen(!media.matches); };
    sync();
    media.addEventListener("change", sync);
    const id = new URLSearchParams(window.location.search).get("c");
    if (id) void selectConversation(id);
    return () => { media.removeEventListener("change", sync); historyAbort.current?.abort(); listAbort.current?.abort(); };
  }, [selectConversation]);

  useEffect(() => {
    const controller = new AbortController();
    listAbort.current?.abort(); listAbort.current = controller;
    setLoadingList(true);
    setLoadingMore(false);
    const timer = window.setTimeout(async () => {
      try {
        const data = await getConversations(query.trim(), undefined, controller.signal);
        if (controller.signal.aborted) return;
        setConversations(data.conversations); setNextCursor(data.nextCursor);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "读取历史失败");
      } finally { if (!controller.signal.aborted) setLoadingList(false); }
    }, query ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, reload]);

  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  function newConversation() {
    if (busy) return;
    historyAbort.current?.abort(); setLoadingHistory(false);
    setHistoryFailed(false);
    setSelectedId(null); setHistory(null); setThreadKey((current) => current + 1);
    setError(""); setConversationUrl(null);
    if (window.innerWidth < 768) setSidebarOpen(false);
  }

  async function ensureConversation() {
    if (selectedId) return selectedId;
    const conversation = await createConversation();
    setSelectedId(conversation.id); setConversationUrl(conversation.id);
    refreshList();
    return conversation.id;
  }

  function openDialog(kind: EditDialog["kind"], conversation: ConversationItem) {
    setDialog({ kind, conversation }); setTitle(conversation.title); setDialogError("");
  }

  const selected = conversations.find((conversation) => conversation.id === selectedId);
  let previousGroup = "";
  const sidebar = <aside className="chat-sidebar" aria-label="会话侧栏">
    <div className="sidebar-brand"><CowBrand /><button className="icon-button" aria-label="收起侧栏" onClick={() => setSidebarOpen(false)}><PanelLeftClose size={19} /></button></div>
    <button className="new-chat-button" onClick={newConversation} disabled={busy}><Plus size={19} /><span>开启新对话</span><span className="shortcut-hint">New</span></button>
    <button className="sidebar-search-button" aria-expanded={searchOpen} onClick={() => setSearchOpen((current) => !current)}><Search size={18} />搜索对话</button>
    {searchOpen && <div className="sidebar-search"><Search size={15} /><input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} maxLength={200} placeholder="搜索标题或聊天内容" aria-label="搜索对话" /><button className="icon-button" aria-label="关闭搜索" onClick={() => { setQuery(""); setSearchOpen(false); }}><X size={15} /></button></div>}
    <div className="history-list" aria-busy={loadingList}>
      {loadingList ? <p className="sidebar-status"><LoaderCircle className="spinning" size={15} />读取对话中</p> : conversations.length === 0 ? <div className="history-empty"><MessageCircle size={22} /><p>{query ? "没有找到相关对话" : "第一段对话，从这里开始。"}</p>{query && <button className="text-link" onClick={() => setQuery("")}>清除搜索</button>}</div> : conversations.map((conversation) => {
        const group = groupDate(conversation.updatedAtMs);
        const heading = group !== previousGroup ? group : null;
        previousGroup = group;
        return <div key={conversation.id}>{heading && <p className="history-group">{heading}</p>}
          <div className={`history-row ${selectedId === conversation.id ? "active" : ""}`}>
            <button className="history-select" disabled={busy} onClick={() => void selectConversation(conversation.id)} aria-current={selectedId === conversation.id ? "page" : undefined} title={conversation.title}>{conversation.title}</button>
            <DropdownMenu><DropdownMenuTrigger asChild><button className="icon-button history-more" aria-label={`${conversation.title}的操作`} disabled={busy}><MoreHorizontal size={17} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="cow-dropdown"><DropdownMenuItem onSelect={() => openDialog("rename", conversation)}><Pencil />重命名</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => openDialog("delete", conversation)}><Trash2 />删除对话</DropdownMenuItem></DropdownMenuContent>
            </DropdownMenu>
          </div></div>;
      })}
      {nextCursor && !loadingList && <button className="load-more" disabled={loadingMore} onClick={async () => {
        const controller = listAbort.current;
        try {
          setLoadingMore(true);
          const data = await getConversations(query.trim(), nextCursor, controller?.signal);
          if (controller?.signal.aborted) return;
          setConversations((current) => [...current, ...data.conversations.filter((item) => !current.some((existing) => existing.id === item.id))]); setNextCursor(data.nextCursor);
        } catch (error) { if (!controller?.signal.aborted) setError(error instanceof Error ? error.message : "加载失败"); }
        finally { if (!controller?.signal.aborted) setLoadingMore(false); }
      }}><ChevronDown size={15} />{loadingMore ? "正在加载" : "加载更多对话"}</button>}
    </div>
    <div className="sidebar-bottom">
      <a className="sidebar-blog" href="https://blog.cosmowalkers.top" target="_blank" rel="noreferrer"><BookOpen size={17} /><span>宇航编辑部</span><ArrowUpRight size={15} /></a>
      <div className="sidebar-account"><span className="account-avatar">你</span><span className="account-name">我的 Cow<span>日常，有话可聊</span></span>
        <DropdownMenu><DropdownMenuTrigger asChild><button className="icon-button" aria-label="账号与设置" disabled={busy}><Settings2 size={18} /></button></DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="cow-dropdown"><DropdownMenuItem asChild><Link href="/settings"><Settings2 />设置与记忆</Link></DropdownMenuItem><DropdownMenuItem onSelect={() => {
            void logout().catch(() => { clearClientSession(); });
          }}><LogOut />退出登录</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </aside>;

  return <div className={`chat-shell ${sidebarOpen ? "sidebar-is-open" : "sidebar-is-closed"}`}>
    <div className="desktop-sidebar" inert={!sidebarOpen}>{sidebar}</div>
    <Dialog open={sidebarOpen && isMobile} onOpenChange={setSidebarOpen}>
      <DialogContent className="mobile-sidebar-dialog" placement="left" showCloseButton={false}><DialogTitle className="sr-only">会话历史</DialogTitle><DialogDescription className="sr-only">新建、搜索与管理对话</DialogDescription>{sidebar}</DialogContent>
    </Dialog>
    <main className="chat-main" id="main-content">
      <header className="chat-header">
        <div>{!sidebarOpen && <button className="icon-button" aria-label="展开侧栏" onClick={() => setSidebarOpen(true)}><PanelLeftOpen size={20} /></button>}
          <span className="chat-header-title">Cow <span>/</span><span>{selected?.title ?? history?.conversation.title ?? "新对话"}</span></span></div>
        <div><Link className="header-settings text-link" href="/settings" aria-label="设置与记忆"><Settings2 size={17} /></Link><ThemeToggle /></div>
      </header>
      {error && <div className="workspace-error error-notice" role="alert">{error}<button className="text-link" onClick={() => { setError(""); if (selectedId && loadingHistory === false && !history) void selectConversation(selectedId); else refreshList(); }}>重试</button></div>}
      {loadingHistory ? <div className="chat-loading" role="status"><LoaderCircle className="spinning" size={22} />正在读取对话</div> : historyFailed && selectedId ? <div className="chat-loading"><MessageCircle size={24} /><p>暂时无法打开这段对话。</p><button className="button button-secondary" onClick={() => void selectConversation(selectedId)}>重新读取对话</button><button className="text-link" onClick={newConversation}>开启新对话</button></div> :
        <ChatThread key={threadKey} history={history} ensureConversation={ensureConversation} onBusyChange={setBusy} onUpdated={refreshList} />}
    </main>
    <Dialog open={Boolean(dialog)} onOpenChange={(open) => { if (!open && !mutationPending) setDialog(null); }}>
      <DialogContent className="cow-dialog">
        <DialogTitle>{dialog?.kind === "rename" ? "重命名对话" : "删除这段对话？"}</DialogTitle>
        <DialogDescription>{dialog?.kind === "rename" ? "起一个方便下次找到的名字。" : "对话和消息会被永久删除。长期记忆会保留，你可以在设置中单独清除。"}</DialogDescription>
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (!dialog || mutationPending) return;
          setMutationPending(true); setDialogError("");
          try {
            if (dialog.kind === "rename") {
              const updated = await renameConversation(dialog.conversation.id, title);
              setConversations((current) => current.map((item) => item.id === updated.id ? updated : item));
            } else {
              await deleteConversation(dialog.conversation.id);
              if (selectedId === dialog.conversation.id) newConversation();
            }
            refreshList(); setDialog(null);
          } catch (error) { setDialogError(error instanceof Error ? error.message : "操作失败"); }
          finally { setMutationPending(false); }
        }}>
          {dialog?.kind === "rename" && <label className="field">对话名称<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} /></label>}
          {dialogError && <p className="error-notice" role="alert">{dialogError}</p>}
          <div className="dialog-actions"><button className="button button-secondary" type="button" disabled={mutationPending} onClick={() => setDialog(null)}>取消</button><button className={`button ${dialog?.kind === "delete" ? "button-danger" : "button-primary"}`} type="submit" disabled={mutationPending || (dialog?.kind === "rename" && !title.trim())}>{mutationPending ? <LoaderCircle className="spinning" size={16} /> : dialog?.kind === "rename" ? <Check size={16} /> : <Trash2 size={16} />}{dialog?.kind === "rename" ? "保存名称" : "删除对话"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
