"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ChevronDown,
  Inbox,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import { InboxChat, type InboxMail } from "./_components/inbox-chat";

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

type Notice = { title: string; description: string };

function FeatureDialog({
  notice,
  onClose,
}: {
  notice: Notice | null;
  onClose: () => void;
}) {
  if (!notice) return null;

  return (
    <div
      aria-labelledby="feature-dialog-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/25 p-4 backdrop-blur-[2px] sm:items-center"
      onClick={onClose}
      role="dialog"
    >
      <div
        className="w-full max-w-sm rounded-3xl border border-white/80 bg-white p-6 shadow-[0_24px_80px_rgba(38,34,78,0.2)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-[#eeeaff] text-[#6556e8]">
            <Sparkles className="size-5" />
          </div>
          <button
            aria-label="关闭弹窗"
            className="flex size-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            onClick={onClose}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2
          className="mt-5 text-lg font-semibold tracking-tight text-slate-900"
          id="feature-dialog-title"
        >
          {notice.title}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          {notice.description}
        </p>
        <button
          className="mt-6 w-full rounded-xl bg-[#6556e8] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(101,86,232,0.2)] transition hover:bg-[#5748d5]"
          onClick={onClose}
          type="button"
        >
          知道了
        </button>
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
      description: "这个入口已经预留，相关能力会在后续版本中接入。",
    });

  const openMail = (mail: ListMail) => {
    setSelectedMail(mail);
    setMobileView("chat");
  };

  return (
    <WebDashboardGuard>
      <main className="min-h-[100dvh] px-3 text-slate-900 sm:px-5 lg:px-8">
        <header className="mx-auto flex h-[5.25rem] w-full max-w-[1480px] items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#6556e8,#927cf5)] text-white shadow-[0_10px_24px_rgba(101,86,232,0.28)]">
              <Sparkles className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold tracking-tight">Orbit</p>
              <p className="text-[11px] font-medium tracking-[0.14em] text-slate-400 uppercase">
                AI workspace
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="hidden items-center gap-2 rounded-full border border-white/80 bg-white/60 px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm backdrop-blur sm:flex">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              DeepSeek online
            </div>
            <button
              aria-label="打开设置"
              className="flex size-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white hover:text-slate-700"
              onClick={() => router.push("/settings")}
              title="设置"
              type="button"
            >
              <Settings2 className="size-4" />
            </button>
            <div className="flex size-9 items-center justify-center rounded-full bg-[#ebe6ff] text-xs font-bold text-[#6556e8]">
              C
            </div>
          </div>
        </header>

        <div className="mx-auto flex h-[calc(100dvh-5.25rem)] w-full max-w-[1480px] pb-3 sm:pb-5 lg:pb-8">
          <div className="flex min-h-0 w-full overflow-hidden rounded-2xl border border-white/80 bg-white/72 shadow-[0_20px_70px_rgba(73,63,126,0.1)] backdrop-blur-xl sm:rounded-[1.75rem]">
            <aside
              className={`${
                mobileView === "list" ? "flex" : "hidden"
              } w-full min-h-0 shrink-0 flex-col bg-white/60 lg:flex lg:w-[340px] lg:border-r lg:border-slate-200/70`}
            >
              <div className="border-b border-slate-200/70 px-5 py-5 sm:px-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Inbox className="size-4 text-[#6556e8]" />
                      <h1 className="text-lg font-semibold tracking-tight">
                        收件箱
                      </h1>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      让 AI 帮你把每封信处理得更从容
                    </p>
                  </div>
                  <button
                    aria-label="新建会话"
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#6556e8] text-white shadow-[0_7px_16px_rgba(101,86,232,0.25)] transition hover:bg-[#5748d5]"
                    onClick={() => showNotice("新建会话")}
                    title="新建会话"
                    type="button"
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <label className="mt-5 flex h-11 items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 text-slate-400 transition focus-within:border-[#bdb4f7] focus-within:ring-4 focus-within:ring-[#eeeaff]">
                  <Search className="size-4 shrink-0" />
                  <input
                    className="min-w-0 flex-1 bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索会话"
                    value={search}
                  />
                  <kbd className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-400 sm:block">
                    /
                  </kbd>
                </label>
                <div className="mt-5 flex items-center gap-1 text-xs font-medium">
                  {(["all", "unread"] as const).map((value) => (
                    <button
                      className={`rounded-lg px-3 py-1.5 transition ${
                        filter === value
                          ? "bg-[#eeeaff] text-[#6556e8]"
                          : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      }`}
                      key={value}
                      onClick={() => setFilter(value)}
                      type="button"
                    >
                      {value === "all" ? "全部" : "未读"}
                    </button>
                  ))}
                  <button
                    className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    onClick={() => showNotice("筛选")}
                    type="button"
                  >
                    筛选
                    <ChevronDown className="size-3" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4">
                <p className="mb-2 px-2 text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
                  最近会话
                </p>
                {filteredMails.map((mail, index) => {
                  const isSelected = selectedMail.id === mail.id;
                  return (
                    <button
                      className={`group mb-1.5 flex w-full gap-3 rounded-2xl p-3.5 text-left transition ${
                        isSelected
                          ? "bg-[#f0edff] shadow-[inset_3px_0_0_#6556e8]"
                          : "hover:bg-white/80"
                      }`}
                      key={mail.id}
                      onClick={() => openMail(mail)}
                      type="button"
                    >
                      <span
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                          index === 0
                            ? "bg-[#ded7ff] text-[#6556e8]"
                            : "bg-slate-100 text-slate-500"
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
                                ? "font-semibold text-slate-900"
                                : "font-medium text-slate-700"
                            }`}
                          >
                            {mail.subject}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {index === 0 ? "09:42" : index === 1 ? "昨天" : "周一"}
                          </span>
                        </span>
                        <span className="mt-1 block truncate text-xs text-slate-500">
                          {mail.sender}
                        </span>
                        <span className="mt-1.5 block truncate text-xs leading-5 text-slate-400">
                          {mail.teaser}
                        </span>
                      </span>
                      {mail.unread ? (
                        <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#6556e8]" />
                      ) : null}
                    </button>
                  );
                })}
                {filteredMails.length === 0 ? (
                  <p className="px-2 py-8 text-center text-xs text-slate-400">
                    没有找到相关会话
                  </p>
                ) : null}
              </div>

              <div className="border-t border-slate-200/70 p-4">
                <button
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-slate-500 transition hover:bg-white/80 hover:text-slate-800"
                  onClick={() => showNotice("已归档")}
                  type="button"
                >
                  <Archive className="size-4 text-slate-400" />
                  <span>已归档</span>
                  <span className="ml-auto text-xs text-slate-400">12</span>
                  <MoreHorizontal className="size-4 text-slate-300" />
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
