import type { LongTermGoalPlanningState, PlanningFacts } from "../workflow-types";

export const horizonPattern = /(?:\d+|[一二两三四五六七八九十半]+)(?:个)?(?:月|周|天|年)|本学期|这个学期|今年|长期/u;
const filler = /^(?:嗯+|哦+|好(?:的|吧)?|行|可以|收到|知道了|随便|还没想好|不知道|先聊别的|今天(?:有点)?累了)[。！!？?\s]*$/u;
const constraintsPattern = /每天|每晚|每周|工作日|周末|预算|存款|积蓄|从零开始|精力|时间|最多|只有|只能|不想|不影响|不能|限制|资源|小时|分钟|没有限制/u;
const criteriaPattern = /完成标准|验收|算完成|算成功|达到|能够|能独立|能完成|能做|做到|最后.*(?:能|完成)/u;

export function cleanPlanningText(text: string, limit = 1200) {
  return text.replace(/\s+/gu, " ").trim().slice(0, limit);
}

export function stripPlanningCommand(text: string) {
  return text.replace(/^\/(?:skill\s+)?long-term-goal-planning\b\s*/iu, "").trim();
}

export function isPlanConfirmation(text: string) {
  const compact = stripPlanningCommand(text).replace(/[\s。！!]/gu, "");
  return /^(?:确认(?:保存|采用|执行)?(?:这份|这个)?计划|确认保存|保存(?:这份|这个)?计划|按这个计划开始)$/u.test(compact);
}

export function extractPlanningFacts(state: LongTermGoalPlanningState, text: string, isNewSession: boolean): PlanningFacts {
  const input = cleanPlanningText(stripPlanningCommand(text), 16000);
  if (!input || filler.test(input)) return {};
  const clauses = input.split(/[。；;\n，,]/u).map((value) => value.trim()).filter(Boolean);
  const facts: PlanningFacts = {};
  const horizon = horizonPattern.exec(input)?.[0];
  if (horizon) facts.horizon = horizon;
  const criteria = clauses.filter((clause) => criteriaPattern.test(clause));
  if (criteria.length) facts.successCriteria = criteria.join("；");
  const constraints = clauses.filter((clause) => constraintsPattern.test(clause) && !criteriaPattern.test(clause) &&
    !/^(?:帮我|请帮我|我想).*(?:规划|计划|目标)/u.test(clause));
  if (constraints.length) facts.constraints = constraints.join("；");
  const goalLabel = /(?:^|[。；;，,])\s*(?:目标是|目标：|目标:)\s*([^。；;，,]+)/u.exec(input)?.[1];
  if (goalLabel) facts.goal = goalLabel;
  else if ((isNewSession || state.currentStep === "collect_goal") && /规划|制定|计划|目标|想|希望|提升|学|改善|建立|减脂|减肥|跑步|健身|阅读|写作|相处|准备|练习|养成/u.test(input)) {
    facts.goal = clauses.find((clause) => !criteriaPattern.test(clause) && !constraints.includes(clause)) ?? null;
  }
  if (state.currentStep === "collect_success_criteria" && !facts.successCriteria &&
    /完成|达到|独立|分享|考试|通过|坚持|每周|每月|次|分钟/u.test(input)) {
    facts.successCriteria = input.replace(/[。！!]+$/u, "");
  }
  return facts;
}

export function groundedPlanningFacts(text: string, facts: PlanningFacts): PlanningFacts {
  const source = text.replace(/\s+/gu, "");
  return Object.fromEntries(Object.entries(facts).filter(([, value]) =>
    typeof value === "string" && value.trim().length >= 2 && source.includes(value.replace(/\s+/gu, "")),
  ));
}

export function isPlanningFiller(text: string) {
  return filler.test(cleanPlanningText(text));
}
