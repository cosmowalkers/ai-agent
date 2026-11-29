"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ChevronDown,
  CircleHelp,
  Inbox,
  LayoutDashboard,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import { InboxChat, type InboxMail } from "./_components/inbox-chat";
import { readLocalLlmConfig } from "@/auth/local-llm-config";

type ListMail = InboxMail & { id: string; unread: boolean };

const mails: ListMail[] = [
  {
    id: "meeting-tomorrow",
    subject: "Meeting Tomorrow",
    sender: "William Smith",
    senderEmail: "williamsmith@example.com",
    teaser:
      "Hi team, just a reminder that our meeting is scheduled for tomorrow.",
    unread: true,
  },
  {
    id: "project-update",
    subject: "Project Update",
    sender: "Emily Johnson",
    senderEmail: "emilyjohnson@example.com",
    teaser: "The latest project milestones are ready for your review.",
    unread: false,
  },
  {
    id: "weekend-plans",
    subject: "Weekend Plans",
    sender: "Michael Brown",
    senderEmail: "michaelbrown@example.com",
    teaser: "Are we still on for the hiking trip this weekend?",
    unread: false,
  },
];

type Notice = {
  title: string;
  description: string;
  action?: string;
};

function FeatureDialog({
  notice,
  onClose,
}: {
  notice: Notice | null;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!notice) return;

    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [notice, onClose]);

  if (!notice) return null;

  return (
    <div
      aria-describedby="feature-dialog-description"
      aria-labelledby="feature-dialog-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1f2329]/35 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
      role="dialog"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#e5e6e8] bg-white p-6 shadow-[0_18px_48px_rgba(31,35,41,0.18)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#e8f3ff] text-[#3370b8]">
            <CircleHelp className="size-5" />
          </div>
          <button
            aria-label="关闭弹窗"
            className="flex size-9 items-center justify-center rounded-lg text-[#8a919f] transition hover:bg-[#f2f3f5] hover:text-[#1f2329] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2
          className="mt-5 text-[18px] font-semibold tracking-tight text-[#1f2329]"
          id="feature-dialog-title"
        >
          {notice.title}
        </h2>
        <p
          className="mt-2 text-sm leading-6 text-[#646a73]"
          id="feature-dialog-description"
        >
          {notice.description}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          {notice.action ? (
            <button
              className="rounded-lg bg-[#3370b8] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#28609f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
              onClick={onClose}
              type="button"
            >
              {notice.action}
            </button>
          ) : null}
          <button
            className="rounded-lg border border-[#dfe1e5] bg-white px-4 py-2 text-sm font-medium text-[#646a73] transition hover:bg-[#f7f8fa] hover:text-[#1f2329] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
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

export default function Home() {
  const router = useRouter();
  const [selectedMail, setSelectedMail] = useState<ListMail>(mails[0]!);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [mobileView, setMobileView] = useState<"list" | "chat">("list");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [localLlmEnabled, setLocalLlmEnabled] = useState(false);

  useEffect(() => {
    setLocalLlmEnabled(Boolean(readLocalLlmConfig()?.enabled));
  }, []);

  const filteredMails = useMemo(
    () =>
      mails.filter((mail) => {
        const matchesFilter = filter === "all" || mail.unread;
        const matchesSearch = `${mail.subject} ${mail.sender} ${mail.teaser}`
          .toLowerCase()
          .includes(search.toLowerCase());
        return matchesFilter && matchesSearch;
      }),
    [filter, search],
  );

  const showNotice = (title: string) =>
    setNotice({
      title,
      description: "这个功能正在接入中，当前可以先继续使用已有的邮件对话能力。",
      action: "继续使用",
    });

  const openMail = (mail: ListMail) => {
    setSelectedMail(mail);
    setMobileView("chat");
  };

  return (
    <WebDashboardGuard>
      <main className="flex min-h-[100dvh] bg-[#f4f5f7] text-[#1f2329]">
        <aside className="hidden w-[220px] shrink-0 border-r border-[#e5e6e8] bg-[#fafbfc] lg:flex lg:flex-col">
          <div className="flex h-14 items-center gap-3 border-b border-[#e5e6e8] px-5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-[#3370b8] text-white">
              <Sparkles className="size-4" />
            </div>
            <span className="text-[17px] font-semibold tracking-tight">
              Orbit
            </span>
          </div>
          <nav className="flex-1 space-y-1 p-3">
            <p className="px-3 pb-2 pt-3 text-[11px] font-medium tracking-wide text-[#9aa1ac]">
              工作区
            </p>
            <button
              className="flex h-10 w-full items-center gap-3 rounded-lg bg-[#e8f3ff] px-3 text-sm font-medium text-[#28609f]"
              type="button"
            >
              <LayoutDashboard className="size-4" />
              工作台
            </button>
            <button
              className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#646a73] transition hover:bg-[#f0f2f5] hover:text-[#1f2329]"
              onClick={() => showNotice("我的任务")}
              type="button"
            >
              <Inbox className="size-4" />
              我的任务
              <span className="ml-auto text-xs text-[#9aa1ac]">3</span>
            </button>
            <button
              className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#646a73] transition hover:bg-[#f0f2f5] hover:text-[#1f2329]"
              onClick={() => showNotice("AI 专家")}
              type="button"
            >
              <Sparkles className="size-4" />
              AI 专家
            </button>
            <p className="px-3 pb-2 pt-7 text-[11px] font-medium tracking-wide text-[#9aa1ac]">
              其他
            </p>
            <button
              className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#646a73] transition hover:bg-[#f0f2f5] hover:text-[#1f2329]"
              onClick={() => router.push("/settings")}
              type="button"
            >
              <Settings2 className="size-4" />
              设置
            </button>
            <button
              className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#646a73] transition hover:bg-[#f0f2f5] hover:text-[#1f2329]"
              onClick={() => showNotice("帮助中心")}
              type="button"
            >
              <CircleHelp className="size-4" />
              帮助中心
            </button>
          </nav>
          <div className="border-t border-[#e5e6e8] p-3">
            <button
              className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition hover:bg-[#f0f2f5]"
              onClick={() => showNotice("个人资料")}
              type="button"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-[#dbeafe] text-xs font-semibold text-[#28609f]">
                C
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  个人账户
                </span>
                <span className="block truncate text-xs text-[#9aa1ac]">
                  普通成员
                </span>
              </span>
              <MoreHorizontal className="ml-auto size-4 text-[#9aa1ac]" />
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#e5e6e8] bg-white px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-8 items-center justify-center rounded-lg bg-[#3370b8] text-white lg:hidden">
                <Sparkles className="size-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">工作台</p>
                <p className="hidden text-xs text-[#9aa1ac] sm:block">
                  管理你的 AI 任务和邮件工作流
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-2 text-xs text-[#646a73] sm:flex">
                <span className="size-1.5 rounded-full bg-[#35a66f]" />
                {localLlmEnabled ? "自定义模型已启用" : "平台模型"}
              </span>
              <button
                aria-label="打开设置"
                className="flex size-9 items-center justify-center rounded-lg text-[#646a73] transition hover:bg-[#f0f2f5] hover:text-[#1f2329] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
                onClick={() => router.push("/settings")}
                title="设置"
                type="button"
              >
                <Settings2 className="size-4" />
              </button>
              <button
                aria-label="打开个人资料"
                className="flex size-8 items-center justify-center rounded-full bg-[#dbeafe] text-xs font-semibold text-[#28609f] transition hover:ring-2 hover:ring-[#3370b8]/30"
                onClick={() => showNotice("个人资料")}
                type="button"
              >
                C
              </button>
            </div>
          </header>

          <div className="flex min-h-0 flex-1">
            <aside
              className={`${
                mobileView === "list" ? "flex" : "hidden"
              } w-full min-h-0 shrink-0 flex-col border-r border-[#e5e6e8] bg-white lg:flex lg:w-[320px]`}
            >
              <div className="border-b border-[#e5e6e8] px-4 py-4 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h1 className="text-[16px] font-semibold tracking-tight">
                        最近任务
                      </h1>
                    </div>
                    <p className="mt-1 text-xs text-[#9aa1ac]">邮件处理任务</p>
                  </div>
                  <button
                    aria-label="新建任务"
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#3370b8] text-white transition hover:bg-[#28609f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3370b8]/30"
                    onClick={() => showNotice("新建任务")}
                    title="新建任务"
                    type="button"
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <label className="mt-4 flex h-10 items-center gap-2 rounded-lg border border-[#dfe1e5] bg-[#f7f8fa] px-3 text-[#9aa1ac] transition focus-within:border-[#3370b8] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#3370b8]/15">
                  <Search className="size-4 shrink-0" />
                  <input
                    aria-label="搜索任务"
                    className="min-w-0 flex-1 bg-transparent text-sm text-[#1f2329] outline-none placeholder:text-[#9aa1ac]"
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索任务"
                    value={search}
                  />
                  <kbd className="hidden rounded border border-[#dfe1e5] bg-white px-1.5 py-0.5 text-[10px] text-[#9aa1ac] sm:block">
                    /
                  </kbd>
                </label>
                <div className="mt-4 flex items-center gap-1 text-xs font-medium">
                  {(["all", "unread"] as const).map((value) => (
                    <button
                      aria-pressed={filter === value}
                      className={`rounded-md px-3 py-1.5 transition ${
                        filter === value
                          ? "bg-[#e8f3ff] text-[#28609f]"
                          : "text-[#9aa1ac] hover:bg-[#f2f3f5] hover:text-[#646a73]"
                      }`}
                      key={value}
                      onClick={() => setFilter(value)}
                      type="button"
                    >
                      {value === "all" ? "全部" : "未读"}
                    </button>
                  ))}
                  <button
                    className="ml-auto flex items-center gap-1 rounded-md px-2 py-1.5 text-[#9aa1ac] transition hover:bg-[#f2f3f5] hover:text-[#646a73]"
                    onClick={() => showNotice("筛选")}
                    type="button"
                  >
                    筛选
                    <ChevronDown className="size-3" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4">
                <p className="mb-2 px-2 text-[11px] font-medium text-[#9aa1ac]">
                  最近任务
                </p>
                {filteredMails.map((mail, index) => {
                  const isSelected = selectedMail.id === mail.id;
                  return (
                    <button
                      className={`group mb-1 flex w-full gap-3 rounded-lg p-3 text-left transition ${
                        isSelected
                          ? "bg-[#e8f3ff] shadow-[inset_3px_0_0_#3370b8]"
                          : "hover:bg-[#f7f8fa]"
                      }`}
                      key={mail.id}
                      onClick={() => openMail(mail)}
                      type="button"
                    >
                      <span
                        className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                          index === 0
                            ? "bg-[#dbeafe] text-[#28609f]"
                            : "bg-[#f0f2f5] text-[#646a73]"
                        }`}
                      >
                        {mail.sender
                          .split(" ")
                          .map((part) => part[0])
                          .join("")
                          .slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-sm ${
                              isSelected
                                ? "font-semibold text-[#1f2329]"
                                : "font-medium text-[#3d434c]"
                            }`}
                          >
                            {mail.subject}
                          </span>
                          <span className="shrink-0 text-[10px] text-[#9aa1ac]">
                            {index === 0
                              ? "09:42"
                              : index === 1
                                ? "昨天"
                                : "周一"}
                          </span>
                        </span>
                        <span className="mt-1 block truncate text-xs text-[#646a73]">
                          {mail.sender}
                        </span>
                        <span className="mt-1.5 block truncate text-xs leading-5 text-[#8a919f]">
                          {mail.teaser}
                        </span>
                      </span>
                      {mail.unread ? (
                        <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#3370b8]" />
                      ) : null}
                    </button>
                  );
                })}
                {filteredMails.length === 0 ? (
                  <p className="px-2 py-8 text-center text-xs text-[#9aa1ac]">
                    没有找到相关会话
                  </p>
                ) : null}
              </div>

              <div className="border-t border-[#e5e6e8] p-3">
                <button
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-[#646a73] transition hover:bg-[#f7f8fa] hover:text-[#1f2329]"
                  onClick={() => showNotice("已归档")}
                  type="button"
                >
                  <Archive className="size-4 text-[#8a919f]" />
                  <span>已归档</span>
                  <span className="ml-auto text-xs text-[#9aa1ac]">12</span>
                  <MoreHorizontal className="size-4 text-[#9aa1ac]" />
                </button>
              </div>
            </aside>
            <InboxChat
              key={selectedMail.id}
              mail={selectedMail}
              onBack={() => setMobileView("list")}
              onUnsupported={showNotice}
            />
          </div>
        </div>
      </main>
      <FeatureDialog notice={notice} onClose={() => setNotice(null)} />
    </WebDashboardGuard>
  );
}
