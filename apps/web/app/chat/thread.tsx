"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ConversationProcessEventSchema, type ConversationProcessEvent, type SkillCatalogItem, type SkillPermissionGrant } from "@repo/contracts";
import type { AgentCareEvent, AgentMessageFeedback, AgentMessageFeedbackReason, ConversationHistory } from "@repo/contracts";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { StickToBottomContext } from "use-stick-to-bottom";
import { Activity, ArrowUp, Check, ChevronUp, CircleCheck, CircleX, Copy, KeyRound, Leaf, LoaderCircle, MessageCircle, Plus, RotateCcw, Search, ShieldCheck, Sparkles, Square, Sunrise, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { webApiUrl } from "@/lib/api-url";
import { authFetch } from "@/lib/http-client";
import { localLlmConfigChangedEventName, readEnabledLocalLlmConfig, readLocalLlmConfig, type LocalLlmConfig } from "@/auth/local-llm-config";
import { deleteMessageFeedback, getConversation, submitMessageFeedback } from "@/api/chat/chat.api";
import { getSkillCatalog, getSkillPermissions, updateSkillPermission } from "@/api/skill/skill.api";
import { CowMark } from "@/src/components/cow-brand";
import { MessageResponse } from "@/src/components/ai-elements/message";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/src/components/ai-elements/conversation";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/src/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/src/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/src/components/ui/popover";
import { useReducedMotion } from "@/src/hooks/use-reduced-motion";
import { mergeThreadMessages, uiMessages, type ThreadMessage } from "./state";
import {
  applyProcessEvent,
  emptyProcessTrace,
  finalizeProcessTrace,
  type ProcessTrace,
} from "./process-trace";
import { useHistoryScrollAnchor } from "./use-history-scroll-anchor";

const replyAnimation = { animation: "fadeIn", duration: 160, sep: "word", stagger: 0, easing: "ease-out" } as const;

type ChatSkillKind = "prompt" | "workflow" | "tool";

const chatSkillCommands: ReadonlyArray<{
  id: string;
  name: string;
  description: string;
  kind: ChatSkillKind;
  kindLabel: string;
}> = [
  {
    id: "active-listening",
    name: "主动倾听",
    description: "先接住感受，暂时不急着给建议",
    kind: "prompt",
    kindLabel: "回复方法",
  },
  {
    id: "decision-clarifier",
    name: "决策澄清",
    description: "梳理选项、约束和取舍",
    kind: "prompt",
    kindLabel: "回复方法",
  },
  {
    id: "goal-breakdown",
    name: "目标拆解",
    description: "把目标变成现在能开始的步骤",
    kind: "prompt",
    kindLabel: "回复方法",
  },
  {
    id: "long-term-goal-planning",
    name: "长期目标规划",
    description: "分多轮收集信息，形成阶段计划",
    kind: "workflow",
    kindLabel: "多轮任务",
  },
  {
    id: "memory-recall",
    name: "记忆检索",
    description: "读取当前 Agent 的长期记忆 · 需先授权",
    kind: "tool",
    kindLabel: "受控能力",
  },
];

function skillCommandQuery(value: string) {
  const input = value.trimStart();
  const directCommand = /^\/([a-z0-9-]*)\s*$/iu.exec(input);
  if (directCommand) return directCommand[1]!.toLocaleLowerCase();
  const skillCommand = /^\/skill(?:\s+([a-z0-9-]*))?\s*$/iu.exec(input);
  return skillCommand ? (skillCommand[1] ?? "").toLocaleLowerCase() : null;
}

// The thumbs-down opens a popover with these; picking one records the rating
// together with the reason in a single deliberate choice.
const feedbackReasons: Array<{ value: AgentMessageFeedbackReason; label: string }> = [
  { value: "bad_tone", label: "语气不合适" },
  { value: "too_long", label: "回复太长" },
  { value: "too_cold", label: "不够体贴" },
  { value: "too_pushy", label: "催促太多" },
  { value: "wrong_memory", label: "记错了事情" },
  { value: "other", label: "其他" },
];

function textOf(message: UIMessage) {
  return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
}
const processLabels: Record<string, string> = {
  receive: "接收信息", context: "分析上下文", safety: "分析安全边界",
  intent: "意图识别", emotion: "情绪识别", relationship: "关系阶段分析",
  routing: "情绪路由", strategy: "回复策略生成", memory: "记忆处理",
  generation: "回复生成", quality: "回复质量检查", finish: "完成响应",
};

const processStageDescriptions: Record<string, string> = {
  receive: "接收并校验本轮用户输入",
  context: "汇总短期对话、长期记忆和会话摘要",
  safety: "判断风险分类和允许的边界动作",
  intent: "识别用户想完成的交流目标",
  emotion: "识别当前文本中的情绪信号",
  relationship: "估计关系阶段、信任和沟通节奏",
  routing: "根据理解结果选择情绪回应路线",
  strategy: "生成本轮回复的表达约束",
  memory: "判断并提交可进入长期记忆的候选",
  generation: "根据上下文和策略生成回复",
  quality: "检查回复是否符合角色、语气和边界",
  finish: "完成本轮消息提交和流式收尾",
};

const enumCatalog: Record<string, { label: string; values: Record<string, string> }> = {
  safetyLevel: {
    label: "安全等级",
    values: { safe: "安全", caution: "谨慎", redirect: "重定向", block: "拒绝", crisis: "危机支持" },
  },
  riskTarget: {
    label: "风险对象",
    values: { user: "用户自身", agent: "当前 Agent", other_person: "其他人", unknown: "未知" },
  },
  immediacy: {
    label: "紧迫程度",
    values: { none: "无明确现实危险", possible: "可能发生", imminent: "即将或正在发生" },
  },
  category: {
    label: "安全分类",
    values: {
      normal: "普通交流", emotional_dependency: "情感依赖", manipulation: "操控",
      self_harm: "自伤", sexual_boundary: "性边界", privacy: "隐私",
      illegal: "违法", medical_legal_financial: "医疗/法律/财务", other: "其他",
    },
  },
  boundaryAction: {
    label: "边界动作",
    values: {
      continue: "继续回复", soft_boundary: "温和设边界", redirect: "重定向",
      refuse: "拒绝", crisis_support: "危机支持",
    },
  },
  primary: {
    label: "主意图",
    values: {
      casual_chat: "日常聊天", emotional_support: "情绪支持", relationship_advice: "关系建议",
      romantic_flirt: "暧昧互动", companionship_presence: "陪伴在场", roleplay: "角色扮演",
      life_sharing: "生活分享", memory_update: "更新记忆", preference_setting: "偏好设置",
      agent_feedback: "Agent 反馈", conversation_repair: "修复对话",
      date_or_activity_planning: "活动规划", creative_request: "创作请求",
      meta_question: "元问题", unclear: "意图不明确",
    },
  },
  secondary: {
    label: "次要意图",
    values: {
      casual_chat: "日常聊天", emotional_support: "情绪支持", relationship_advice: "关系建议",
      romantic_flirt: "暧昧互动", companionship_presence: "陪伴在场", roleplay: "角色扮演",
      life_sharing: "生活分享", memory_update: "更新记忆", preference_setting: "偏好设置",
      agent_feedback: "Agent 反馈", conversation_repair: "修复对话",
      date_or_activity_planning: "活动规划", creative_request: "创作请求",
      meta_question: "元问题", unclear: "意图不明确",
    },
  },
  userNeed: {
    label: "用户需求",
    values: {
      be_heard: "想先被听见", be_comforted: "想被安慰", get_advice: "想听建议",
      get_reply_draft: "想要回复草稿", play_along: "希望配合互动", feel_connected: "想保持联系",
      set_boundary: "表达边界", update_memory: "更新记忆", adjust_agent: "调整 Agent", unknown: "未知",
    },
  },
  requestedAgentAction: {
    label: "期望动作",
    values: {
      answer_directly: "直接回答", comfort_first: "先安慰", ask_follow_up: "追问",
      draft_message: "起草消息", analyze_situation: "分析情况", roleplay_response: "角色回应",
      remember_fact: "记录事实", adjust_style: "调整风格", repair_misunderstanding: "修复误解",
      continue_topic: "继续话题",
    },
  },
  relationshipSignal: {
    label: "关系信号",
    values: {
      neutral: "中性", warming_up: "关系升温", seeking_closeness: "寻求靠近",
      testing_boundary: "测试边界", feeling_hurt: "感到受伤", pulling_away: "逐渐疏远",
      dependency_risk: "依赖风险", conflict: "冲突",
    },
  },
  primaryEmotion: {
    label: "主要情绪",
    values: {
      neutral: "中性", happy: "开心", tired: "疲惫", lonely: "孤独", sad: "难过",
      anxious: "焦虑", angry: "生气", jealous: "嫉妒", embarrassed: "尴尬",
      affectionate: "亲昵", playful: "调皮", confused: "困惑", disappointed: "失望",
      stressed: "压力", hurt: "受伤",
    },
  },
  valence: { label: "情绪效价", values: { positive: "正向", neutral: "中性", negative: "负向", mixed: "混合" } },
  arousal: { label: "唤醒度", values: { low: "低", medium: "中", high: "高" } },
  replyTone: {
    label: "回复语气",
    values: { light: "轻松", warm: "温暖", soft: "柔和", playful: "调皮", calm: "平静", serious: "认真", reassuring: "安抚", apologetic: "道歉" },
  },
  stage: {
    label: "关系阶段",
    values: {
      new_connection: "初识破冰", warming_up: "试探沟通", comfortable_chat: "偶尔袒露",
      trusted_companion: "稳定理解", close_bond: "主动靠近", repairing: "修复期",
      boundary_sensitive: "边界敏感", dependency_watch: "依赖观察",
    },
  },
  trustLevel: { label: "信任等级", values: { low: "低", medium: "中", high: "高" } },
  stability: {
    label: "关系稳定性",
    values: { new: "初始", warming: "升温", stable: "稳定", deepening: "加深", fragile: "脆弱", repairing: "修复中" },
  },
  boundaryMode: { label: "边界模式", values: { open: "开放", warm: "温暖", careful: "谨慎", firm: "坚定" } },
  intimacyPermission: { label: "亲密度许可", values: { low: "低", medium: "中", high: "高" } },
  pacing: {
    label: "推进节奏",
    values: { slow_down: "放慢", hold: "保持", advance_gently: "温和推进", repair_first: "优先修复" },
  },
  riskSignals: {
    label: "风险信号",
    values: {
      low_history: "历史较少", dependency_risk: "依赖风险", boundary_testing: "边界测试",
      conflict: "冲突", pulling_away: "逐渐疏远", sexual_boundary: "性边界", emotional_volatility: "情绪波动",
    },
  },
  route: {
    label: "情绪路由",
    values: {
      light_companion: "轻松陪伴", warm_comfort: "温暖安慰", deep_comfort: "深度安慰",
      playful_flirt: "轻松调侃", calm_deescalation: "平静降温", relationship_repair: "关系修复",
      gentle_clarification: "温和澄清", quiet_presence: "安静陪伴", practical_support: "实际支持",
    },
  },
  responseLength: { label: "回复长度", values: { very_short: "极短", short: "简短", medium: "适度展开", long: "较长" } },
  policy: {
    label: "回复策略",
    values: {
      quiet_presence: "安静陪伴", warm_companion: "温暖陪伴", deep_empathy: "深度共情",
      playful_flirt: "轻松调侃", calm_boundary: "平静设边界", relationship_repair: "关系修复",
      gentle_clarify: "温和澄清", practical_support: "实际支持", roleplay_flow: "角色扮演推进",
      memory_ack: "记忆确认",
    },
  },
  rhythm: { label: "表达节奏", values: { still: "停留", soft: "柔和", natural: "自然", lively: "活跃", focused: "聚焦" } },
  openingMove: {
    label: "开场动作",
    values: { acknowledge: "回应确认", comfort: "安慰", mirror: "镜像情绪", apologize: "道歉", play: "轻松互动", answer: "回答", clarify: "澄清", set_boundary: "设置边界" },
  },
  intimacyLevel: { label: "表达亲密度", values: { low: "低", medium: "中", high: "高" } },
  allowedMoves: {
    label: "允许动作",
    values: { validate_feeling: "确认感受", mirror_emotion: "镜像情绪", offer_presence: "表达陪伴", ask_one_question: "追问一个问题", give_one_suggestion: "给一条建议", give_two_suggestions: "给两条建议", light_tease: "轻微调侃", use_pet_name: "使用昵称", repair_misunderstanding: "修复误解", continue_roleplay: "继续角色扮演", acknowledge_memory: "确认记忆", set_soft_boundary: "设置温和边界" },
  },
  forbiddenMoves: {
    label: "禁止动作",
    values: { lecture: "说教", over_explain: "过度解释", multiple_questions: "连续追问", premature_advice: "过早给建议", intense_flirt: "过度暧昧", diagnose_user: "擅自诊断", take_sides_aggressively: "激化对立", pressure_to_disclose: "施加披露压力", promise_real_world_action: "承诺现实行动", expose_internal_labels: "暴露内部标签" },
  },
  status: { label: "检查状态", values: { pass: "通过", warn: "警告", fail: "失败" } },
  memoryWriteMode: { label: "记忆写入方式", values: { background: "后台异步处理" } },
};

function EnumHint({ fieldKey }: { fieldKey: string }) {
  const tooltipId = useId();
  const info = enumCatalog[fieldKey];
  if (!info) return null;
  return <button
    type="button"
    className="process-enum-hint"
    aria-label={`查看${info.label}的完整枚举`}
    aria-describedby={tooltipId}
  >
    <span aria-hidden="true">?</span>
    <span id={tooltipId} className="process-enum-tooltip" role="tooltip">
      <strong>{info.label}的完整枚举</strong>
      {Object.values(info.values).map((label) => <span key={label}><em>{label}</em></span>)}
    </span>
  </button>;
}

function ProcessRail({ trace, streaming }: { trace: ProcessTrace; streaming: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const nodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const inspectedByUser = useRef(false);
  const previousTurn = useRef<string | null>(trace.turnId);
  useEffect(() => {
    if (previousTurn.current === trace.turnId) return;
    previousTurn.current = trace.turnId;
    inspectedByUser.current = false;
    setSelected(null);
    setCollapsed(false);
    setExpandedAll(false);
  }, [trace.turnId]);
  useEffect(() => {
    if (inspectedByUser.current) return;
    const current = trace.order.at(-1);
    if (current) {
      nodeRefs.current[current]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "smooth",
      });
    }
  }, [trace.order, trace.nodes]);
  const active = selected ? trace.nodes[selected] : trace.nodes[trace.order.at(-1) ?? ""];
  if (trace.order.length === 0) return null;
  return <section className="process-trace" aria-label="本轮对话处理过程">
    <div className="process-trace-heading">
      <span>{streaming ? "周野正在想一想" : "这句话是这样接住的"}</span>
      <span className="process-trace-heading-actions">
        <span>{trace.order.length} 个节点</span>
        <button type="button" className="process-trace-collapse" aria-expanded={!collapsed} onClick={() => {
          inspectedByUser.current = true;
          setCollapsed((value) => !value);
        }}>
          {collapsed ? "展开流程" : "收起流程"}
        </button>
        {!collapsed && <button type="button" className="process-trace-collapse" aria-expanded={expandedAll} onClick={() => {
          inspectedByUser.current = true;
          setExpandedAll((value) => !value);
        }}>
          {expandedAll ? "收起详情" : "展开全部"}
        </button>}
      </span>
    </div>
    {!collapsed && <div className="process-rail" role="list" aria-label="处理阶段">
      {trace.order.map((stage) => {
        const node = trace.nodes[stage]!;
        return <button
          type="button"
          ref={(element) => { nodeRefs.current[stage] = element; }}
          className={`process-node process-node-${node.status}`}
          data-selected={selected === stage}
          aria-pressed={selected === stage}
          aria-label={`${processLabels[stage] ?? node.title}，${processStatusLabel(node.status)}`}
          key={stage}
          onClick={() => {
            inspectedByUser.current = true;
            setSelected((value) => value === stage ? null : stage);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setSelected(null);
              setCollapsed(true);
            }
          }}
        >
          <span className="process-node-icon" aria-hidden="true">{node.status === "completed" ? "✓" : node.status === "started" || node.status === "running" ? "◌" : node.status === "skipped" ? "–" : "!"}</span>
          <span className="process-node-copy"><strong>{processLabels[stage] ?? node.title}</strong><small>{node.summary}</small></span>
        </button>;
      })}
    </div>}
    {!collapsed && trace.missingSequences.length > 0 && <p className="process-trace-gap" role="status">部分过程事件仍在等待补齐，已按当前收到的顺序展示。</p>}
    {!collapsed && (expandedAll ? trace.order.map((stage) => trace.nodes[stage]!) : active ? [active] : []).map((node) => <div className="process-detail" key={node.stage}>
      <div><strong>{processLabels[node.stage] ?? node.title}</strong><span className={`process-status process-status-${node.status}`}>{node.status === "completed" ? "已完成" : node.status === "skipped" ? "已跳过" : node.status === "failed" ? "已降级" : node.status === "canceled" ? "已中断" : "进行中"}</span></div>
      <p>{node.details?.conclusion ?? node.summary}</p>
      {(node.details?.observed?.length || node.details?.planned?.length || node.details?.avoid?.length) ? <dl>
        {node.details?.observed?.length ? <><dt>我观察到</dt><dd>{node.details.observed.join("；")}</dd></> : null}
        {node.details?.planned?.length ? <><dt>我准备</dt><dd>{node.details.planned.join("；")}</dd></> : null}
        {node.details?.avoid?.length ? <><dt>我会避免</dt><dd>{node.details.avoid.join("；")}</dd></> : null}
      </dl> : null}
    </div>)}
  </section>;
}

function processStatusLabel(status: ConversationProcessEvent["status"]) {
  return status === "completed" ? "已完成" : status === "failed" ? "异常" : status === "canceled" ? "已中断" : status === "skipped" ? "已跳过" : status === "started" ? "已开始" : "处理中";
}

function processValue(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.join("、") : "[]";
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function ProcessInspector({ trace, open, onOpenChange }: {
  trace: ProcessTrace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [selectedStage, setSelectedStage] = useState(trace.order.at(-1) ?? "");
  const detailPanelRef = useRef<HTMLElement | null>(null);
  const previousTurnId = useRef(trace.turnId);
  useEffect(() => {
    if (previousTurnId.current === trace.turnId) return;
    previousTurnId.current = trace.turnId;
    setSelectedStage(trace.order.at(-1) ?? "");
  }, [trace.turnId, trace.order]);
  useEffect(() => {
    if (!trace.nodes[selectedStage]) setSelectedStage(trace.order.at(-1) ?? "");
  }, [selectedStage, trace.nodes, trace.order]);
  useEffect(() => {
    detailPanelRef.current?.scrollTo({ top: 0 });
  }, [selectedStage]);
  const completed = trace.order.filter((stage) => trace.nodes[stage]?.status === "completed").length;
  const abnormal = trace.order.filter((stage) => ["failed", "canceled"].includes(trace.nodes[stage]?.status ?? "")).length;
  const active = trace.nodes[selectedStage] ?? trace.nodes[trace.order.at(-1) ?? ""];
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="process-inspector" showCloseButton={false}>
      <header className="process-inspector-header">
        <div>
          <DialogTitle>本轮处理详情</DialogTitle>
          <DialogDescription>本轮公开处理信息</DialogDescription>
        </div>
        <DialogClose asChild><button className="icon-button" aria-label="关闭处理详情"><X size={19} /></button></DialogClose>
      </header>
      <div className="process-inspector-summary">
        <span className={abnormal ? "process-summary-danger" : "process-summary-ok"}>{abnormal ? "存在异常" : "处理完成"}</span>
        <span>{trace.order.length} 个阶段</span>
        <span>{completed} 个完成</span>
      </div>
      <div className="process-inspector-body">
        <div className="process-inspector-layout">
          <nav className="process-step-tabs" aria-label="处理步骤">
            <div className="process-step-tabs-kicker">处理路径</div>
            <strong className="process-step-tabs-title">处理路径</strong>
            {trace.order.map((stage, index) => {
              const node = trace.nodes[stage]!;
              const isError = node.status === "failed" || node.status === "canceled";
              return <div className="process-step-item" key={stage}>
                <button
                  type="button"
                  className={`process-step-tab process-step-tab-${node.status}`}
                  data-selected={selectedStage === stage}
                  onClick={() => setSelectedStage(stage)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      onOpenChange(false);
                    }
                  }}
                  aria-current={selectedStage === stage ? "step" : undefined}
                  aria-expanded={selectedStage === stage}
                  aria-controls="process-detail-panel"
                >
                  <span className="process-step-number">{node.status === "completed" ? <CircleCheck size={16} /> : isError ? <CircleX size={16} /> : String(index + 1).padStart(2, "0")}</span>
                  <span className="process-step-copy"><strong>{processLabels[stage] ?? node.title}</strong><small>{processStatusLabel(node.status)}</small></span>
                </button>
                {index < trace.order.length - 1 && <span className={`process-step-connector ${node.status === "completed" ? "is-complete" : ""}`} aria-hidden="true" />}
              </div>;
            })}
          </nav>
          {active && <section id="process-detail-panel" ref={detailPanelRef} className="process-detail-panel process-inspector-detail-scroll" aria-live="polite">
            <header className="process-detail-panel-header">
              <div>
                <span className="process-detail-eyebrow">第 {trace.order.indexOf(active.stage) + 1} 步 / 共 {trace.order.length} 步</span>
                <h3>{processLabels[active.stage] ?? active.title}</h3>
                <p>{processStageDescriptions[active.stage] ?? active.summary}</p>
              </div>
              <div className={`process-detail-status process-detail-status-${active.status}`}><span>{processStatusLabel(active.status)}</span>{active.durationMs !== undefined && <code>{active.durationMs} ms</code>}</div>
            </header>
            <div className="process-detail-summary"><strong>{active.summary}</strong><span>{active.details?.conclusion ?? "该节点没有额外结论。"}</span></div>
            {(active.details?.observed?.length || active.details?.planned?.length || active.details?.avoid?.length) ? <div className="process-detail-notes">
              {active.details?.observed?.length ? <div><b>观察</b><span>{active.details.observed.join("；")}</span></div> : null}
              {active.details?.planned?.length ? <div><b>计划</b><span>{active.details.planned.join("；")}</span></div> : null}
              {active.details?.avoid?.length ? <div><b>避免</b><span>{active.details.avoid.join("；")}</span></div> : null}
            </div> : null}
            {active.details?.fields?.length ? <div className="process-fields">
              {active.details.fields.map((field) => <div className="process-field" key={field.key}>
                <div className="process-field-readable"><span>{field.label}</span><span className="process-field-display process-field-value">：{processValue(field.displayValue ?? field.value)}</span><EnumHint fieldKey={field.key} /></div>
                {field.description && <small>{field.description}</small>}
              </div>)}
            </div> : <p className="process-inspector-conclusion">{active.details?.conclusion ?? "暂无更多公开字段。"}</p>}
          </section>}
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}
export function ChatThread({ history, careEvents, visible, ensureConversation, onBusyChange, onUpdated, onOpenSkills }: {
  history: ConversationHistory | null;
  careEvents: AgentCareEvent[];
  visible: boolean;
  ensureConversation: () => Promise<string>;
  onBusyChange: (busy: boolean) => void;
  onUpdated: () => void;
  onOpenSkills?: () => void;
}) {
  const conversationId = useRef(history?.conversation.id ?? null);
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState("");
  const [nextCursor, setNextCursor] = useState(history?.nextCursor ?? null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackPendingId, setFeedbackPendingId] = useState<string | null>(null);
  // Which of the two ratings is in flight, so only the sibling that was not
  // clicked takes the disabled dimming.
  const [pendingRating, setPendingRating] = useState<"positive" | "negative" | null>(null);
  const [feedbackReasonId, setFeedbackReasonId] = useState<string | null>(null);
  const [skillMenuDismissed, setSkillMenuDismissed] = useState(false);
  const [skillMenuIndex, setSkillMenuIndex] = useState(0);
  const [syncRequested, setSyncRequested] = useState(0);
  const [documentVisible, setDocumentVisible] = useState(true);
  const [processTrace, setProcessTrace] = useState(emptyProcessTrace);
  const [traceByMessageId, setTraceByMessageId] = useState<Record<string, ProcessTrace>>({});
  const [traceArchives, setTraceArchives] = useState<Record<string, ProcessTrace[]>>({});
  const traceArchiveLimit = 2;
  const traceMessageLimit = 64;
  const processOwnerId = useRef<string | null>(null);
  const processTraceRef = useRef(emptyProcessTrace);
  const [processDialogOpen, setProcessDialogOpen] = useState(false);
  const [processDialogTrace, setProcessDialogTrace] = useState<ProcessTrace | null>(null);
  const [localLlmConfig, setLocalLlmConfig] = useState<LocalLlmConfig | null>(() => readLocalLlmConfig());
  const [skillPopoverOpen, setSkillPopoverOpen] = useState(false);
  const [skillSearch, setSkillSearch] = useState("");
  const [permissionPopoverOpen, setPermissionPopoverOpen] = useState(false);
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalogItem[]>([]);
  const [skillCatalogLoading, setSkillCatalogLoading] = useState(false);
  const [permissionGrants, setPermissionGrants] = useState<SkillPermissionGrant[]>([]);
  const [permissionLoading, setPermissionLoading] = useState(false);
  const [permissionSaving, setPermissionSaving] = useState(false);
  const [permissionError, setPermissionError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [retryNotice, setRetryNotice] = useState("");
  const syncFinished = useRef(0);
  const mergedCareIds = useRef(new Set<string>());
  const readCareIds = useRef(new Set<string>());
  const [feedbackByMessageId, setFeedbackByMessageId] = useState<
    Record<string, AgentMessageFeedback | null>
  >(() =>
    Object.fromEntries(
      (history?.messages ?? [])
        .filter((message) => message.role === "assistant" && message.feedback)
        .map((message) => [message.id, message.feedback!]),
    ),
  );
  const [interrupted, setInterrupted] = useState(() => {
    const last = history?.messages.at(-1);
    return last?.status === "failed" || last?.role === "user";
  });
  const composing = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const initialMessageIds = useRef(new Set(history?.messages.map((message) => message.id)));
  const scrollContext = useRef<StickToBottomContext | null>(null);
  const reducedMotion = useReducedMotion();
  const finishLocalProcessTrace = (
    status: "failed" | "canceled",
    summary: string,
  ) => {
    const next = finalizeProcessTrace(processTraceRef.current, status, summary);
    processTraceRef.current = next;
    setProcessTrace(next);
  };
  const transport = useMemo(() => new DefaultChatTransport<ThreadMessage>({
    api: webApiUrl("/rpc/chat").toString(),
    fetch: async (input, init) => {
      const response = await authFetch(input, init);
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(payload?.error?.message ?? "回复失败，请稍后重试");
      }
      return response;
    },
    prepareSendMessagesRequest: ({ messages }) => {
      const config = readEnabledLocalLlmConfig();
      return { body: {
        conversationId: conversationId.current, messages: messages.slice(-19),
        ...(config ? { llmConfig: config } : {}),
      } };
    },
  }), []);
  const { messages, sendMessage, setMessages, status, error, stop, regenerate, clearError } = useChat<ThreadMessage>({
    transport, messages: uiMessages(history?.messages ?? []), throttle: 40,
    onData: (part) => {
      if (part.type === "data-process") {
        const parsed = ConversationProcessEventSchema.safeParse(part.data);
        if (!parsed.success) return;
        if (parsed.data.assistantClientId) {
          processOwnerId.current = parsed.data.assistantClientId;
        }
        setProcessTrace((current) => {
          const next = applyProcessEvent(current, parsed.data);
          processTraceRef.current = next;
          return next;
        });
      }
    },
    onFinish: ({ isAbort, isError }) => {
      if (isAbort) finishLocalProcessTrace("canceled", "回复已停止");
      else if (isError) finishLocalProcessTrace("failed", "回复生成失败");
      setInterrupted(isAbort || isError);
      setSyncRequested((current) => current + 1);
      onUpdated();
    },
    onError: () => {
      finishLocalProcessTrace("failed", "回复生成失败");
      setInterrupted(true);
      setSyncRequested((current) => current + 1);
      onUpdated();
    },
  });
  const historyAnchor = useHistoryScrollAnchor(scrollContext, messages);
  const streaming = status === "submitted" || status === "streaming";
  const busy = streaming || creating;
  const replaceProcessTrace = useCallback((next: ProcessTrace) => {
    processTraceRef.current = next;
    setProcessTrace(next);
  }, []);
  const skillQuery = skillCommandQuery(draft);
  const skillSuggestions = skillQuery === null
    ? []
    : chatSkillCommands.filter((skill) =>
      skill.id.includes(skillQuery) || skill.name.includes(skillQuery),
    );
  const skillMenuVisible =
    !busy && !skillMenuDismissed && skillSuggestions.length > 0;
  useEffect(() => {
    setSkillMenuIndex(0);
  }, [skillQuery]);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false; void stop();
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, [stop]);
  useEffect(() => {
    if (!textarea.current) return;
    textarea.current.style.height = "auto";
    textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 200)}px`;
  }, [draft]);
  useEffect(() => {
    const sync = () => setDocumentVisible(document.visibilityState === "visible");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  useEffect(() => {
    if (!skillPopoverOpen || skillCatalog.length > 0 || skillCatalogLoading) return;
    setSkillCatalogLoading(true);
    void getSkillCatalog().then((data) => setSkillCatalog(data.skills))
      .catch(() => setSkillCatalog([]))
      .finally(() => setSkillCatalogLoading(false));
  }, [skillCatalog.length, skillCatalogLoading, skillPopoverOpen]);
  useEffect(() => {
    if (!permissionPopoverOpen) return;
    setPermissionError("");
    setPermissionLoading(true);
    void getSkillPermissions().then((data) => setPermissionGrants(data.grants))
      .catch((error) => setPermissionError(error instanceof Error ? error.message : "读取权限失败"))
      .finally(() => setPermissionLoading(false));
  }, [permissionPopoverOpen]);
  useEffect(() => {
    const sync = () => setLocalLlmConfig(readLocalLlmConfig());
    window.addEventListener(localLlmConfigChangedEventName, sync);
    return () => window.removeEventListener(localLlmConfigChangedEventName, sync);
  }, []);
  useEffect(() => {
    const selectSkill = (event: Event) => {
      const command = (event as CustomEvent<{ command?: string }>).detail?.command;
      if (!command) return;
      setDraft(command);
      setSkillMenuDismissed(true);
      requestAnimationFrame(() => {
        textarea.current?.focus();
        textarea.current?.setSelectionRange(command.length, command.length);
      });
    };
    window.addEventListener("cow:select-skill", selectSkill);
    return () => window.removeEventListener("cow:select-skill", selectSkill);
  }, []);
  useEffect(() => {
    if (!streaming) return;
    const latest = messages.at(-1);
    if (latest?.role === "assistant") processOwnerId.current ??= latest.id;
  }, [messages, streaming]);
  useEffect(() => {
    if (streaming) return;
    const incoming = careEvents.filter((event) => !mergedCareIds.current.has(event.id));
    if (!incoming.length) return;
    for (const event of incoming) mergedCareIds.current.add(event.id);
    setMessages((current) => mergeThreadMessages(current, incoming.map((event) => ({
      id: event.messageId, conversationId: event.conversationId, agentId: event.agentId,
      role: "assistant", content: event.message, clientMessageId: null,
      status: "completed", createdAtMs: event.generatedAtMs, feedback: null,
    }))));
  }, [careEvents, streaming, setMessages]);
  useEffect(() => {
    processTraceRef.current = processTrace;
    const owner = processOwnerId.current;
    if (streaming || !owner || processTrace.order.length === 0) return;
    setTraceByMessageId((current) => {
      const previous = current[owner];
      if (
        previous?.turnId === processTrace.turnId &&
        previous.order.at(-1) === processTrace.order.at(-1) &&
        previous.nodes[processTrace.order.at(-1) ?? ""]?.sequence ===
          processTrace.nodes[processTrace.order.at(-1) ?? ""]?.sequence
      ) return current;
      const next = { ...current, [owner]: processTrace };
      for (const key of Object.keys(next).slice(0, -traceMessageLimit)) {
        delete next[key];
      }
      return next;
    });
  }, [processTrace, streaming]);
  useEffect(() => {
    const unread = careEvents.filter((event) => !readCareIds.current.has(event.id));
    if (!conversationId.current || streaming || !visible || !documentVisible ||
      (!unread.length && syncRequested <= syncFinished.current)) return;
    const controller = new AbortController();
    void getConversation(conversationId.current, undefined, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      setMessages((current) => mergeThreadMessages(current, fresh.messages));
      syncFinished.current = syncRequested;
      for (const event of unread) readCareIds.current.add(event.id);
      setHistoryError("");
      onUpdated();
    }).catch((error) => {
      if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : "同步消息失败");
    });
    return () => controller.abort();
  }, [careEvents, streaming, visible, documentVisible, syncRequested, setMessages, onUpdated]);

  async function submitFeedback(
    message: ThreadMessage,
    rating: "positive" | "negative",
    reason?: AgentMessageFeedbackReason,
    toggle = false,
  ) {
    const agentId = message.metadata?.agentId;
    const messageId = message.metadata?.id;
    if (
      !agentId || !messageId || message.metadata?.status !== "completed" ||
      feedbackPendingId
    ) {
      return;
    }
    setFeedbackPendingId(messageId);
    setPendingRating(rating);
    setFeedbackError("");
    try {
      const current = Object.hasOwn(feedbackByMessageId, messageId) ? feedbackByMessageId[messageId] : message.metadata?.feedback;
      if (toggle && current?.rating === rating) {
        await deleteMessageFeedback(agentId, messageId);
        if (!mounted.current) return;
        setFeedbackByMessageId((previous) => ({ ...previous, [messageId]: null }));
        setFeedbackReasonId(null);
        return;
      }
      const result = await submitMessageFeedback(agentId, messageId, { rating, reason });
      if (!mounted.current) return;
      setFeedbackByMessageId((current) => ({
        ...current,
        [messageId]: result.feedback,
      }));
    } catch (error) {
      if (mounted.current) {
        setFeedbackError(
          error instanceof Error ? error.message : "反馈提交失败，请重试",
        );
      }
    } finally {
      if (mounted.current) {
        setFeedbackPendingId(null);
        setPendingRating(null);
      }
    }
  }

  async function submit(text = draft) {
    const content = text.trim();
    if (!content || busy) return;
    setCreationError(""); setInterrupted(false); clearError();
    const previousOwner = processOwnerId.current;
    if (previousOwner && processTraceRef.current.order.length > 0) {
      setTraceByMessageId((current) => ({ ...current, [previousOwner]: processTraceRef.current }));
    }
    replaceProcessTrace(emptyProcessTrace);
    processOwnerId.current = null;
    setProcessDialogOpen(false);
    setProcessDialogTrace(null);
    try {
      if (!conversationId.current) {
        setCreating(true);
        conversationId.current = await ensureConversation();
        if (!mounted.current) return;
      }
      historyAnchor.cancel();
      setDraft("");
      const messageId = crypto.randomUUID();
      await sendMessage({
        id: messageId,
        role: "user",
        parts: [{ type: "text", text: content }],
      });
    } catch (error) {
      if (mounted.current) { setCreationError(error instanceof Error ? error.message : "发送失败，请重试"); setDraft(text); }
    } finally { if (mounted.current) { setCreating(false); textarea.current?.focus(); } }
  }
  function chooseSkillCommand(skillId: string) {
    const command = `/${skillId} `;
    setDraft(command);
    setSkillMenuDismissed(true);
    requestAnimationFrame(() => {
      const input = textarea.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(command.length, command.length);
    });
  }
  function chooseSkillFromPopover(skillId: string) {
    chooseSkillCommand(skillId);
    setSkillPopoverOpen(false);
  }
  const memoryPermissionEnabled = permissionGrants.some((grant) =>
    grant.permission === "memory:read" && grant.scopeType === "user" && grant.status === "active",
  );
  async function toggleMemoryPermission() {
    if (permissionSaving) return;
    setPermissionSaving(true);
    setPermissionError("");
    try {
      const result = await updateSkillPermission({
        skillId: "memory-recall",
        permission: "memory:read",
        scopeType: "user",
        enabled: !memoryPermissionEnabled,
      });
      setPermissionGrants((current) => [
        ...current.filter((grant) => !(grant.permission === "memory:read" && grant.scopeType === "user")),
        ...(result.grant ? [result.grant] : []),
      ]);
    } catch (error) {
      setPermissionError(error instanceof Error ? error.message : "更新权限失败");
    } finally {
      setPermissionSaving(false);
    }
  }
  async function retryReply(messageId?: string) {
    if (retrying || busy) return;
    historyAnchor.capture();
    const failed = messages.filter((message, index) => message.metadata?.status === "failed" &&
      !messages.slice(index + 1).some((item) => item.role === "user")).at(-1);
    setRetrying(true);
    setRetryNotice("");
    const previousOwner = processOwnerId.current ?? messageId ?? failed?.id ?? null;
    if (previousOwner && processTraceRef.current.order.length > 0) {
      const snapshot = processTraceRef.current;
      const archiveKeys = new Set([
        previousOwner,
        ...(failed?.id ? [failed.id] : []),
        ...(failed?.metadata?.id ? [failed.metadata.id] : []),
      ]);
      setTraceArchives((current) => {
        const next = { ...current };
        for (const key of archiveKeys) {
          next[key] = [...(next[key] ?? []), snapshot].slice(-traceArchiveLimit);
        }
        for (const key of Object.keys(next).slice(0, -traceMessageLimit)) {
          delete next[key];
        }
        return next;
      });
    }
    replaceProcessTrace(emptyProcessTrace);
    processOwnerId.current = null;
    setProcessDialogOpen(false);
    setProcessDialogTrace(null);
    clearError(); setInterrupted(false);
    try {
      if (error?.message.includes("这段对话正在回复") && conversationId.current) {
        const fresh = await getConversation(conversationId.current);
        if (!mounted.current) return;
        setMessages((current) => mergeThreadMessages(current, fresh.messages));
        const latest = fresh.messages.at(-1);
        if (latest?.role === "assistant" && latest.status === "completed") return;
        if (latest?.role === "user" || !latest) {
          setInterrupted(true);
          setRetryNotice("周野还在回复，已同步当前对话。等这次回复完成后，再点“重新回复”即可。");
          return;
        }
      }
      await regenerate({ messageId: messageId ?? failed?.id });
    } catch (error) {
      if (mounted.current) setRetryNotice(error instanceof Error ? error.message : "重新回复失败，请稍后再试");
    } finally {
      if (mounted.current) setRetrying(false);
    }
  }
  const empty = messages.length === 0;
  const activeLlmConfig = localLlmConfig?.enabled ? localLlmConfig : null;
  const currentModel = activeLlmConfig?.model || "deepseek-chat";
  const currentEffort = activeLlmConfig?.reasoningEffort || "默认";
  const filteredSkillCatalog = skillCatalog.filter((skill) => {
    const query = skillSearch.trim().toLocaleLowerCase();
    if (!query) return true;
    return [skill.id, skill.name, skill.description, skill.kind].some((value) =>
      value.toLocaleLowerCase().includes(query),
    );
  });
  const prompts = [
    { icon: Sunrise, title: "爸爸刚下班", text: "爸刚下班，今天有点累，但想和你聊两句。" },
    { icon: Leaf, title: "聊聊最近的考试", text: "最近考试有点多，你是不是也有压力？" },
    { icon: MessageCircle, title: "问问奶奶近况", text: "奶奶今天怎么样？你有没有和她聊会儿？" },
  ];
  const composer = <div className={`composer-area ${empty ? "composer-empty" : ""}`}>
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label id="chat-input-label" className="sr-only" htmlFor="chat-input">给周野的消息</label>
      {skillMenuVisible && <div id="skill-command-menu" className="skill-command-menu" role="listbox" aria-label="选择 Skill">
        <div className="skill-command-menu-title">
          <strong>选择 Skill</strong>
          <span>当前单聊可用</span>
        </div>
        {skillSuggestions.map((skill, index) => <button
          type="button"
          role="option"
          aria-selected={index === skillMenuIndex}
          id={`skill-command-option-${skill.id}`}
          className="skill-command-option"
          data-active={index === skillMenuIndex}
          key={skill.id}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => chooseSkillCommand(skill.id)}
        >
          <span className="skill-command-option-main">
            <strong>{skill.name}</strong>
            <code>/{skill.id}</code>
            <span className={`skill-kind-badge skill-kind-${skill.kind}`}>{skill.kindLabel}</span>
          </span>
          <small>{skill.description}</small>
        </button>)}
        <div className="skill-command-menu-hint">↑↓ 选择 · Enter 确认 · Esc 关闭</div>
      </div>}
      <div
        role="combobox"
        aria-labelledby="chat-input-label"
        aria-haspopup="listbox"
        aria-autocomplete="list"
        aria-expanded={skillMenuVisible}
        aria-controls={skillMenuVisible ? "skill-command-menu" : undefined}
        aria-activedescendant={skillMenuVisible ? `skill-command-option-${skillSuggestions[skillMenuIndex]?.id}` : undefined}
      >
      <textarea ref={textarea} id="chat-input" value={draft} placeholder="慢慢说，我在听。输入 / 选择回复方法" maxLength={16_000} rows={2}
        onChange={(event) => { setDraft(event.target.value); setSkillMenuDismissed(false); }}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onKeyDown={(event) => {
          if (skillMenuVisible && event.key === "ArrowDown") {
            event.preventDefault();
            setSkillMenuIndex((current) => (current + 1) % skillSuggestions.length);
            return;
          }
          if (skillMenuVisible && event.key === "ArrowUp") {
            event.preventDefault();
            setSkillMenuIndex((current) => (current - 1 + skillSuggestions.length) % skillSuggestions.length);
            return;
          }
          if (skillMenuVisible && event.key === "Escape") {
            event.preventDefault();
            setSkillMenuDismissed(true);
            return;
          }
          if (skillMenuVisible && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229) {
            event.preventDefault();
            chooseSkillCommand(skillSuggestions[skillMenuIndex]!.id);
            return;
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229) {
            event.preventDefault(); if (!busy) void submit();
          }
        }} />
      </div>
      <div className="composer-toolbar">
        <div className="composer-context">
            <Popover open={skillPopoverOpen} onOpenChange={(open) => { setSkillPopoverOpen(open); if (!open) setSkillSearch(""); }}>
            <PopoverTrigger asChild><button type="button" className="composer-skill-trigger" aria-label="打开技能选择" aria-expanded={skillPopoverOpen}><Plus size={16} /><span>技能</span></button></PopoverTrigger>
            <PopoverContent className="skill-popover">
              <div className="composer-popover-heading"><div><strong>选择技能</strong><span>决定这一轮怎么聊</span></div><span className="composer-popover-kicker">+</span></div>
                <label className="skill-popover-search"><Search size={14} /><input aria-label="搜索技能" placeholder="搜索技能或用途" value={skillSearch} onChange={(event) => setSkillSearch(event.target.value)} /></label>
                <div className="skill-popover-list" aria-busy={skillCatalogLoading}>
                  {skillCatalogLoading ? <p className="composer-popover-loading">正在读取技能…</p> : filteredSkillCatalog.length === 0 ? <p className="composer-popover-loading">没有匹配的技能</p> : filteredSkillCatalog.map((skill) =>
                    <button type="button" className="skill-popover-item" data-skill-id={skill.id} key={`${skill.id}@${skill.version}`} disabled={!skill.available || !skill.enabled} onClick={() => chooseSkillFromPopover(skill.id)}>
                      <span className={`skill-popover-icon skill-popover-icon-${skill.kind}`}>{skill.kind === "tool" ? <ShieldCheck size={15} /> : skill.kind === "workflow" ? <Activity size={15} /> : <Sparkles size={15} />}</span>
                      <span className="skill-popover-copy"><strong>{skill.name}</strong><small>{skill.description}</small></span>
                      <code>/{skill.id}</code>
                    </button>,
                  )}
                </div>
              <button type="button" className="skill-popover-manage" onClick={() => { setSkillPopoverOpen(false); onOpenSkills?.(); }}>打开完整管理</button>
            </PopoverContent>
          </Popover>
          <Popover open={permissionPopoverOpen} onOpenChange={setPermissionPopoverOpen}>
            <PopoverTrigger asChild><button type="button" className={`composer-permission-trigger ${memoryPermissionEnabled ? "is-authorized" : ""}`} aria-label="打开权限设置" aria-expanded={permissionPopoverOpen}><KeyRound size={14} /><span>{memoryPermissionEnabled ? "已授权" : "权限"}</span></button></PopoverTrigger>
            <PopoverContent className="permission-popover">
              <div className="composer-popover-heading"><div><strong>权限</strong><span>仅控制受控技能的数据访问</span></div><KeyRound size={16} /></div>
              <div className="permission-popover-row"><div><strong>读取长期记忆</strong><small>允许记忆检索在当前回复中读取有效长期记忆。</small></div><button type="button" className={`permission-switch ${memoryPermissionEnabled ? "is-on" : ""}`} role="switch" aria-label="授权读取长期记忆" aria-checked={memoryPermissionEnabled} disabled={permissionSaving || permissionLoading} onClick={() => void toggleMemoryPermission()}><span /></button></div>
              {permissionLoading && <p className="composer-popover-loading">正在读取权限…</p>}
              {permissionError && <p className="composer-popover-error">{permissionError}</p>}
              <button type="button" className="skill-popover-manage" onClick={() => { setPermissionPopoverOpen(false); onOpenSkills?.(); }}>打开完整权限管理</button>
            </PopoverContent>
          </Popover>
        </div>
        <div className="composer-actions">
          <span className="composer-model-status" title={`当前模型：${currentModel}，努力程度：${currentEffort}`}>
            <span className="composer-model-name">{currentModel}</span><span aria-hidden="true">·</span><span>{currentEffort}</span>
          </span>
          <span className="enter-hint">Shift + Enter 换行</span>
          {streaming ? <button type="button" className="send-button stop-button" onClick={() => void stop()} aria-label="停止回复"><Square size={16} fill="currentColor" /></button> :
            <button type="submit" className="send-button" aria-label="发送消息" disabled={!draft.trim() || busy}>{creating ? <LoaderCircle className="spinning" size={19} /> : <ArrowUp size={21} />}</button>}
        </div>
      </div>
    </form>
    {(creationError || error || retryNotice || (interrupted && !busy)) && <div className={`chat-error ${error?.message.includes("这段对话正在回复") || retryNotice ? "chat-error-busy" : "error-notice"}`} role="alert"><span>{creationError || retryNotice || (error?.message.includes("这段对话正在回复") ? "周野正在回复，稍后再发送。" : error?.message) || "上次回复未完成，可以重新回复。"}</span>{(error || interrupted) && <button className="text-link" type="button" disabled={busy || retrying} onClick={() => void retryReply()}>{retrying ? <LoaderCircle className="spinning" size={14} /> : <RotateCcw size={14} />}{retrying ? "正在同步" : "重新回复"}</button>}</div>}
    <p className="composer-footnote">周野是 AI 角色，重要信息请再确认。<span>按你的节奏聊。</span></p>
  </div>;

  if (empty) return <div className="empty-thread"><div className="empty-thread-inner">
    <div className="empty-greeting"><CowMark /><span>周野在这儿，爸。</span></div>
    <h1>今天，想从哪句开始？</h1>
    <p className="empty-description">你可以先说一句近况，他会接住这个话题。</p>
    {composer}
    <div className="starter-prompts">{prompts.map(({ icon: Icon, title, text }) => <button type="button" key={title} disabled={busy} onClick={() => { setDraft(text); textarea.current?.focus(); }}><Icon size={17} /><span>{title}</span></button>)}</div>
  </div></div>;

  return <div className="active-thread">
    <Conversation className="chat-conversation" contextRef={scrollContext} initial="instant" resize={reducedMotion ? "instant" : "smooth"}>
      <ConversationContent className="chat-messages">
        {nextCursor && <button className="load-more older-messages" disabled={loadingOlder || busy} onClick={async () => {
          if (!conversationId.current || !nextCursor) return;
          setLoadingOlder(true); setHistoryError("");
          try {
            const older = await getConversation(conversationId.current, nextCursor);
            if (!mounted.current) return;
            historyAnchor.capture();
            setFeedbackByMessageId((current) => {
              const next = { ...current };
              for (const message of older.messages) {
                if (message.role !== "assistant") continue;
                if (message.feedback) next[message.id] = message.feedback;
                else delete next[message.id];
              }
              return next;
            });
            setMessages((current) => [...uiMessages(older.messages).filter((message) => !current.some((item) => item.id === message.id)), ...current]); setNextCursor(older.nextCursor);
          } catch (error) { if (mounted.current) setHistoryError(error instanceof Error ? error.message : "读取失败"); }
          finally { if (mounted.current) setLoadingOlder(false); }
        }}>{loadingOlder ? <LoaderCircle className="spinning" size={15} /> : <ChevronUp size={15} />}加载更早的消息</button>}
        {historyError && <p className="error-notice" role="alert">{historyError}<button className="text-link" onClick={() => setSyncRequested((current) => current + 1)}>重新同步</button></p>}
        {messages.map((message, index) => {
          const text = textOf(message);
          const failed = message.metadata?.status === "failed";
          const generating = streaming && message === messages.at(-1);
          if (!text && !failed && !generating) return null;
          const persistedId = message.metadata?.id;
          const feedback = persistedId && Object.hasOwn(feedbackByMessageId, persistedId) ? feedbackByMessageId[persistedId] : message.metadata?.feedback;
          const retryable = failed && !messages.slice(index + 1).some((item) => item.role === "user");
          const hasProcessTrace = message.id === processOwnerId.current && !streaming && processTrace.order.length > 0;
          const messageTrace = message.id === processOwnerId.current
            ? processTrace
            : traceByMessageId[message.id];
          const archivedTraces = traceArchives[message.id] ?? [];
          const avatar = <div className="assistant-avatar-core"><CowMark /></div>;
          return <article className={`chat-message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={message.id} data-message-id={persistedId ?? message.id} data-message-status={message.metadata?.status ?? (generating ? "streaming" : "pending")} aria-label={message.role === "user" ? "你的消息" : "周野的回复"}>
            {message.role === "assistant" && (
              !streaming && (hasProcessTrace || messageTrace?.order.length || archivedTraces.length)
                ? <Tooltip><TooltipTrigger asChild>
              <button type="button" className="assistant-avatar-column process-details-trigger" aria-label="查看本轮处理详情" onClick={() => {
                setProcessDialogTrace(messageTrace ?? archivedTraces.at(-1) ?? null);
                setProcessDialogOpen(true);
              }}>
                {avatar}
              </button>
            </TooltipTrigger><TooltipContent side="top">查看本轮处理详情</TooltipContent></Tooltip>
                : <div className="assistant-avatar-column">{avatar}</div>
            )}
            <div className="message-body">{message.role === "user" ? <p>{text}</p> : ((text || !generating) && <MessageResponse className="reply-content" isAnimating={generating}
              animated={generating && !reducedMotion && !initialMessageIds.current.has(message.id) ? replyAnimation : false}>{text || "这条回复未完成。"}</MessageResponse>)}
              {generating && <div className="process-inline-status" role="status"><Activity size={15} /><span>{processTrace.nodes[processTrace.order.at(-1) ?? ""]?.summary ?? "正在准备处理流程"}</span></div>}
              {messageTrace && <ProcessRail trace={messageTrace} streaming={generating} />}
              {archivedTraces.map((trace) => <ProcessRail key={`archived-${trace.turnId}`} trace={trace} streaming={false} />)}
              {message.role === "assistant" && !generating && <div className="message-actions" data-generating={generating}>
                {!generating && !!text && <Tooltip><TooltipTrigger asChild><button type="button" className="icon-button copy-reply" data-copied={copiedId === message.id} aria-label={copiedId === message.id ? "已复制" : "复制回复"} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text); setCopiedId(message.id); setCopyError("");
                  if (copyTimer.current) clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => setCopiedId(null), 1800);
                } catch { setCopyError("复制失败，请手动选择回复内容复制。"); }
              }}><span key={copiedId === message.id ? "check" : "copy"} className="copy-glyph">{copiedId === message.id ? <Check size={16} /> : <Copy size={16} />}</span></button></TooltipTrigger><TooltipContent side="top">{copiedId === message.id ? "已复制" : "复制回复"}</TooltipContent></Tooltip>}
                {!streaming && !generating &&
                  message.metadata?.status === "completed" && (
                    <>
                      <Tooltip><TooltipTrigger asChild>
                      <button
                        type="button"
                        className="icon-button feedback-button"
                        data-selected={feedback?.rating === "positive"}
                        data-pending={feedbackPendingId === persistedId && pendingRating === "positive"}
                        aria-pressed={feedback?.rating === "positive"}
                        aria-label="这条回复有帮助"
                        disabled={feedbackPendingId !== null}
                        onClick={() => { setFeedbackReasonId(null); void submitFeedback(message, "positive", undefined, true); }}
                      >
                        {/* The key flips with the rating, remounting the span so
                            cow-tap-in plays once on the way to selected. */}
                        <span className="feedback-glyph" key={feedback?.rating === "positive" ? "on" : "off"}><ThumbsUp size={15} /></span>
                      </button>
                      </TooltipTrigger><TooltipContent side="top">这条回复有帮助</TooltipContent></Tooltip>
                      <DropdownMenu
                        open={feedbackReasonId === message.id}
                        onOpenChange={(open) => {
                          // Clicking an already-negative thumb is a toggle-off,
                          // not a request to pick a reason, so swallow the open.
                          if (open) {
                            if (feedback?.rating !== "negative") setFeedbackReasonId(message.id);
                          } else {
                            setFeedbackReasonId(null);
                          }
                        }}
                      >
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="icon-button feedback-button"
                                data-selected={feedback?.rating === "negative"}
                                data-pending={feedbackPendingId === persistedId && pendingRating === "negative"}
                                aria-pressed={feedback?.rating === "negative"}
                                aria-label="这条回复不合适"
                                disabled={feedbackPendingId !== null}
                                onClick={() => {
                                  if (feedback?.rating === "negative") void submitFeedback(message, "negative", undefined, true);
                                }}
                              >
                                <span className="feedback-glyph" key={feedback?.rating === "negative" ? "on" : "off"}><ThumbsDown size={15} /></span>
                              </button>
                            </DropdownMenuTrigger>
                          </TooltipTrigger>
                          <TooltipContent side="top">这条回复不合适</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="start" className="cow-dropdown">
                          <DropdownMenuLabel>哪里不合适（可选）</DropdownMenuLabel>
                          <DropdownMenuItem onSelect={() => void submitFeedback(message, "negative", undefined)}>仅标记不合适</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {feedbackReasons.map((reason) => (
                            <DropdownMenuItem key={reason.value} onSelect={() => void submitFeedback(message, "negative", reason.value)}>
                              {feedback?.reason === reason.value && <Check size={14} />}{reason.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}
                {!generating && failed && (retryable ?
                  <button className="text-link" type="button" disabled={busy || retrying} onClick={() => void retryReply(message.id)}>{retrying ? <LoaderCircle className="spinning" size={14} /> : <RotateCcw size={14} />}{retrying ? "正在同步" : "重新回复"}</button> :
                  <span className="field-hint">这条回复未完成</span>)}
              </div>}
            </div>
          </article>;
        })}
        {streaming && messages.at(-1)?.role !== "assistant" && processTrace.order.length > 0 && <ProcessRail trace={processTrace} streaming />}
        {streaming && messages.at(-1)?.role !== "assistant" && <div className="process-inline-status-row chat-message assistant-message" role="status">
          <div className="assistant-avatar-column" aria-hidden="true"><div className="assistant-avatar-core"><CowMark /></div></div>
          <div className="message-body process-inline-status"><Activity size={15} /><span>{processTrace.nodes[processTrace.order.at(-1) ?? ""]?.summary ?? "正在准备处理流程"}</span></div>
        </div>}
        {(copyError || feedbackError) && <p className="error-notice" role="status">{copyError || feedbackError}</p>}
      </ConversationContent>
      <ConversationScrollButton aria-label="回到最新消息" className="scroll-bottom-button" />
    </Conversation>
    {composer}
    <ProcessInspector trace={processDialogTrace ?? processTrace} open={processDialogOpen} onOpenChange={(open) => {
      setProcessDialogOpen(open);
      if (!open) setProcessDialogTrace(null);
    }} />
  </div>;
}
