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
  explicit: "手动启动任务",
  rule: "根据你的请求启动",
  session: "继续收集任务信息",
};

const skillLabels: Record<string, string> = {
  "long-term-goal-planning": "长期目标规划",
};

const runStatusLabels: Record<string, string> = {
  selected: "已选定",
  running: "正在处理",
  waiting_user: "等待你的回答",
  completed: "这一轮已完成",
  skipped: "本轮未执行",
  cancelled: "已取消",
  expired: "已过期",
  failed: "执行失败",
};

const kindLabels = {
  prompt: "回复方法",
  workflow: "多轮任务",
  tool: "受控能力",
  background: "后台能力",
} as const;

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

function SessionCard({ session, onCancel }: {
  session: SkillSessionSummary;
  onCancel: (session: SkillSessionSummary) => void;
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
    {runs.length === 0 ? <p className="skills-empty-line">还没有多轮任务运行记录。</p> : runs.map((run) => <div className="skill-run-row" key={run.id}>
      <span className={`skill-run-dot skill-run-${run.status}`} aria-hidden="true" />
      <div>
        <strong>{skillLabels[run.skillId] ?? "多轮任务"}</strong>
        <span>{triggerLabels[run.trigger] ?? "继续处理"} · {runStatusLabels[run.status] ?? "已记录"}</span>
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
      {requiresMemory && <span className={memoryEnabled ? "is-authorized" : "is-locked"}>{memoryEnabled ? "需要长期记忆授权" : "需要开启长期记忆"}</span>}
    </div>
    {skill.triggerExamples[0] && <div className="skill-catalog-example"><span>怎么用</span><p>{skill.triggerExamples[0]}</p></div>}
    <button className="button button-secondary skill-catalog-action" type="button" disabled={!skill.available || !skill.enabled} onClick={() => onUse(skill)}>
      {skill.kind === "workflow" ? "开始这项任务" : skill.kind === "tool" ? "插入使用命令" : "插入聊天命令"}
    </button>
  </article>;
}

const permissionLabels = {
  "memory:read": {
    skillId: "memory-recall",
    title: "读取长期记忆",
    description: "允许记忆检索读取当前 Agent 的有效长期记忆，只用于当前回复。",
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
}: {
  embedded?: boolean;
  open?: boolean;
  refreshToken?: number;
  onClose?: () => void;
  onUseSkill?: (skill: SkillCatalogItem) => void;
}) {
  const [data, setData] = useState<SkillSessionsResponse | null>(null);
  const [catalog, setCatalog] = useState<SkillCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [grants, setGrants] = useState<SkillPermissionGrant[]>([]);
  const [controlledError, setControlledError] = useState("");
  const [controlledPending, setControlledPending] = useState(false);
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
    const permissionData = await getSkillPermissions();
    setGrants(permissionData.grants);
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
    if (controlledPending) return;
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
  const memoryEnabled = permissionEnabled(grants, "memory:read");
  const useSkill = (skill: SkillCatalogItem) => onUseSkill?.(skill);
  return <main id="main-content" className={`skills-page ${embedded ? "skills-page-embedded" : ""}`}>
    <header className="skills-header">
      <div className="skills-header-main">{embedded ? <button className="icon-button" type="button" onClick={onClose} aria-label="关闭技能与任务"><X size={18} /></button> : <a className="icon-button" href="/chat" aria-label="返回聊天"><ArrowLeft size={18} /></a>}<div><p className="skills-kicker">技能与任务</p><h1>技能与任务</h1><p className="skills-lead">选择合适的聊天方法，或继续推进一个跨多轮对话的任务。</p></div></div>
      <div className="skills-header-actions"><button className="icon-button" aria-label="刷新任务" onClick={() => { setLoading(true); void load(); }}><RotateCcw size={17} /></button><ThemeToggle /></div>
    </header>
    {error && <div className="error-notice skills-error" role="alert">{error}</div>}
    {controlledError && <div className="error-notice skills-error-inline" role="alert">{controlledError}<button className="text-link" disabled={controlledPending} onClick={() => { setControlledError(""); void loadControlled().catch((cause) => setControlledError(cause instanceof Error ? cause.message : "读取受控能力状态失败")); }}>重新读取</button></div>}
    {loading ? <div className="chat-loading"><LoaderCircle className="spinning" size={22} />正在读取任务</div> : <div className="skills-content">
      <section className="skills-hero"><div className="skills-hero-mark"><Activity size={24} /></div><div><span>先理解这两个概念</span><h2>技能负责这一轮怎么聊，任务负责跨多轮推进</h2><p>主动倾听、决策澄清和记忆检索是技能；长期目标规划启动后，才会变成可以继续、取消和完成的任务。</p></div></section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>可用技能</span><h2>这一轮聊天可以使用的方法</h2></div><span className="skills-section-count">{catalog.length} 项技能</span></div>
        <div className="skill-catalog-grid">{catalog.map((skill) => <SkillCard key={`${skill.id}@${skill.version}`} skill={skill} memoryEnabled={memoryEnabled} onUse={useSkill} />)}</div>
      </section>
      <section className="skills-section"><div className="skills-section-heading"><div><span>进行中的任务</span><h2>{active.length ? `${active.length} 项任务正在等待推进` : "暂时没有进行中的任务"}</h2></div><span className="skills-section-count">{active.length} 项进行中</span></div>
        {active.length ? <div className="skill-session-grid">{active.map((session) => <SessionCard key={session.id} session={session} onCancel={(item) => void cancel(item)} />)}</div> : <div className="skills-empty"><Pause size={20} /><p>下一次输入“帮我规划未来三个月的英语学习目标”，就会从这里开始。</p><span>普通的明天计划仍然会使用单轮回复方法。</span></div>}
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
              <button className={`permission-switch ${enabled ? "is-on" : ""}`} role="switch" aria-label={`授权${item.title}`} aria-checked={enabled} disabled={controlledPending} onClick={() => void togglePermission(permission)}><span /></button>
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
