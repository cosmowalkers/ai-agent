"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentCareEvent, ConversationHistory, ConversationItem } from "@repo/contracts";
import type { SkillCatalogItem } from "@repo/contracts";
import { Activity, ArrowUpRight, BookOpen, Check, ChevronDown, LoaderCircle, LogOut, MessageCircle, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/src/components/ui/dropdown-menu";
import { CowBrand } from "@/src/components/cow-brand";
import { SettingsDialog } from "@/src/components/settings-dialog";
import { ThemeToggle } from "@/providers/theme-provider";
import { createConversation, deleteConversation, getConversation, getConversations, renameConversation } from "@/api/chat/chat.api";
import { logout } from "@/auth/logout";
import { ChatThread } from "./thread";
import { SearchDialog } from "./search-dialog";
import { mergeConversations } from "./state";
import { SkillsPanel } from "../skills/page";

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
  const [careEvents, setCareEvents] = useState<AgentCareEvent[]>([]);
  const [workspaceDialog, setWorkspaceDialog] = useState<"search" | "settings" | "skills" | null>(null);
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
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [mutationPending, setMutationPending] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [skillsRefreshToken, setSkillsRefreshToken] = useState(0);
  const historyAbort = useRef<AbortController | null>(null);
  const listAbort = useRef<AbortController | null>(null);
  const listInitialized = useRef(false);
  const sidebarScroll = useRef<Array<{ element: HTMLElement; top: number }>>([]);
  const dialogReturnFocus = useRef<HTMLElement | null>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarFocusPending = useRef(false);
  const [reload, setReload] = useState(0);
  const refreshList = useCallback(() => setReload((current) => current + 1), []);
  const refreshSkills = useCallback(() => setSkillsRefreshToken((current) => current + 1), []);
  const refreshListAndSkills = useCallback(() => {
    refreshList();
    refreshSkills();
  }, [refreshList, refreshSkills]);

  function preserveSidebarScroll() {
    sidebarScroll.current = Array.from(document.querySelectorAll<HTMLElement>(".history-list"))
      .map((element) => ({ element, top: element.scrollTop }));
  }

  useLayoutEffect(() => {
    for (const { element, top } of sidebarScroll.current) element.scrollTop = top;
    sidebarScroll.current = [];
  }, [conversations]);

  function toggleSidebar(open: boolean) {
    sidebarFocusPending.current = true;
    setSidebarOpen(open);
  }

  useLayoutEffect(() => {
    if (!sidebarFocusPending.current) return;
    sidebarFocusPending.current = false;
    if (!isMobile) {
      (sidebarOpen ? sidebarCloseRef.current : sidebarToggleRef.current)?.focus({ preventScroll: true });
    }
  }, [sidebarOpen, isMobile]);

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
      refreshList();
    } catch (error) {
      if (!controller.signal.aborted) { setHistoryFailed(true); setError(error instanceof Error ? error.message : "读取对话失败"); }
    } finally {
      if (!controller.signal.aborted) setLoadingHistory(false);
    }
  }, [refreshList]);

  const openWorkspaceDialog = useCallback((kind: "search" | "settings" | "skills") => {
    const active = document.activeElement;
    dialogReturnFocus.current = window.innerWidth < 768 ? sidebarToggleRef.current :
      active instanceof HTMLElement && active.closest('[role="menu"]') ? settingsButtonRef.current :
      active instanceof HTMLElement ? active : null;
    if (window.innerWidth < 768) setSidebarOpen(false);
    if (kind === "skills") refreshSkills();
    setWorkspaceDialog(kind);
  }, [refreshSkills]);

  function restoreDialogFocus(event: Event) {
    event.preventDefault();
    const target = dialogReturnFocus.current;
    if (target?.isConnected && target !== document.body && target.getClientRects().length && !target.closest("[inert]")) {
      target.focus({ preventScroll: true });
    } else {
      (sidebarToggleRef.current ?? settingsButtonRef.current)?.focus({ preventScroll: true });
    }
  }

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => { setIsMobile(media.matches); setSidebarOpen(!media.matches); };
    sync();
    media.addEventListener("change", sync);
    const id = new URLSearchParams(window.location.search).get("c");
    if (id) void selectConversation(id);
    if (new URLSearchParams(window.location.search).get("settings") === "open") {
      openWorkspaceDialog("settings");
      setConversationUrl(id);
    }
    return () => { media.removeEventListener("change", sync); historyAbort.current?.abort(); listAbort.current?.abort(); };
  }, [selectConversation, openWorkspaceDialog]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.isComposing) return;
      // Leave nested confirmations and other dialogs in control of their focus.
      if (editDialogOpen || (document.querySelector('[role="dialog"][data-state="open"]') && !workspaceDialog && !(isMobile && sidebarOpen))) return;
      event.preventDefault();
      if (workspaceDialog === "search") setWorkspaceDialog(null);
      else if (!workspaceDialog) openWorkspaceDialog("search");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editDialogOpen, isMobile, sidebarOpen, workspaceDialog, openWorkspaceDialog]);

  useEffect(() => {
    const controller = new AbortController();
    listAbort.current?.abort(); listAbort.current = controller;
    setLoadingList(!listInitialized.current);
    setLoadingMore(false);
    const timer = window.setTimeout(async () => {
      try {
        const data = await getConversations(undefined, undefined, controller.signal);
        if (controller.signal.aborted) return;
        preserveSidebarScroll();
        setConversations((current) => mergeConversations(current, data.conversations));
        if (!listInitialized.current) setNextCursor(data.nextCursor);
        listInitialized.current = true;
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "读取历史失败");
      } finally { if (!controller.signal.aborted) setLoadingList(false); }
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [reload]);

  const onCareGenerated = useCallback((event: AgentCareEvent) => {
    setCareEvents((current) => [...current.filter((item) => item.id !== event.id), event]);
    refreshList();
  }, [refreshList]);

  function newConversation() {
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
    setDialog({ kind, conversation }); setEditDialogOpen(true); setTitle(conversation.title); setDialogError("");
    dialogReturnFocus.current = document.querySelector<HTMLElement>(`[data-conversation-id="${CSS.escape(conversation.id)}"] .history-more`);
  }

  const selected = conversations.find((conversation) => conversation.id === selectedId);
  const selectedCareEvents = useMemo(() => careEvents.filter((event) => event.conversationId === selectedId), [careEvents, selectedId]);
  let previousGroup = "";
  const sidebar = <aside className="chat-sidebar" aria-label="会话侧栏">
    <div className="sidebar-brand"><CowBrand /><button ref={sidebarCloseRef} className="icon-button" aria-label="收起侧栏" aria-expanded={sidebarOpen} onClick={() => toggleSidebar(false)}><PanelLeftClose size={19} /></button></div>
    <button className="new-chat-button" onClick={newConversation}><Plus size={19} /><span>开启新对话</span><span className="shortcut-hint">New</span></button>
    <button className="sidebar-search-button" aria-haspopup="dialog" aria-expanded={workspaceDialog === "search"} aria-keyshortcuts="Control+k Meta+k" onClick={() => openWorkspaceDialog("search")}><Search size={18} /><span>搜索父子对话</span><kbd className="search-shortcut">⌘ / Ctrl K</kbd></button>
    <div className="history-list" aria-busy={loadingList}>
      {loadingList && conversations.length === 0 ? <p className="sidebar-status"><LoaderCircle className="spinning" size={15} />读取对话中</p> : conversations.length === 0 ? <div className="history-empty"><MessageCircle size={22} /><p>第一段对话，从这里开始。</p></div> : conversations.map((conversation) => {
        const group = groupDate(conversation.updatedAtMs);
        const heading = group !== previousGroup ? group : null;
        previousGroup = group;
        return <div key={conversation.id}>{heading && <p className="history-group">{heading}</p>}
          <div className={`history-row ${selectedId === conversation.id ? "active" : ""}`} data-conversation-id={conversation.id}>
            <button className="history-select" onClick={() => void selectConversation(conversation.id)} aria-current={selectedId === conversation.id ? "page" : undefined} title={conversation.title}>
              <span>{conversation.title}</span>
              <small>{conversation.hasUnreadCareEvent && <span className="care-unread-dot" aria-label="有新的主动关怀" />}{conversation.lastMessage ?? conversation.relationship}</small>
            </button>
            <DropdownMenu><DropdownMenuTrigger asChild><button className="icon-button history-more" aria-label={`${conversation.title}的操作`}><MoreHorizontal size={17} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="cow-dropdown"><DropdownMenuItem onSelect={() => openDialog("rename", conversation)}><Pencil />重命名</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => openDialog("delete", conversation)}><Trash2 />删除对话</DropdownMenuItem></DropdownMenuContent>
            </DropdownMenu>
          </div></div>;
      })}
      {nextCursor && !loadingList && <button className="load-more" disabled={loadingMore} onClick={async () => {
        const controller = listAbort.current;
        try {
          setLoadingMore(true);
          const data = await getConversations(undefined, nextCursor, controller?.signal);
          if (controller?.signal.aborted) return;
          preserveSidebarScroll();
          setConversations((current) => {
            const updates = new Map(data.conversations.map((item) => [item.id, item]));
            return [...current.map((item) => updates.get(item.id) ?? item), ...data.conversations.filter((item) => !current.some((existing) => existing.id === item.id))];
          }); setNextCursor(data.nextCursor);
        } catch (error) { if (!controller?.signal.aborted) setError(error instanceof Error ? error.message : "加载失败"); }
        finally { if (!controller?.signal.aborted) setLoadingMore(false); }
      }}><ChevronDown size={15} />{loadingMore ? "正在加载" : "加载更多对话"}</button>}
    </div>
    <div className="sidebar-bottom">
      <a className="sidebar-blog" href="https://blog.cosmowalkers.top" target="_blank" rel="noreferrer"><BookOpen size={17} /><span>宇航编辑部</span><ArrowUpRight size={15} /></a>
      <div className="sidebar-account"><span className="account-avatar">爸</span><span className="account-name">我的父子模拟器<span>和周野慢慢聊</span></span>
        <DropdownMenu><DropdownMenuTrigger asChild><button className="icon-button" aria-label="账号与设置"><Settings2 size={18} /></button></DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="cow-dropdown" onCloseAutoFocus={(event) => { if (workspaceDialog) event.preventDefault(); }}><DropdownMenuItem onSelect={() => openWorkspaceDialog("settings")}><Settings2 />家庭设置与记忆</DropdownMenuItem><DropdownMenuItem disabled={busy} onSelect={() => {
            void logout().catch((error) => {
              setError(error instanceof Error ? error.message : "退出失败，请重试");
            });
          }}><LogOut />退出登录</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </aside>;

  return <div className={`chat-shell ${sidebarOpen ? "sidebar-is-open" : "sidebar-is-closed"}`}>
    <div className="desktop-sidebar" inert={!sidebarOpen}>{sidebar}</div>
    <Dialog open={sidebarOpen && isMobile} onOpenChange={setSidebarOpen}>
      <DialogContent className="mobile-sidebar-dialog" placement="left" showCloseButton={false} onCloseAutoFocus={(event) => { event.preventDefault(); if (!workspaceDialog) sidebarToggleRef.current?.focus({ preventScroll: true }); }}><DialogTitle className="sr-only">会话历史</DialogTitle><DialogDescription className="sr-only">新建、搜索与管理对话</DialogDescription>{sidebar}</DialogContent>
    </Dialog>
    <main className="chat-main" id="main-content">
      <header className="chat-header">
        <div>{(!sidebarOpen || isMobile) && <button ref={sidebarToggleRef} className="icon-button sidebar-open-button" aria-label="展开侧栏" aria-expanded={sidebarOpen} onClick={() => toggleSidebar(true)}><PanelLeftOpen size={20} /></button>}
          <span className="chat-header-title">周野 <span>/</span><span>{selected?.title ?? history?.conversation.title ?? "新父子对话"}</span></span></div>
        <div><button ref={settingsButtonRef} className="header-settings icon-button" aria-label="家庭设置与记忆" aria-haspopup="dialog" onClick={() => openWorkspaceDialog("settings")}><Settings2 size={17} /></button><ThemeToggle /></div>
      </header>
      {history && history.messages.length > 0 && <h1 className="sr-only">与周野聊天</h1>}
      {error && <div className="workspace-error error-notice" role="alert">{error}<button className="text-link" onClick={() => { setError(""); if (selectedId && loadingHistory === false && !history) void selectConversation(selectedId); else refreshList(); }}>重试</button></div>}
      {loadingHistory ? <div className="chat-loading" role="status"><LoaderCircle className="spinning" size={22} />正在读取对话</div> : historyFailed && selectedId ? <div className="chat-loading"><MessageCircle size={24} /><p>暂时无法打开这段对话。</p><button className="button button-secondary" onClick={() => void selectConversation(selectedId)}>重新读取对话</button><button className="text-link" onClick={newConversation}>开启新对话</button></div> :
        <ChatThread key={threadKey} history={history} careEvents={selectedCareEvents} visible={!workspaceDialog && !editDialogOpen && !(isMobile && sidebarOpen)} ensureConversation={ensureConversation} onBusyChange={setBusy} onUpdated={refreshListAndSkills} onOpenSkills={() => openWorkspaceDialog("skills")} />}
    </main>
    <SearchDialog open={workspaceDialog === "search"} onOpenChange={(open) => { if (!open) setWorkspaceDialog(null); }} busy={busy} selectedId={selectedId}
      onSelect={(id) => { if (!busy && id !== selectedId) void selectConversation(id); }} onCloseAutoFocus={restoreDialogFocus} />
    <SettingsDialog open={workspaceDialog === "settings"} onOpenChange={(open) => { if (!open) setWorkspaceDialog(null); }} onCloseAutoFocus={restoreDialogFocus} onUpdated={refreshList} onCareGenerated={onCareGenerated} />
    <Dialog open={workspaceDialog === "skills"} onOpenChange={(open) => { if (!open) setWorkspaceDialog(null); }}>
      <DialogContent className="workspace-dialog skills-dialog" overlayClassName="workspace-overlay" showCloseButton={false} onCloseAutoFocus={restoreDialogFocus}>
        <DialogTitle className="sr-only">技能与任务</DialogTitle>
        <DialogDescription className="sr-only">查看和管理当前可用的聊天技能与多轮任务</DialogDescription>
        <button className="skills-dialog-close icon-button" type="button" aria-label="关闭技能与任务" onClick={() => setWorkspaceDialog(null)}><X size={19} /></button>
        <SkillsPanel embedded open={workspaceDialog === "skills"} refreshToken={skillsRefreshToken} onClose={() => setWorkspaceDialog(null)} onUseSkill={(skill: SkillCatalogItem) => {
          window.dispatchEvent(new CustomEvent("cow:select-skill", {
            detail: { command: `/${skill.id} ` },
          }));
          setWorkspaceDialog(null);
        }} onContinueSession={(session) => {
          setWorkspaceDialog(null);
          if (session.conversationId !== selectedId) void selectConversation(session.conversationId);
          else requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("#chat-input")?.focus());
        }} />
      </DialogContent>
    </Dialog>
    <Dialog open={editDialogOpen} onOpenChange={(open) => { if (!mutationPending) setEditDialogOpen(open); }}>
      <DialogContent className="cow-dialog" onCloseAutoFocus={restoreDialogFocus}>
        <DialogTitle>{dialog?.kind === "rename" ? "重命名对话" : "删除这段对话？"}</DialogTitle>
        <DialogDescription>{dialog?.kind === "rename" ? "给这段父子对话起一个方便下次找到的名字。" : "这段父子对话和消息会被永久删除。家庭记忆会保留，你可以在设置中单独清除。"}</DialogDescription>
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
              setConversations((current) => current.filter((item) => item.id !== dialog.conversation.id));
              setCareEvents((current) => current.filter((item) => item.conversationId !== dialog.conversation.id));
              if (selectedId === dialog.conversation.id) newConversation();
            }
            refreshList(); setEditDialogOpen(false);
          } catch (error) { setDialogError(error instanceof Error ? error.message : "操作失败"); }
          finally { setMutationPending(false); }
        }}>
          {dialog?.kind === "rename" && <label className="field">对话名称<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} /></label>}
          {dialogError && <p className="error-notice" role="alert">{dialogError}</p>}
          <div className="dialog-actions"><button className="button button-secondary" type="button" disabled={mutationPending} onClick={() => setEditDialogOpen(false)}>取消</button><button className={`button ${dialog?.kind === "delete" ? "button-danger" : "button-primary"}`} type="submit" disabled={mutationPending || (dialog?.kind === "rename" && !title.trim())}>{mutationPending ? <LoaderCircle className="spinning" size={16} /> : dialog?.kind === "rename" ? <Check size={16} /> : <Trash2 size={16} />}{dialog?.kind === "rename" ? "保存名称" : "删除对话"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
