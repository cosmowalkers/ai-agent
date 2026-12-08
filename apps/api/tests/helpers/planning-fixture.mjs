export const goalPlanDraft = {
  title: "三个月英语分享计划",
  summary: "按可用时间逐步练习，最终完成二十分钟的英文分享。",
  milestones: [
    { title: "建立练习基线", timeframe: "第1—2周", actions: ["录制一次简短分享，记录表达卡点"], successCriteria: "完成首次录音与卡点清单" },
    { title: "逐步增加表达长度", timeframe: "第3—8周", actions: ["按可用时间练习并进行阶段录音"], successCriteria: "完成一次十分钟分享" },
    { title: "完成模拟分享", timeframe: "第9—12周", actions: ["围绕确定的主题进行完整演练"], successCriteria: "完成一次二十分钟分享" },
  ],
  nextAction: "选定一个熟悉的主题，录制两分钟的英文介绍。",
  checkIn: "每周回看一次录音，根据实际进度调整。",
  risks: ["时间不足时缩小单次练习量，保留固定练习节奏。"],
};

export const planningServices = {
  generate: async () => structuredClone(goalPlanDraft),
};
