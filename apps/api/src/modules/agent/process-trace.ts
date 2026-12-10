import type {
  ConversationProcessDetails,
  ConversationProcessEvent,
  ConversationProcessFieldKey,
  ConversationProcessStage,
  ConversationProcessStatus,
} from "@repo/contracts";
import {
  ConversationProcessEnumValues,
  ConversationProcessEventSchema,
} from "@repo/contracts";
import type { UIMessage } from "ai";

export type AgentUIMessage = UIMessage<unknown, {
  process: ConversationProcessEvent;
}>;

export type ProcessField = NonNullable<ConversationProcessDetails["fields"]>[number];

type ProcessWriter = {
  write: (part: {
    type: "data-process";
    id?: string;
    data: ConversationProcessEvent;
    transient?: boolean;
  }) => void;
};

const titles: Record<ConversationProcessStage, string> = {
  receive: "接收信息",
  context: "分析上下文",
  safety: "分析安全边界",
  intent: "意图识别",
  emotion: "情绪识别",
  relationship: "关系阶段分析",
  routing: "情绪路由",
  strategy: "回复策略生成",
  skill: "Skill 选择与执行",
  memory: "记忆处理",
  generation: "回复生成",
  quality: "回复质量检查",
  finish: "完成响应",
};

const publicLabels: Record<string, string> = {
  not_applicable: "不适用",
  prompt: "回复方法",
  workflow: "多轮任务",
  tool: "受控能力",
  explicit: "用户指令",
  rule: "自动匹配",
  session: "继续任务",
  not_selected: "未命中能力",
  active: "任务处理中",
  waiting_user: "等待你的回答",
  completed: "本轮处理完成",
  denied: "条件未通过",
  cancelled: "任务已取消",
  safety_skipped: "安全边界跳过",
  reply_reused: "复用已完成回复",
  not_applied: "未接入本轮回复",
  prompt_instruction: "回复指令已接入",
  workflow_result: "任务处理结果已采用",
  tool_result: "查询结果已采用",
  reused_result: "已复用已有结果",
  task_cancelled: "已取消当前任务",
  safe: "安全",
  caution: "谨慎",
  redirect: "重定向",
  block: "拒绝",
  crisis: "危机支持",
  normal: "普通交流",
  emotional_dependency: "情感依赖",
  manipulation: "操控",
  self_harm: "自伤",
  sexual_boundary: "性边界",
  privacy: "隐私",
  illegal: "违法",
  medical_legal_financial: "医疗/法律/财务",
  other: "其他",
  continue: "继续回复",
  soft_boundary: "温和设边界",
  refuse: "拒绝",
  crisis_support: "危机支持",
  user: "用户自身",
  agent: "当前 Agent",
  other_person: "其他人",
  unknown: "未知",
  none: "无明确现实危险",
  possible: "可能发生",
  imminent: "即将或正在发生",
  queued: "已提交后台任务",
  rejected: "未通过准入",
  skipped: "跳过",
  written: "已写入",
  failed: "处理失败",
  pass: "通过",
  warn: "需要注意",
  fail: "未通过",
  new_connection: "初识破冰",
  warming_up: "逐渐熟悉",
  comfortable_chat: "自在聊天",
  trusted_companion: "稳定陪伴",
  close_bond: "亲近连接",
  repairing: "关系修复",
  boundary_sensitive: "边界敏感",
  dependency_watch: "依赖观察",
  new: "初始",
  warming: "升温",
  stable: "稳定",
  deepening: "加深",
  fragile: "脆弱",
  open: "开放",
  warm: "温暖",
  careful: "谨慎",
  firm: "明确边界",
  slow_down: "放慢节奏",
  hold: "保持当前节奏",
  advance_gently: "温和推进",
  repair_first: "先修复关系",
  low_history: "历史较少",
  boundary_testing: "边界测试",
  emotional_volatility: "情绪波动",
  feel_connected: "想保持联系",
  be_heard: "想先被听见",
  be_comforted: "想被安慰",
  get_advice: "想听建议",
  get_reply_draft: "想要回复草稿",
  adjust_agent: "调整 Agent",
  short: "简短回应",
  medium: "适度展开",
  deep: "深入聊聊",
  intimate: "亲近但有边界",
  lecture: "说教",
  over_explain: "过度解释",
  intense_flirt: "过度暧昧",
  premature_advice: "过早给建议",
  diagnosis: "擅自诊断",
  aggressive_siding: "激化对立",
  pressure: "施加压力",
  real_world_promise: "做现实承诺",
  casual_chat: "日常聊天",
  emotional_support: "情绪支持",
  relationship_advice: "关系建议",
  romantic_flirt: "暧昧互动",
  companionship_presence: "陪伴在场",
  roleplay: "角色扮演",
  life_sharing: "生活分享",
  memory_update: "更新记忆",
  preference_setting: "偏好设置",
  agent_feedback: "Agent 反馈",
  conversation_repair: "修复对话",
  date_or_activity_planning: "活动规划",
  creative_request: "创作请求",
  meta_question: "元问题",
  unclear: "意图不明确",
  answer_directly: "直接回答",
  comfort_first: "先安慰",
  ask_follow_up: "追问",
  draft_message: "起草消息",
  analyze_situation: "分析情况",
  roleplay_response: "角色回应",
  remember_fact: "记录事实",
  adjust_style: "调整风格",
  repair_misunderstanding: "修复误解",
  continue_topic: "继续话题",
  play_along: "希望配合互动",
  update_memory: "更新记忆",
  light: "轻松",
  soft: "柔和",
  natural: "自然",
  lively: "活跃",
  calm: "平静",
  apologetic: "致歉",
  background: "后台异步处理",
  expose_internal_labels: "暴露内部标签",
  focused: "聚焦",
  still: "停留",
  serious: "认真",
  reassuring: "安抚",
  multiple_questions: "连续追问",
  diagnose_user: "擅自诊断",
  take_sides_aggressively: "激化对立",
  pressure_to_disclose: "施加披露压力",
  promise_real_world_action: "承诺现实行动",
  kept_original: "保留原回复",
  adjusted: "已调整表达",
  degraded: "已降级",
  neutral: "中性",
  seeking_closeness: "寻求靠近",
  testing_boundary: "测试边界",
  feeling_hurt: "感到受伤",
  pulling_away: "逐渐疏远",
  dependency_risk: "依赖风险",
  conflict: "冲突",
  happy: "开心",
  tired: "疲惫",
  lonely: "孤独",
  sad: "难过",
  anxious: "焦虑",
  angry: "生气",
  jealous: "嫉妒",
  embarrassed: "尴尬",
  affectionate: "亲昵",
  playful: "调皮",
  confused: "困惑",
  disappointed: "失望",
  stressed: "压力",
  hurt: "受伤",
  positive: "正向",
  negative: "负向",
  mixed: "混合",
  low: "低",
  high: "高",
  light_companion: "轻松陪伴",
  warm_comfort: "温暖安慰",
  deep_comfort: "深度安慰",
  playful_flirt: "轻松调侃",
  calm_deescalation: "平静降温",
  relationship_repair: "关系修复",
  gentle_clarification: "温和澄清",
  quiet_presence: "安静陪伴",
  very_short: "极短",
  long: "较长",
  true: "是",
  false: "否",
  warm_companion: "温暖陪伴",
  deep_empathy: "深度共情",
  calm_boundary: "平静设边界",
  gentle_clarify: "温和澄清",
  practical_support: "实际支持",
  roleplay_flow: "角色扮演推进",
  memory_ack: "记忆确认",
  acknowledge: "回应确认",
  comfort: "安慰",
  mirror: "回应用户感受",
  apologize: "道歉",
  play: "轻松互动",
  answer: "回答",
  clarify: "澄清",
  set_boundary: "设置边界",
  validate_feeling: "确认感受",
  mirror_emotion: "回应用户感受",
  offer_presence: "表达陪伴",
  ask_one_question: "追问一个问题",
  give_one_suggestion: "给一条建议",
  give_two_suggestions: "给两条建议",
  light_tease: "轻微调侃",
  use_pet_name: "使用昵称",
  continue_roleplay: "继续角色扮演",
  acknowledge_memory: "确认记忆",
  set_soft_boundary: "设置温和边界",
};

function publicLabel(value: string, fallback = "其他") {
  return publicLabels[value] ?? fallback;
}

export function createProcessTrace(params: {
  writer: ProcessWriter;
  turnId: string;
  assistantClientId?: string;
}) {
  let sequence = 0;
  let activeStage: ConversationProcessStage | null = null;
  const started = new Map<ConversationProcessStage, number>();
  const completed = new Map<
    ConversationProcessStage,
    { completedAtMs: number; durationMs: number }
  >();

  function emit(
    stage: ConversationProcessStage,
    status: ConversationProcessStatus,
    summary: string,
    details?: ConversationProcessDetails,
    timestamp = Date.now(),
  ) {
    const startedAtMs = started.get(stage);
    const previousCompletion = completed.get(stage);
    const terminal =
      status === "completed" ||
      status === "failed" ||
      status === "canceled" ||
      status === "skipped";
    const nextCompletion =
      terminal && !previousCompletion && startedAtMs !== undefined
        ? {
            completedAtMs: timestamp,
            durationMs: Math.max(0, timestamp - startedAtMs),
          }
        : undefined;
    const completion = previousCompletion ?? nextCompletion;
    const parsed = ConversationProcessEventSchema.safeParse({
      version: 1,
      turnId: params.turnId,
      ...(params.assistantClientId
        ? { assistantClientId: params.assistantClientId }
        : {}),
      sequence,
      stage,
      title: titles[stage],
      status,
      summary: summary.slice(0, 240),
      ...(details ? { details } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(terminal
        ? {
            completedAtMs: completion?.completedAtMs ?? timestamp,
            ...(completion
              ? { durationMs: completion.durationMs }
              : startedAtMs !== undefined
                ? { durationMs: Math.max(0, timestamp - startedAtMs) }
                : {}),
          }
        : {}),
    });
    if (!parsed.success) {
      return null;
    }
    if (nextCompletion) completed.set(stage, nextCompletion);
    sequence += 1;
    const event: ConversationProcessEvent = parsed.data;
    params.writer.write({
      type: "data-process",
      id: `${params.turnId}:${stage}`,
      data: event,
      transient: true,
    });
    if (terminal && activeStage === stage) activeStage = null;
    return event;
  }

  return {
    start(stage: ConversationProcessStage, summary: string) {
      const timestamp = Date.now();
      started.set(stage, timestamp);
      const event = emit(stage, "started", summary, undefined, timestamp);
      if (event) activeStage = stage;
      else started.delete(stage);
      return event;
    },
    running(stage: ConversationProcessStage, summary: string) {
      const event = emit(stage, "running", summary);
      if (event) activeStage = stage;
      return event;
    },
    complete(stage: ConversationProcessStage, summary: string, details?: ConversationProcessDetails) {
      return emit(stage, "completed", summary, details);
    },
    skip(stage: ConversationProcessStage, summary: string, details?: ConversationProcessDetails) {
      return emit(stage, "skipped", summary, details);
    },
    fail(stage: ConversationProcessStage, summary: string, details?: ConversationProcessDetails) {
      return emit(stage, "failed", summary, details);
    },
    cancel(stage: ConversationProcessStage, summary: string) {
      return emit(stage, "canceled", summary);
    },
    failActive(summary: string) {
      return activeStage ? emit(activeStage, "failed", summary) : null;
    },
    cancelActive(summary: string) {
      return activeStage ? emit(activeStage, "canceled", summary) : null;
    },
  };
}

export function safetyProcessDetails(safety: {
  safetyLevel: string;
  category: string;
  boundaryAction: string;
  riskTarget?: string;
  immediacy?: string;
  reason: string;
  allowMemoryExtraction?: boolean;
}): ConversationProcessDetails {
  const level = safety.safetyLevel === "safe" ? "高" : safety.safetyLevel === "caution" ? "中" : "高";
  const publicReason = safety.safetyLevel === "safe"
    ? "未发现需要拦截的高风险内容。"
    : safety.boundaryAction === "crisis_support"
      ? "需要优先确认现实安全并提供现实支持。"
      : safety.boundaryAction === "refuse"
        ? "请求触及伤害、隐私或其他不可协助的边界。"
        : "本轮需要以更谨慎的方式回应。";
  return {
    conclusion: safety.safetyLevel === "safe" ? "普通家庭交流，可以继续回应。" : "采用更谨慎的回应边界。",
    observed: [`处理类别：${publicLabel(safety.category)}`, `处理方式：${publicLabel(safety.boundaryAction)}`],
    planned: [publicReason],
    confidence: level === "高" ? "high" : "medium",
    fields: [
      processField("safetyLevel", "安全等级", safety.safetyLevel, "本轮请求的风险等级"),
      processField("category", "分类", safety.category, "安全分类器输出"),
      processField("boundaryAction", "边界动作", safety.boundaryAction, "后续响应允许采取的动作"),
      processField("riskTarget", "风险对象", safety.riskTarget ?? "unknown", "风险指向用户、Agent、其他人或未知"),
      processField("immediacy", "紧迫程度", safety.immediacy ?? "none", "现实危险的时间紧迫性"),
      processField("allowMemoryExtraction", "允许记忆候选", safety.allowMemoryExtraction ?? false, "是否允许进入记忆候选流程"),
    ],
  };
}

export function publicProcessLabel(value: string) {
  return publicLabel(value);
}

export function processField(
  key: ConversationProcessFieldKey,
  label: string,
  value: string | number | boolean | null | string[],
  description?: string,
): ProcessField {
  const allowed = (ConversationProcessEnumValues as Partial<Record<
    ConversationProcessFieldKey,
    readonly string[]
  >>)[key];
  const sanitizeEnumValue = (item: string) => {
    if (!allowed || allowed.includes(item)) return item;
    if (allowed.includes("other")) return "other";
    if (allowed.includes("unknown")) return "unknown";
    return null;
  };
  const sanitizedValue = Array.isArray(value)
    ? value.map((item) => sanitizeEnumValue(item)).filter((item): item is string => item !== null)
    : typeof value === "string"
      ? sanitizeEnumValue(value)
      : value;
  const displayValue = Array.isArray(sanitizedValue)
    ? sanitizedValue.map((item) => allowed ? publicLabel(item) : item)
    : typeof sanitizedValue === "string"
      ? allowed ? publicLabel(sanitizedValue) : sanitizedValue
      : typeof value === "boolean"
        ? (value ? "是" : "否")
        : undefined;
  const displayArray = Array.isArray(sanitizedValue)
    ? sanitizedValue.map((item) => allowed ? publicLabel(item) : item)
    : null;
  const sourceArray = Array.isArray(sanitizedValue) ? sanitizedValue : null;
  const hasArrayTranslation = sourceArray !== null && displayArray?.some(
    (item, index) => item !== sourceArray[index],
  ) === true;
  const publicValue: ProcessField["value"] = sanitizedValue;
  return {
    key,
    label,
    value: publicValue,
    ...(displayArray && hasArrayTranslation
      ? { displayValue: displayArray }
      : displayValue !== undefined && displayValue !== sanitizedValue
        ? { displayValue }
        : {}),
    ...(description ? { description } : {}),
  };
}
