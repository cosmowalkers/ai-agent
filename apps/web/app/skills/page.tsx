"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowLeft, CircleCheck, Clock3, LoaderCircle, Pause, RotateCcw, X } from "lucide-react";
import type { SkillRunSummary, SkillSessionSummary, SkillSessionsResponse } from "@repo/contracts";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import { cancelSkillSession, getSkillSessions } from "@/api/skill/skill.api";
import { ThemeToggle } from "@/providers/theme-provider";

const stepLabels: Record<string, string> = {
  collect_goal: "确认目标",
  collect_horizon: "确认周期",
  collect_constraints: "收集现实约束",
  collect_success_criteria: "定义完成标准",
  build_plan: "形成阶段计划",
  cancelled: "已取消",
  expired: "已过期",
};

const statusLabels: Record<string, string> = {
  active: "进行中",
  waiting_user: "等待你的回答",
  completed: "已完成",
  cancelled: "已取消",
  expired: "已过期",
  failed: "执行失败",
};

const triggerLabels: Record<string, string> = {
  explicit: "手动启用",
  rule: "自动识别",
  session: "继续任务",
};

function formatTime(value: number | null) {
  return value ? new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(value) : "—";
}

function SessionCard({ session, onCancel }: {
  session: SkillSessionSummary;
  onCancel: (session: SkillSessionSummary) => void;
}) {
  const active = session.status === "active" || session.status === "waiting_user";
  return <article className={`skill-session-card ${active ? "is-active" : ""}`}>
    <div className="skill-session-card-top">
      <div className="skill-session-icon">{active ? <Clock3 size={18} /> : <CircleCheck size={18} />}</div>
      <div className="skill-session-copy">
        <span className="skill-session-kind">Workflow · {session.skillVersion}</span>
        <h2>{session.skillName}</h2>
      </div>
      <span className={`skill-session-status status-${session.status}`}>{statusLabels[session.status] ?? session.status}</span>
    </div>
    <div className="skill-session-step">
      <span>当前步骤</span>
      <strong>{stepLabels[session.currentStep] ?? session.currentStep}</strong>
    </div>
    {session.pendingQuestion && <div className="skill-session-question"><span>下一步会问</span><p>{session.pendingQuestion}</p></div>}
    <dl className="skill-session-meta">
      <div><dt>创建于</dt><dd>{formatTime(session.createdAtMs)}</dd></div>
      <div><dt>最近更新</dt><dd>{formatTime(session.updatedAtMs)}</dd></div>
      <div><dt>版本锁定</dt><dd>v{session.skillVersion}</dd></div>
    </dl>
    {active && <button className="button button-secondary skill-session-cancel" onClick={() => onCancel(session)}><X size={15} />取消这项规划</button>}
  </article>;
}

function RunList({ runs }: { runs: SkillRunSummary[] }) {
  return <div className="skill-run-list">
    {runs.length === 0 ? <p className="skills-empty-line">还没有 Workflow 运行记录。</p> : runs.map((run) => <div className="skill-run-row" key={run.id}>
      <span className={`skill-run-dot skill-run-${run.status}`} aria-hidden="true" />
      <div><strong>{run.skillId}</strong><span>{triggerLabels[run.trigger] ?? run.trigger} · {run.selectionReason}</span></div>
      <time>{formatTime(run.createdAtMs)}</time>
    </div>)}
  </div>;
}

function SkillsPageContent() {
  const [data, setData] = useState<SkillSessionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      setData(await getSkillSessions(false, signal));
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "读取 Workflow 任务失败");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  async function cancel(session: SkillSessionSummary) {
    if (pendingId) return;
    setPendingId(session.id);
    try {
      await cancelSkillSession(session.id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "取消任务失败");
    } finally {
      setPendingId(null);
    }
  }
  const active = data?.sessions.filter((session) => session.status === "active" || session.status === "waiting_user") ?? [];
  return <main className="skills-page">
    <header className="skills-header">
      <div className="skills-header-main"><a className="icon-button" href="/chat" aria-label="返回聊天"><ArrowLeft size={18} /></a><div><p className="skills-kicker">任务方法</p><h1>Workflow 任务</h1><p className="skills-lead">跨多轮对话保存任务进度，回答一次，推进一步。</p></div></div>
      <div className="skills-header-actions"><button className="icon-button" aria-label="刷新任务" onClick={() => { setLoading(true); void load(); }}><RotateCcw size={17} /></button><ThemeToggle /></div>
    </header>
    {error && <div className="error-notice skills-error" role="alert">{error}</div>}
    {loading ? <div className="chat-loading"><LoaderCircle className="spinning" size={22} />正在读取任务</div> : <div className="skills-content">
      <section className="skills-hero"><div className="skills-hero-mark"><Activity size={24} /></div><div><span>当前唯一的 Workflow</span><h2>长期目标规划</h2><p>从目标、周期、现实约束和完成标准开始，逐步形成一个真正可以执行的阶段计划。</p></div></section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>进行中的任务</span><h2>{active.length ? `${active.length} 项任务正在等待推进` : "暂时没有进行中的任务"}</h2></div><span className="skills-section-count">{active.length} active</span></div>
        {active.length ? <div className="skill-session-grid">{active.map((session) => <SessionCard key={session.id} session={session} onCancel={(item) => void cancel(item)} />)}</div> : <div className="skills-empty"><Pause size={20} /><p>下一次输入“帮我规划未来三个月的英语学习目标”，就会从这里开始。</p><span>普通的明天计划仍然会使用单轮 Prompt Skill。</span></div>}
      </section>
      <section className="skills-section skills-history"><div className="skills-section-heading"><div><span>运行记录</span><h2>每一步都可以追溯</h2></div><span className="skills-section-count">{data?.runs.length ?? 0} runs</span></div><RunList runs={data?.runs ?? []} /></section>
    </div>}
    {pendingId && <div className="skills-toast" role="status">正在取消任务…</div>}
  </main>;
}

export default function SkillsPage() {
  return <WebDashboardGuard><SkillsPageContent /></WebDashboardGuard>;
}
