import type {
  ConversationProcessDetails,
  ConversationProcessEvent,
  ConversationProcessStage,
  ConversationProcessStatus,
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
  memory: "记忆处理",
  generation: "回复生成",
  quality: "回复质量检查",
  finish: "完成响应",
};

const publicLabels: Record<string, string> = {
  feel_connected: "想保持联系",
  be_heard: "想先被听见",
  get_advice: "想听建议",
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
  neutral: "中性",
  warming_up: "关系升温",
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
  mirror: "镜像情绪",
  apologize: "道歉",
  play: "轻松互动",
  answer: "回答",
  clarify: "澄清",
  set_boundary: "设置边界",
  validate_feeling: "确认感受",
  mirror_emotion: "镜像情绪",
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

function publicLabel(value: string) {
  return publicLabels[value] ?? value.replaceAll("_", " ");
}

export function createProcessTrace(params: {
  writer: ProcessWriter;
  turnId: string;
}) {
  let sequence = 0;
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
    if (terminal && !previousCompletion && startedAtMs !== undefined) {
      completed.set(stage, {
        completedAtMs: timestamp,
        durationMs: Math.max(0, timestamp - startedAtMs),
      });
    }
    const completion = completed.get(stage);
    const event: ConversationProcessEvent = {
      version: 1,
      turnId: params.turnId,
      sequence: sequence++,
      stage,
      title: titles[stage],
      status,
      summary: summary.slice(0, 240),
      ...(details ? { details } : {}),
      ...(startedAtMs ? { startedAtMs } : {}),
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
    };
    params.writer.write({
      type: "data-process",
      id: `${params.turnId}:${stage}`,
      data: event,
      transient: true,
    });
    return event;
  }

  return {
    start(stage: ConversationProcessStage, summary: string) {
      const timestamp = Date.now();
      started.set(stage, timestamp);
      return emit(stage, "started", summary, undefined, timestamp);
    },
    running(stage: ConversationProcessStage, summary: string) {
      return emit(stage, "running", summary);
    },
    complete(stage: ConversationProcessStage, summary: string, details?: ConversationProcessDetails) {
      return emit(stage, "completed", summary, details);
    },
    skip(stage: ConversationProcessStage, summary: string) {
      return emit(stage, "skipped", summary);
    },
    fail(stage: ConversationProcessStage, summary: string, details?: ConversationProcessDetails) {
      return emit(stage, "failed", summary, details);
    },
    cancel(stage: ConversationProcessStage, summary: string) {
      return emit(stage, "canceled", summary);
    },
  };
}

export function safetyProcessDetails(safety: {
  safetyLevel: string;
  category: string;
  boundaryAction: string;
  reason: string;
  allowMemoryExtraction?: boolean;
}): ConversationProcessDetails {
  const level = safety.safetyLevel === "safe" ? "高" : safety.safetyLevel === "caution" ? "中" : "高";
  return {
    conclusion: safety.safetyLevel === "safe" ? "普通家庭交流，可以继续回应。" : "采用更谨慎的回应边界。",
    observed: [`处理类别：${safety.category}`, `处理方式：${safety.boundaryAction}`],
    planned: [safety.reason.slice(0, 160)],
    confidence: level === "高" ? "high" : "medium",
    fields: [
      processField("safetyLevel", "安全等级", safety.safetyLevel, "本轮请求的风险等级"),
      processField("category", "分类", safety.category, "安全分类器输出"),
      processField("boundaryAction", "边界动作", safety.boundaryAction, "后续响应允许采取的动作"),
      processField("allowMemoryExtraction", "允许记忆候选", safety.allowMemoryExtraction ?? false, "是否允许进入记忆候选流程"),
    ],
  };
}

export function publicProcessLabel(value: string) {
  return publicLabel(value);
}

export function processField(
  key: string,
  label: string,
  value: string | number | boolean | null | string[],
  description?: string,
): ProcessField {
  const displayValue = Array.isArray(value)
    ? value.map((item) => publicLabel(item))
    : typeof value === "string"
      ? publicLabel(value)
      : typeof value === "boolean"
        ? (value ? "是" : "否")
        : undefined;
  const displayArray = Array.isArray(value)
    ? value.map((item) => publicLabel(item))
    : null;
  const sourceArray = Array.isArray(value) ? value : null;
  const hasArrayTranslation = sourceArray !== null && displayArray?.some(
    (item, index) => item !== sourceArray[index],
  ) === true;
  return {
    key,
    label,
    value,
    ...(displayArray && hasArrayTranslation
      ? { displayValue: displayArray }
      : displayValue !== undefined && displayValue !== value
        ? { displayValue }
        : {}),
    ...(description ? { description } : {}),
  };
}
