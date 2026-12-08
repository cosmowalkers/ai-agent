export const skillStepLabels: Record<string, string> = {
  collect_goal: "确认目标",
  collect_horizon: "确认周期",
  collect_constraints: "收集现实约束",
  collect_success_criteria: "定义完成标准",
  build_plan: "形成阶段计划",
  review_plan: "草案待确认",
  track_progress: "执行与复盘",
  completed: "目标已完成",
  cancelled: "已取消",
  expired: "已过期",
};

export const skillNames: Record<string, string> = {
  "active-listening": "主动倾听",
  "decision-clarifier": "决策澄清",
  "goal-breakdown": "目标拆解",
  "long-term-goal-planning": "长期目标规划",
  "memory-recall": "记忆检索",
};

export const skillKindLabels = {
  prompt: "回复方法",
  workflow: "多轮任务",
  tool: "受控能力",
  background: "后台能力",
} as const;

export const skillRunStatusLabels: Record<string, string> = {
  selected: "已选定",
  running: "正在处理",
  waiting_user: "等待你的回答",
  completed: "已执行",
  skipped: "未执行",
  denied: "未获授权",
  cancelled: "已取消",
  expired: "已过期",
  failed: "执行失败",
};

export const skillUsageHints = {
  prompt: "发送后用于这一轮回复，下轮可自动选择其他方法。",
  workflow: "选择后尚未启动。发送目标后会补问缺失信息，直接回答即可继续；草案经你确认后保存，还可更新进度和复盘调整。",
  tool: "发送检索问题后执行真实查询，需要开启家庭记忆并授权读取。",
  background: "后台任务暂未开放。",
} as const;
