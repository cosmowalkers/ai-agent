"use client";

import { useState } from "react";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import { InboxChat, type InboxMail } from "./_components/inbox-chat";

const mails: InboxMail[] = [
  {
    subject: "Meeting Tomorrow",
    sender: "William Smith",
    senderEmail: "williamsmith@example.com",
    teaser:
      "Hi team, just a reminder that our meeting is scheduled for tomorrow.",
  },
  {
    subject: "Project Update",
    sender: "Emily Johnson",
    senderEmail: "emilyjohnson@example.com",
    teaser: "The latest project milestones are ready for your review.",
  },
  {
    subject: "Weekend Plans",
    sender: "Michael Brown",
    senderEmail: "michaelbrown@example.com",
    teaser: "Are we still on for the hiking trip this weekend?",
  },
];

export default function Home() {
  const [selectedMail, setSelectedMail] = useState<InboxMail>(mails[0]!);

  return (
    <WebDashboardGuard>
      <main className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              Inbox
            </p>
            <h1 className="text-xl font-semibold">AI 工作台</h1>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            DeepSeek
          </span>
        </header>

        <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 p-4">
          <div className="flex h-[calc(100dvh-6rem)] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:flex-row">
            <aside className="max-h-48 shrink-0 overflow-y-auto border-b border-slate-200 md:max-h-none md:w-80 md:border-r md:border-b-0">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-semibold">聊天列表</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {mails.length} 个会话
                </p>
              </div>
              <div className="p-2">
                {mails.map((mail) => (
                  <button
                    className={`mb-1 w-full rounded-xl p-3 text-left transition ${
                      selectedMail.subject === mail.subject
                        ? "bg-slate-100"
                        : "hover:bg-slate-50"
                    }`}
                    key={mail.subject}
                    onClick={() => setSelectedMail(mail)}
                    type="button"
                  >
                    <p className="truncate text-sm font-medium">
                      {mail.subject}
                    </p>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      {mail.sender}
                    </p>
                    <p className="mt-2 truncate text-xs text-slate-400">
                      {mail.teaser}
                    </p>
                  </button>
                ))}
              </div>
            </aside>
            <InboxChat key={selectedMail.subject} mail={selectedMail} />
          </div>
        </div>
      </main>
    </WebDashboardGuard>
  );
}
