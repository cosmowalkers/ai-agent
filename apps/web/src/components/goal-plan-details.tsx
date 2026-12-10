"use client";

import { getGoalPlanNextAction, type SkillSessionSummary } from "@repo/contracts";

const progressLabels = { pending: "未开始", in_progress: "进行中", done: "已完成", blocked: "受阻" } as const;

export function GoalPlanDetails({ session, disabled = false, confirming = false, onSend, onCompose }: {
  session: SkillSessionSummary;
  disabled?: boolean;
  confirming?: boolean;
  onSend?: (text: string) => void;
  onCompose?: (prefix: string) => void;
}) {
  const planning = session.planning;
  if (!planning) return null;
  const plan = planning.draft ?? planning.plan;
  const active = session.status === "active" || session.status === "waiting_user";
  const editable = active && Boolean(onSend);
  const tracking = session.currentStep === "track_progress";
  const facts = [
    ["目标", planning.goal], ["周期", planning.horizon],
    ["现实约束", planning.constraints], ["完成标准", planning.successCriteria],
  ] as const;
  const completed = planning.plan?.milestones.filter((milestone) => milestone.status === "done").length ?? 0;
  return <div className="goal-plan-details">
    <details className="goal-plan-facts">
      <summary>已收集信息（{facts.filter(([, value]) => value).length}/4）</summary>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "待补充"}</dd></div>)}</dl>
    </details>
    {planning.error && <p className="composer-popover-error" role="alert">{planning.error}</p>}
    {plan && <details className="goal-plan-document" key={`${plan.version}-${Boolean(planning.draft)}`} open={Boolean(planning.draft)}>
      <summary><strong>{planning.draft ? "草案待确认" : session.status === "completed" ? "目标已完成" : "已保存计划"} · v{plan.version}</strong><span>{planning.draft ? "尚未保存" : `${completed}/${plan.milestones.length} 个里程碑完成`}</span></summary>
      <div className="goal-plan-document-body">
        <h3>{plan.title}</h3><p>{plan.summary}</p>
        <ol className="goal-plan-milestones">{plan.milestones.map((milestone, index) => <li key={milestone.id}>
          <div className="goal-plan-milestone-heading"><strong>{milestone.title}</strong><span>{milestone.timeframe}</span></div>
          <ul>{milestone.actions.map((action) => <li key={action}>{action}</li>)}</ul>
          <p className="goal-plan-acceptance">验收：{milestone.successCriteria}</p>
          {editable && !planning.draft && tracking ? <label className="goal-plan-progress">进度<select aria-label={`${milestone.title}的进度`} value={milestone.status} disabled={disabled} onChange={(event) => onSend?.(`更新计划进度：第${index + 1}阶段 ${progressLabels[event.target.value as keyof typeof progressLabels]}`)}>
            {Object.entries(progressLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label> : <span className="goal-plan-milestone-status">{progressLabels[milestone.status]}</span>}
        </li>)}</ol>
        <p><strong>现在的第一步：</strong>{plan.nextAction}</p>
        <p><strong>复盘节奏：</strong>{plan.checkIn}</p>
        {plan.risks.length > 0 && <div><strong>风险应对</strong><ul>{plan.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></div>}
      </div>
    </details>}
    {planning.plan && !planning.draft && <p className="goal-plan-next-action">下一步：{session.status === "completed" ? "目标已完成，可回看计划与复盘记录。" : getGoalPlanNextAction(planning.plan) ?? "全部里程碑已完成，可以确认完成目标。"}</p>}
    {editable && <div className="goal-plan-actions">
      {planning.draft ? <>
        <button type="button" className="button button-secondary" disabled={disabled || confirming} aria-busy={confirming} onClick={() => onSend?.("确认保存这份计划")}>{confirming ? "正在保存计划…" : "确认保存计划"}</button>
        <button type="button" className="text-link" disabled={disabled} onClick={() => onCompose?.("修改计划：")}>修改草案</button>
        {planning.plan && <button type="button" className="text-link" disabled={disabled} onClick={() => onSend?.("放弃本次修改，保留原计划")}>保留原计划</button>}
      </> : <>
        {planning.error && <button type="button" className="button button-secondary" disabled={disabled} onClick={() => onSend?.("生成计划草案")}>重试生成草案</button>}
        {planning.plan && !tracking && <button type="button" className="text-link" disabled={disabled} onClick={() => onSend?.("放弃本次修改，保留原计划")}>保留原计划</button>}
        {planning.plan && tracking && <>
          <button type="button" className="text-link" disabled={disabled} onClick={() => onCompose?.("复盘：")}>记录复盘并调整</button>
          <button type="button" className="text-link" disabled={disabled} onClick={() => onCompose?.("修改计划：")}>调整计划</button>
          <button type="button" className="text-link" disabled={disabled || completed !== planning.plan.milestones.length} onClick={() => onSend?.("完成这项目标")}>完成目标</button>
        </>}
      </>}
    </div>}
    {planning.reviews.length > 0 && <details className="goal-plan-reviews"><summary>复盘记录（{planning.reviews.length}）</summary>
      {planning.reviews.map((review, index) => <p key={`${review.createdAtMs}-${index}`}><time>{new Date(review.createdAtMs).toLocaleDateString("zh-CN")}</time> {review.note}</p>)}
    </details>}
  </div>;
}
