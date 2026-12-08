"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowLeft, CircleCheck, Clock3, KeyRound, LoaderCircle, Pause, RotateCcw, ShieldCheck, Sparkles, Wrench, X } from "lucide-react";
import type { SkillCatalogItem, SkillPermissionGrant, SkillRunSummary, SkillSessionSummary, SkillSessionsResponse } from "@repo/contracts";
import { WebDashboardGuard } from "@/src/components/web-dashboard-guard";
import {
  cancelSkillSession,
  getSkillPermissions,
  getSkillCatalog,
  getSkillSessions,
  updateSkillPermission,
} from "@/api/skill/skill.api";
import { ThemeToggle } from "@/providers/theme-provider";
import { GoalPlanDetails } from "@/src/components/goal-plan-details";
import { skillStepLabels as stepLabels, skillNames as skillLabels, skillKindLabels as kindLabels, skillRunStatusLabels as runStatusLabels, skillUsageHints } from "@/lib/skill-presentation";

const statusLabels: Record<string, string> = {
  active: "进行中",
  waiting_user: "等待你的回答",
  completed: "已完成",
  cancelled: "已取消",
  expired: "已过期",
  failed: "执行失败",
};

const triggerLabels: Record<string, string> = {
  explicit: "手动启动任务",
  rule: "根据你的请求启动",
  session: "继续收集任务信息",
};

const scopeLabels = {
  single_chat: "单聊",
  group_chat: "群聊",
  background: "后台",
} as const;

function formatTime(value: number | null) {
  return value ? new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(value) : "—";
}

function SessionCard({ session, onCancel, onContinue }: {
  session: SkillSessionSummary;
  onCancel: (session: SkillSessionSummary) => void;
  onContinue?: (session: SkillSessionSummary) => void;
}) {
  const active = session.status === "active" || session.status === "waiting_user";
  return <article className={`skill-session-card ${active ? "is-active" : ""}`}>
    <div className="skill-session-card-top">
      <div className="skill-session-icon">{active ? <Clock3 size={18} /> : <CircleCheck size={18} />}</div>
      <div className="skill-session-copy">
        <span className="skill-session-kind">多轮任务 · {session.skillVersion}</span>
        <h2>{session.skillName}</h2>
      </div>
      <span className={`skill-session-status status-${session.status}`}>{statusLabels[session.status] ?? session.status}</span>
    </div>
    <div className="skill-session-step">
      <span>当前步骤</span>
      <strong>{stepLabels[session.currentStep] ?? session.currentStep}</strong>
    </div>
    {session.pendingQuestion && <div className="skill-session-question"><span>等待你回答</span><p>{session.pendingQuestion}</p></div>}
    <GoalPlanDetails session={session} />
    <dl className="skill-session-meta">
      <div><dt>创建于</dt><dd>{formatTime(session.createdAtMs)}</dd></div>
      <div><dt>最近更新</dt><dd>{formatTime(session.updatedAtMs)}</dd></div>
      <div><dt>版本锁定</dt><dd>v{session.skillVersion}</dd></div>
    </dl>
    {(active || session.planning?.plan) && <a className="button button-secondary skill-session-continue" href={`/chat?c=${encodeURIComponent(session.conversationId)}`} onClick={onContinue ? (event) => { event.preventDefault(); onContinue(session); } : undefined}>{active ? "回到对话继续回答" : "回到对话查看计划"}</a>}
    {active && <button className="button button-secondary skill-session-cancel" onClick={() => onCancel(session)}><X size={15} />取消这项规划</button>}
  </article>;
}

function RunList({ runs }: { runs: SkillRunSummary[] }) {
  return <div className="skill-run-list">
    {runs.length === 0 ? <p className="skills-empty-line">还没有技能运行记录。</p> : runs.map((run) => <div className="skill-run-row" key={run.id}>
      <span className={`skill-run-dot skill-run-${run.status}`} aria-hidden="true" />
      <div>
        <strong>{skillLabels[run.skillId] ?? "聊天技能"}</strong>
        <span>{kindLabels[run.skillKind]} · {triggerLabels[run.trigger] ?? "继续处理"} · {runStatusLabels[run.status] ?? "已记录"}</span>
      </div>
      <time>{formatTime(run.createdAtMs)}</time>
    </div>)}
  </div>;
}

function SkillCard({ skill, memoryEnabled, onUse }: {
  skill: SkillCatalogItem;
  memoryEnabled: boolean;
  onUse: (skill: SkillCatalogItem) => void;
}) {
  const requiresMemory = skill.permissionCodes.includes("memory:read");
  const icon = skill.kind === "tool" ? <Wrench size={17} /> : skill.kind === "workflow" ? <Clock3 size={17} /> : <Sparkles size={17} />;
  return <article className={`skill-catalog-card skill-catalog-${skill.kind}`} data-skill-id={skill.id}>
    <div className="skill-catalog-card-top">
      <div className="skill-catalog-icon">{icon}</div>
      <div className="skill-catalog-copy">
        <div className="skill-catalog-labels"><span>{kindLabels[skill.kind]}</span><code>v{skill.version}</code></div>
        <h3>{skill.name}</h3>
      </div>
      <span className={`skill-catalog-availability ${skill.available && skill.enabled ? "is-available" : ""}`}>{skill.available && skill.enabled ? "可使用" : "暂不可用"}</span>
    </div>
    <p className="skill-catalog-description">{skill.description}</p>
    <div className="skill-catalog-meta">
      <span>{skill.scopes.map((scope) => scopeLabels[scope]).join(" / ")}</span>
      {requiresMemory && <span className={memoryEnabled ? "is-authorized" : "is-locked"}>{memoryEnabled ? "已授权读取长期记忆" : "尚未授权读取长期记忆"}</span>}
    </div>
    {skill.triggerExamples[0] && <div className="skill-catalog-example"><span>怎么用</span><p>{skill.triggerExamples[0]}</p></div>}
    <p className="skill-catalog-usage">{skillUsageHints[skill.kind]}</p>
    <button className="button button-secondary skill-catalog-action" type="button" disabled={!skill.available || !skill.enabled} onClick={() => onUse(skill)}>
      {skill.kind === "workflow" ? "去聊天填写目标" : skill.kind === "tool" ? "去聊天检索记忆" : "去聊天使用"}
    </button>
  </article>;
}

const permissionLabels = {
  "memory:read": {
    skillId: "memory-recall",
    title: "读取长期记忆",
    description: "允许聊天和记忆检索读取当前 Agent 已保存的长期记忆。关闭后仍可使用当前对话和会话摘要；家庭记忆总开关也需要开启。",
  },
} as const;

function permissionEnabled(grants: SkillPermissionGrant[], permission: keyof typeof permissionLabels) {
  return grants.some((grant) =>
    grant.permission === permission &&
    grant.scopeType === "user" &&
    grant.status === "active",
  );
}

export function SkillsPanel({
  embedded = false,
  open = true,
  refreshToken = 0,
  onClose,
  onUseSkill,
  onContinueSession,
}: {
  embedded?: boolean;
  open?: boolean;
  refreshToken?: number;
  onClose?: () => void;
  onUseSkill?: (skill: SkillCatalogItem) => void;
  onContinueSession?: (session: SkillSessionSummary) => void;
}) {
  const [data, setData] = useState<SkillSessionsResponse | null>(null);
  const [catalog, setCatalog] = useState<SkillCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [grants, setGrants] = useState<SkillPermissionGrant[]>([]);
  const [controlledError, setControlledError] = useState("");
  const [controlledPending, setControlledPending] = useState(false);
  const [controlledLoading, setControlledLoading] = useState(true);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      setData(await getSkillSessions(false, signal));
      setCatalog((await getSkillCatalog()).skills);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "读取技能与任务失败");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, open, refreshToken]);
  const loadControlled = useCallback(async () => {
    setControlledLoading(true);
    try {
      const permissionData = await getSkillPermissions();
      setGrants(permissionData.grants);
    } finally {
      setControlledLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    void loadControlled().catch((cause) => {
      setControlledError(cause instanceof Error ? cause.message : "读取受控 Skill 状态失败");
    });
  }, [loadControlled, open, refreshToken]);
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
  async function togglePermission(permission: keyof typeof permissionLabels) {
    if (controlledPending || controlledLoading) return;
    setControlledPending(true);
    setControlledError("");
    try {
      const current = permissionEnabled(grants, permission);
      const result = await updateSkillPermission({
        skillId: permissionLabels[permission].skillId,
        permission,
        scopeType: "user",
        enabled: !current,
      });
      setGrants((previous) => {
        const without = previous.filter((grant) => !(grant.permission === permission && grant.scopeType === "user"));
        return result.grant ? [...without, result.grant] : without;
      });
    } catch (cause) {
      setControlledError(cause instanceof Error ? cause.message : "更新权限失败");
    } finally {
      setControlledPending(false);
    }
  }
  const active = data?.sessions.filter((session) => session.status === "active" || session.status === "waiting_user") ?? [];
  const archivedPlans = data?.sessions.filter((session) => session.planning?.plan && !["active", "waiting_user"].includes(session.status)) ?? [];
  const memoryEnabled = permissionEnabled(grants, "memory:read");
  const useSkill = (skill: SkillCatalogItem) => {
    if (onUseSkill) onUseSkill(skill);
    else window.location.assign(`/chat?skill=${encodeURIComponent(skill.id)}`);
  };
  return <main id="main-content" className={`skills-page ${embedded ? "skills-page-embedded" : ""}`}>
    <header className="skills-header">
      <div className="skills-header-main">{embedded ? <button className="icon-button" type="button" onClick={onClose} aria-label="关闭技能与任务"><X size={18} /></button> : <a className="icon-button" href="/chat" aria-label="返回聊天"><ArrowLeft size={18} /></a>}<div><p className="skills-kicker">技能与任务</p><h1>技能与任务</h1><p className="skills-lead">选择合适的聊天方法，或继续推进一个跨多轮对话的任务。</p></div></div>
      <div className="skills-header-actions"><button className="icon-button" aria-label="刷新任务" onClick={() => { setLoading(true); void load(); setControlledError(""); void loadControlled().catch((cause) => setControlledError(cause instanceof Error ? cause.message : "读取权限失败")); }}><RotateCcw size={17} /></button><ThemeToggle /></div>
    </header>
    {error && <div className="error-notice skills-error" role="alert">{error}</div>}
    {controlledError && <div className="error-notice skills-error-inline" role="alert">{controlledError}<button className="text-link" disabled={controlledPending} onClick={() => { setControlledError(""); void loadControlled().catch((cause) => setControlledError(cause instanceof Error ? cause.message : "读取受控能力状态失败")); }}>重新读取</button></div>}
    {loading ? <div className="chat-loading"><LoaderCircle className="spinning" size={22} />正在读取任务</div> : <div className="skills-content">
      <section className="skills-hero"><div className="skills-hero-mark"><Activity size={24} /></div><div><h2>回复方法、分步任务和记忆查询，各有不同用法</h2><p>回复方法只影响这一轮；长期目标规划会补齐信息，经你确认后保存计划，并持续记录进度和复盘；记忆检索会在授权后查询已保存的信息。选择技能后，还需要发送消息才能执行。</p></div></section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>可用技能</span><h2>这一轮聊天可以使用的方法</h2></div><span className="skills-section-count">{catalog.length} 项技能</span></div>
        <div className="skill-catalog-grid">{catalog.map((skill) => <SkillCard key={`${skill.id}@${skill.version}`} skill={skill} memoryEnabled={memoryEnabled} onUse={useSkill} />)}</div>
      </section>
      {archivedPlans.length > 0 && <section className="skills-section"><div className="skills-section-heading"><h2>已保存的历史计划</h2></div><div className="skill-session-grid">{archivedPlans.map((session) => <SessionCard key={session.id} session={session} onCancel={(item) => void cancel(item)} onContinue={onContinueSession} />)}</div></section>}
      <section className="skills-section"><div className="skills-section-heading"><div><span>进行中的任务</span><h2>{active.length ? `${active.length} 项任务正在等待推进` : "暂时没有进行中的任务"}</h2></div><span className="skills-section-count">{active.length} 项进行中</span></div>
        {active.length ? <div className="skill-session-grid">{active.map((session) => <SessionCard key={session.id} session={session} onContinue={onContinueSession} onCancel={(item) => void cancel(item)} />)}</div> : <div className="skills-empty"><Pause size={20} /><p>发送“帮我规划未来三个月的英语学习目标”即可启动任务。</p><span>可以一次写全周期、现实约束和完成标准；确认草案后保存计划，再更新里程碑和复盘。</span></div>}
      </section>
      <section className="skills-section skills-history"><div className="skills-section-heading"><div><span>运行记录</span><h2>每一步都可以追溯</h2></div><span className="skills-section-count">{data?.runs.length ?? 0} 条记录</span></div><RunList runs={data?.runs ?? []} /></section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>权限与受控能力</span><h2>需要读取长期记忆时单独授权</h2></div><span className="skills-section-count">受控能力</span></div>
        <div className="controlled-grid">
          {(Object.keys(permissionLabels) as Array<keyof typeof permissionLabels>).map((permission) => {
            const item = permissionLabels[permission];
            const enabled = permissionEnabled(grants, permission);
            return <div className="controlled-card" key={permission}>
              <div className="controlled-card-icon"><KeyRound size={18} /></div>
              <div className="controlled-card-copy"><strong>{item.title}</strong><p>{item.description}</p><code>{permission}</code></div>
              <button className={`permission-switch ${enabled ? "is-on" : ""}`} role="switch" aria-label={`授权${item.title}`} aria-checked={enabled} disabled={controlledPending || controlledLoading || Boolean(controlledError)} onClick={() => void togglePermission(permission)}><span /></button>
            </div>;
          })}
        </div>
      </section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>后台任务</span><h2>目标复盘提醒</h2></div><span className="skills-section-count">后续开放</span></div>
        <div className="skills-empty"><Pause size={20} /><p>后台定时提醒暂未开放。</p><span>当前先完成受控记忆检索；定时任务、Cron 和主动消息会在后续阶段重新启用。</span></div>
      </section>
    </div>}
    {pendingId && <div className="skills-toast" role="status">正在取消任务…</div>}
  </main>;
}

export default function SkillsPage() {
  return <WebDashboardGuard><SkillsPanel /></WebDashboardGuard>;
}
