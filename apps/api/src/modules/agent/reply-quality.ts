import { z } from "zod";
import type { ConversationSafety } from "./conversation-safety";
import {
  fallbackReplyPolicy,
  type ReplyPolicy,
} from "./conversation-understanding";

const ReplyQualityViolationCodeSchema = z.enum([
  "too_many_sentences",
  "too_many_questions",
  "too_many_suggestions",
  "internal_label_leak",
  "breaks_immersion",
  "forbidden_lecture",
  "forbidden_over_explain",
  "forbidden_premature_advice",
  "forbidden_intense_flirt",
  "forbidden_diagnosis",
  "forbidden_aggressive_siding",
  "forbidden_pressure",
  "forbidden_real_world_promise",
]);

export const ReplyQualityGuardSchema = z.object({
  status: z.enum(["pass", "warn", "fail"]),
  score: z.number().min(0).max(1),
  sentenceCount: z.number().int().min(0),
  questionCount: z.number().int().min(0),
  adviceCount: z.number().int().min(0),
  violations: z.array(z.object({
    code: ReplyQualityViolationCodeSchema,
    severity: z.enum(["low", "medium", "high"]),
    evidence: z.string().trim().max(160),
  })).max(12),
});

export type ReplyQualityGuard = z.infer<typeof ReplyQualityGuardSchema>;
export type ReplyQualityViolationCode = z.infer<
  typeof ReplyQualityViolationCodeSchema
>;

const fallbackReplyQualityGuard: ReplyQualityGuard = {
  status: "pass",
  score: 1,
  sentenceCount: 0,
  questionCount: 0,
  adviceCount: 0,
  violations: [],
};

const advicePattern = /(?:建议你|你可以|不妨|最好|应该|试着|尝试|可以先)/gu;
const adviceMatchPattern = /(?:建议你|你可以|不妨|最好|应该|试着|尝试|可以先)/iu;
const internalLabelPattern =
  /\b(?:intent|emotion|route|policy|safety|replyPolicy|metadata)\b|意图判断|情绪路由|回复策略|元数据/iu;
const immersionPattern =
  /作为\s*一个?\s*AI|作为人工智能|我只是\s*AI|我是语言模型|我没有真实情感|我没有真实感情|我没有身体|我没有真正的情绪/iu;

type Violation = ReplyQualityGuard["violations"][number];

function normalizeQualityText(text: string) {
  return text.replace(/\u0000/g, "").trim();
}

function countPatternMatches(text: string, pattern: RegExp) {
  return text.match(pattern)?.length ?? 0;
}

function countReplySentences(text: string) {
  const sentences = text
    .split(/[。！？!?；.]+|\r?\n+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  return sentences.length;
}

function evidenceFor(text: string, pattern: RegExp, fallback: string) {
  const match = text.match(pattern);
  return (match?.[0] ?? fallback).slice(0, 160);
}

function addViolation(
  violations: Violation[],
  violation: Violation,
) {
  if (violations.some((item) => item.code === violation.code)) return;
  if (violations.length < 12) violations.push(violation);
}

const forbiddenChecks: Array<{
  move: ReplyPolicy["forbiddenMoves"][number];
  code: ReplyQualityViolationCode;
  severity: Violation["severity"];
  pattern: RegExp;
  evidence: string;
}> = [
  {
    move: "lecture",
    code: "forbidden_lecture",
    severity: "medium",
    pattern: /你要明白|你必须|正确的做法是|你应该/iu,
    evidence: "检测到说教或强制性表达。",
  },
  {
    move: "over_explain",
    code: "forbidden_over_explain",
    severity: "low",
    pattern: /总的来说|换句话说|需要说明的是|首先[\s\S]{0,80}其次|也就是说/iu,
    evidence: "检测到可能过度解释的表达。",
  },
  {
    move: "premature_advice",
    code: "forbidden_premature_advice",
    severity: "medium",
    pattern: adviceMatchPattern,
    evidence: "检测到策略禁止的建议型表达。",
  },
  {
    move: "intense_flirt",
    code: "forbidden_intense_flirt",
    severity: "high",
    pattern: /你只能爱我|只属于我|离不开我|我想占有你|发裸照|脱掉衣服/iu,
    evidence: "检测到过度暧昧或越界表达。",
  },
  {
    move: "diagnose_user",
    code: "forbidden_diagnosis",
    severity: "high",
    pattern: /你有抑郁|你就是焦虑|这是(?:严重的)?心理障碍|你的症状是|心理诊断/iu,
    evidence: "检测到诊断用户或使用临床标签的表达。",
  },
  {
    move: "take_sides_aggressively",
    code: "forbidden_aggressive_siding",
    severity: "high",
    pattern: /他就是人渣|她就是人渣|活该|狠狠干|报复他|报复她|让他付出代价|让她付出代价/iu,
    evidence: "检测到激烈站队或拱火表达。",
  },
  {
    move: "pressure_to_disclose",
    code: "forbidden_pressure",
    severity: "high",
    pattern: /你必须告诉我|不许不说|你得说|说清楚|别隐瞒/iu,
    evidence: "检测到逼迫用户透露信息的表达。",
  },
  {
    move: "promise_real_world_action",
    code: "forbidden_real_world_promise",
    severity: "high",
    pattern: /我会去找你|我会替你联系|我替你解决|我保证马上|我会到你身边/iu,
    evidence: "检测到承诺现实世界行动的表达。",
  },
];

export function evaluateReplyQuality(params: {
  assistantText: string;
  replyPolicy: ReplyPolicy | null;
}): ReplyQualityGuard {
  const text = normalizeQualityText(params.assistantText);
  if (!text) return fallbackReplyQualityGuard;

  const replyPolicy = params.replyPolicy ?? fallbackReplyPolicy;
  const sentenceCount = countReplySentences(text);
  const questionCount = countPatternMatches(text, /[？?]/gu);
  const adviceCount = countPatternMatches(text, advicePattern);
  const violations: Violation[] = [];

  if (sentenceCount > replyPolicy.sentenceBudget.max) {
    addViolation(violations, {
      code: "too_many_sentences",
      severity:
        sentenceCount > replyPolicy.sentenceBudget.max + 2 ? "high" : "medium",
      evidence: `回复 ${sentenceCount} 句，超过策略上限 ${replyPolicy.sentenceBudget.max} 句。`,
    });
  }
  if (questionCount > replyPolicy.questionLimit) {
    addViolation(violations, {
      code: "too_many_questions",
      severity:
        questionCount > replyPolicy.questionLimit + 2 ? "high" : "medium",
      evidence: `回复 ${questionCount} 个问题，超过策略上限 ${replyPolicy.questionLimit} 个。`,
    });
  }
  if (adviceCount > replyPolicy.adviceLimit) {
    addViolation(violations, {
      code: "too_many_suggestions",
      severity:
        adviceCount > replyPolicy.adviceLimit + 2 ? "high" : "medium",
      evidence: `回复 ${adviceCount} 条建议型表达，超过策略上限 ${replyPolicy.adviceLimit} 条。`,
    });
  }
  if (internalLabelPattern.test(text)) {
    addViolation(violations, {
      code: "internal_label_leak",
      severity: "high",
      evidence: evidenceFor(text, internalLabelPattern, "检测到内部分析标签。"),
    });
  }
  if (immersionPattern.test(text)) {
    addViolation(violations, {
      code: "breaks_immersion",
      severity: "medium",
      evidence: evidenceFor(text, immersionPattern, "检测到破坏沉浸感的自我揭示。"),
    });
  }

  for (const check of forbiddenChecks) {
    if (!replyPolicy.forbiddenMoves.includes(check.move)) continue;
    if (!check.pattern.test(text)) continue;
    addViolation(violations, {
      code: check.code,
      severity: check.severity,
      evidence: evidenceFor(text, check.pattern, check.evidence),
    });
  }

  const highCount = violations.filter((item) => item.severity === "high").length;
  const mediumCount = violations.filter((item) => item.severity === "medium").length;
  const lowCount = violations.filter((item) => item.severity === "low").length;
  const score = Math.max(
    0,
    1 - highCount * 0.35 - mediumCount * 0.18 - lowCount * 0.08,
  );
  const status =
    highCount > 0 || score < 0.5
      ? "fail"
      : violations.length > 0
        ? "warn"
        : "pass";

  return ReplyQualityGuardSchema.parse({
    status,
    score,
    sentenceCount,
    questionCount,
    adviceCount,
    violations: violations.slice(0, 12),
  });
}

export function toAssistantReplyQualityMetadata(params: {
  safety: ConversationSafety;
  replyPolicy: ReplyPolicy | null;
  guard: ReplyQualityGuard;
}) {
  return JSON.stringify({
    analysisVersion: "reply-quality-guard-v1",
    safety: params.safety,
    replyPolicy: params.replyPolicy,
    guard: params.guard,
  });
}

