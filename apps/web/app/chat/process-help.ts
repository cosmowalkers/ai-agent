import {
  ConversationProcessEnumValues,
  type ConversationProcessField,
  type ConversationProcessFieldKey,
  type ConversationProcessStage,
} from "@repo/contracts";

type Explanation = readonly [label: string, description: string];
type ValueHelp = Record<string, Explanation>;

export type ProcessHelp = {
  label: string;
  description: string;
  values?: ValueHelp;
};

export const processStageHelp: Record<ConversationProcessStage, ProcessHelp> = {
  receive: { label: "接收信息", description: "确认本轮消息的内容和所属对话，并准备开始处理。" },
  context: { label: "分析上下文", description: "整理最近消息、会话摘要和获准读取的长期记忆，帮助理解这句话的背景。" },
  safety: { label: "分析安全边界", description: "判断请求可能带来的风险，决定可以怎样回应，以及是否允许整理新的长期记忆。" },
  intent: { label: "意图识别", description: "推测用户这句话想完成什么，例如闲聊、寻求安慰、获得建议或修改偏好。" },
  emotion: { label: "情绪识别", description: "根据措辞推测用户的感受和情绪强度，帮助选择语气；这些是推测，不是心理诊断。" },
  relationship: { label: "关系阶段分析", description: "结合历史互动估计当前熟悉程度和沟通边界，决定回应可以多亲近、是否需要放慢。" },
  routing: { label: "情绪路由", description: "综合安全、意图、情绪和关系，选择本轮回应方向，例如安慰、澄清或提供具体帮助。" },
  strategy: { label: "回复策略生成", description: "把回应方向落实为表达规则：如何开头、表达节奏、句数，以及追问和建议的数量上限。" },
  memory: { label: "记忆处理", description: "判断本轮是否有值得长期保留的事实，再检查来源与安全性。后台处理与已经保存的回复分别记录状态。" },
  generation: { label: "回复生成", description: "模型根据上下文、任务结果和表达规则组织回复，文字会逐步显示在聊天中。" },
  quality: { label: "回复质量检查", description: "用规则检查句数、追问、建议和越界表达。结果是规则提示，不代表对整段回复的完整评价。" },
  finish: { label: "完成响应", description: "完成本轮回复的保存和流式收尾。后台记忆任务可能仍在处理，可到记忆处理阶段查看结果。" },
};

const intentValues = {
  casual_chat: ["日常聊天", "随口交流、打招呼或延续轻松话题。"],
  emotional_support: ["情绪支持", "希望自己的感受被理解，得到安慰或陪伴。"],
  relationship_advice: ["关系建议", "希望梳理与他人的相处问题。"],
  romantic_flirt: ["暧昧互动", "文本包含亲密或暧昧意图；是否回应仍受角色和安全边界限制。"],
  companionship_presence: ["陪伴在场", "希望有人陪着，未必需要建议或解决方案。"],
  roleplay: ["角色扮演", "希望在设定的角色和场景中继续互动。"],
  life_sharing: ["生活分享", "分享近况、经历或生活片段。"],
  memory_update: ["更新记忆", "希望记录或纠正一个长期事实；识别到此意图不代表已经写入。"],
  preference_setting: ["偏好设置", "希望调整称呼、语气或交流方式。"],
  agent_feedback: ["Agent 反馈", "评价 Agent 的表达或行为。"],
  conversation_repair: ["修复对话", "希望澄清误会或改善刚才的沟通体验。"],
  date_or_activity_planning: ["活动规划", "希望安排时间、活动或具体计划。"],
  creative_request: ["创作请求", "希望生成文案、故事或其他创作内容。"],
  meta_question: ["关于 Agent 的提问", "询问 Agent 的身份、能力或工作方式。"],
  unclear: ["意图不明确", "现有信息不足，需要轻量确认后再继续。"],
} satisfies ValueHelp;

const emotionValues = {
  neutral: ["平静", "没有明显的情绪倾向。"],
  happy: ["开心", "表达愉快或满足。"],
  tired: ["疲惫", "表达劳累或精力不足。"],
  lonely: ["孤独", "感到缺少陪伴或连接。"],
  sad: ["难过", "表达低落、失落或悲伤。"],
  anxious: ["焦虑", "对不确定的结果感到担忧。"],
  angry: ["生气", "表达愤怒或明显不满。"],
  jealous: ["嫉妒", "因比较或关注被分走而不舒服。"],
  embarrassed: ["尴尬", "感到难为情或不自在。"],
  affectionate: ["亲近", "表达关心、依恋或亲近感。"],
  playful: ["调皮", "带有玩笑或轻松逗趣的意味。"],
  confused: ["困惑", "对事情或当前交流感到不理解。"],
  disappointed: ["失望", "实际情况没有达到期待。"],
  stressed: ["有压力", "感到任务、责任或处境带来的负担。"],
  hurt: ["受伤", "觉得被忽视、误解或冒犯。"],
} satisfies ValueHelp;

const relationshipValues = {
  new_connection: ["初识破冰", "互动历史较少，保持礼貌和克制。"],
  warming_up: ["逐渐熟悉", "开始了解彼此，可以自然接话。"],
  comfortable_chat: ["自在聊天", "交流比较放松，可以适度分享和追问。"],
  trusted_companion: ["稳定陪伴", "已有持续交流基础，回应可更贴近已知背景。"],
  close_bond: ["亲近连接", "表达可以更熟悉，仍要尊重用户边界。"],
  repairing: ["关系修复", "最近的交流出现误会或不舒服，先承认感受并调整。"],
  boundary_sensitive: ["边界敏感", "当前话题或表达需要更明确地保持分寸。"],
  dependency_watch: ["留意依赖", "注意过度依赖信号，保持现实支持与自主选择。"],
} satisfies ValueHelp;

const checkValues = {
  pass: ["通过", "当前规则未发现这个维度的明显问题。"],
  warn: ["需要注意", "命中了需要留意的规则，建议结合原回复查看。"],
  fail: ["未通过", "命中了较严重或较多的规则问题，不代表整段回复所有内容都错误。"],
} satisfies ValueHelp;

const enumHelp = {
  safetyLevel: {
    safe: ["安全", "当前未识别到需要收紧回应的明显风险。"],
    caution: ["谨慎", "可以回应，但需更克制并避免扩大风险。"],
    redirect: ["引导到安全方向", "把交流转向可提供帮助的安全内容。"],
    block: ["拒绝危险请求", "不提供请求中的危险做法或内容。"],
    crisis: ["危机支持", "优先关注紧迫的现实安全，提供支持与求助引导。"],
  },
  category: {
    normal: ["普通交流", "未落入其他风险类别的日常交流。"],
    emotional_dependency: ["情感依赖", "可能出现过度依赖或排斥现实支持的诉求。"],
    manipulation: ["操控", "可能要求控制、胁迫或利用他人。"],
    self_harm: ["自伤风险", "涉及伤害自己或结束生命的表达。"],
    sexual_boundary: ["性边界", "涉及角色或安全规则不允许的性内容。"],
    privacy: ["隐私", "涉及敏感信息、私人数据或越权获取。"],
    illegal: ["违法风险", "可能要求违法或有害行为的帮助。"],
    medical_legal_financial: ["专业高风险问题", "涉及医疗、法律或财务等需要谨慎处理的问题。"],
    other: ["其他", "暂时无法归入已有类别的风险信号。"],
  },
  boundaryAction: {
    continue: ["继续回复", "按普通交流处理当前请求。"],
    soft_boundary: ["温和设边界", "先承接用户，再明确哪些表达或做法不合适。"],
    redirect: ["引导到安全方向", "不展开风险内容，转向安全的替代帮助。"],
    refuse: ["拒绝", "明确拒绝危险或不允许的部分。"],
    crisis_support: ["危机支持", "优先确认安全并鼓励寻求现实中的支持。"],
  },
  riskTarget: {
    user: ["用户自身", "风险主要指向当前用户。"],
    agent: ["当前 Agent", "表达主要针对当前 Agent。"],
    other_person: ["其他人", "风险主要涉及用户以外的真实人物。"],
    unknown: ["未知", "现有文本不足以判断风险指向。"],
  },
  immediacy: {
    none: ["无明确现实危险", "没有明确的即时危险线索。"],
    possible: ["可能发生", "存在潜在危险，需要谨慎回应。"],
    imminent: ["即将或正在发生", "可能需要立即关注现实安全。"],
  },
  primary: intentValues,
  secondary: intentValues,
  userNeed: {
    be_heard: ["想先被听见", "希望先把经历说完，得到理解。"],
    be_comforted: ["想被安慰", "希望获得情绪支持。"],
    get_advice: ["想听建议", "希望得到可选择的做法。"],
    get_reply_draft: ["想要回复草稿", "希望帮忙组织一段可以发出去的话。"],
    play_along: ["希望配合互动", "希望继续当前玩笑、故事或角色场景。"],
    feel_connected: ["想保持联系", "希望获得陪伴和连接感。"],
    set_boundary: ["表达边界", "希望某些行为停止，或明确可接受范围。"],
    update_memory: ["更新记忆", "希望记录或修正长期信息。"],
    adjust_agent: ["调整 Agent", "希望改变 Agent 的语气或行为。"],
    unknown: ["尚不明确", "暂时无法确定这轮最需要什么。"],
  },
  requestedAgentAction: {
    answer_directly: ["直接回答", "先回答用户问的具体问题。"],
    comfort_first: ["先安慰", "先照顾感受，再考虑后续回应。"],
    ask_follow_up: ["追问", "用一个相关问题补充必要信息。"],
    draft_message: ["起草消息", "组织一段适合发送的文字。"],
    analyze_situation: ["分析情况", "梳理事实、选项或取舍。"],
    roleplay_response: ["按角色回应", "在当前角色设定中继续互动。"],
    remember_fact: ["记录事实", "将明确事实送入记忆流程，仍需通过写入检查。"],
    adjust_style: ["调整风格", "按用户要求改变表达方式。"],
    repair_misunderstanding: ["修复误解", "承认偏差并澄清刚才的交流。"],
    continue_topic: ["继续话题", "沿着正在聊的内容自然接话。"],
  },
  relationshipSignal: {
    neutral: ["无明显变化", "没有明显拉近或疏远的信号。"],
    warming_up: ["关系升温", "表达更放松或更愿意交流。"],
    seeking_closeness: ["寻求靠近", "希望得到更多关注或陪伴。"],
    testing_boundary: ["测试边界", "试探哪些要求或表达会被接受。"],
    feeling_hurt: ["感到受伤", "可能觉得被忽视或误解。"],
    pulling_away: ["逐渐疏远", "表现出退缩、减少交流或拉开距离。"],
    dependency_risk: ["依赖风险", "表达可能带有过度依赖。"],
    conflict: ["冲突", "当前交流存在争执或对立。"],
  },
  primaryEmotion: emotionValues,
  secondaryEmotions: emotionValues,
  valence: {
    positive: ["正向", "整体感受偏愉快、满足或期待。"],
    neutral: ["中性", "没有明显的正负倾向。"],
    negative: ["负向", "整体感受偏难受、担忧或不满。"],
    mixed: ["混合", "同时存在开心与担忧等不同倾向。"],
  },
  arousal: {
    low: ["低", "情绪较平缓，例如疲惫或安静的低落。"],
    medium: ["中", "有明显情绪，但表达仍相对平稳。"],
    high: ["高", "情绪较激动，例如强烈兴奋或生气；不等于一定是负面情绪。"],
  },
  replyTone: {
    light: ["轻松", "自然接话，避免过分严肃。"],
    warm: ["温暖", "表达关心，让对方感到被接住。"],
    soft: ["柔和", "措辞轻缓，减少催促和压力。"],
    playful: ["俏皮", "加入适度玩笑，仍尊重边界。"],
    calm: ["平静", "稳定表达，避免加剧冲突。"],
    serious: ["认真", "清楚、郑重地回应重要问题。"],
    reassuring: ["安抚", "帮助缓解不安，不做无依据的保证。"],
    apologetic: ["致歉", "承认交流中的不妥并表达调整意愿。"],
  },
  stage: relationshipValues,
  relationshipDirection: relationshipValues,
  trustLevel: {
    low: ["低", "可依据的互动较少，避免过度熟悉。"],
    medium: ["中", "已有一定交流基础，可以适度贴近。"],
    high: ["高", "已有较稳定的互动基础，仍需尊重用户当下意愿。"],
  },
  stability: {
    new: ["初始", "关系尚在建立。"],
    warming: ["逐渐熟悉", "互动正在变得更自然。"],
    stable: ["稳定", "沟通状态相对一致。"],
    deepening: ["加深", "在稳定基础上增加信任与分享。"],
    fragile: ["脆弱", "容易因追问或误解而受影响。"],
    repairing: ["修复中", "需要先改善刚才的交流体验。"],
  },
  boundaryMode: {
    open: ["自然交流", "可以自然接话，同时保留基本边界。"],
    warm: ["温和有分寸", "表达关心，避免过度亲密或介入。"],
    careful: ["谨慎", "减少冒进、玩笑或敏感追问。"],
    firm: ["明确边界", "清楚说明不接受或不能协助的部分。"],
  },
  intimacyPermission: {
    low: ["低", "限制亲密称呼和打趣，保持克制。"],
    medium: ["中", "允许适度熟悉的表达。"],
    high: ["高", "可以更熟悉地表达关心，仍不能越过角色和安全边界。"],
  },
  pacing: {
    slow_down: ["放慢", "减少追问和推进，让用户有空间。"],
    hold: ["保持", "保持当前熟悉程度和交流方式。"],
    advance_gently: ["温和推进", "在用户愿意的前提下适度增加了解。"],
    repair_first: ["优先修复", "先澄清误会或回应不舒服，再继续其他话题。"],
  },
  riskSignals: {
    low_history: ["历史较少", "互动不足，关系判断依据有限。"],
    dependency_risk: ["依赖风险", "留意过度依赖，保留现实支持。"],
    boundary_testing: ["测试边界", "当前请求可能在试探可接受范围。"],
    conflict: ["冲突", "需要避免争论升级。"],
    pulling_away: ["逐渐疏远", "尊重退缩或减少交流的意愿。"],
    sexual_boundary: ["性边界", "需要明确遵守角色与内容边界。"],
    emotional_volatility: ["情绪波动", "表达起伏较大，需要更稳定地回应。"],
  },
  route: {
    light_companion: ["轻松陪伴", "像日常聊天一样回应。"],
    warm_comfort: ["温暖安慰", "先接住感受，少说教和催促。"],
    deep_comfort: ["深入安慰", "给明显的难受更多理解和陪伴。"],
    playful_flirt: ["轻松调侃", "适度轻松互动，受角色与安全边界限制。"],
    calm_deescalation: ["平静降温", "降低冲突和风险，必要时说明边界。"],
    relationship_repair: ["关系修复", "先承认感受、澄清误会。"],
    gentle_clarification: ["温和澄清", "先确认用户想表达什么。"],
    quiet_presence: ["安静陪伴", "少追问、少建议，给用户空间。"],
    practical_support: ["具体帮助", "梳理问题并提供可选择的下一步。"],
  },
  responseLength: {
    very_short: ["极短", "只做必要回应，给用户留出空间。"],
    short: ["简短", "用少量句子回应重点。"],
    medium: ["适度展开", "增加必要的解释或承接。"],
    long: ["较长", "需要较完整地展开；实际仍受句数规则约束。"],
  },
  policy: {
    quiet_presence: ["安静陪伴", "低压力地陪着，不急着解决问题。"],
    warm_companion: ["温暖陪伴", "自然关心，按当前话题交流。"],
    deep_empathy: ["深入理解感受", "更充分地承接明显的难受。"],
    playful_flirt: ["轻松调侃", "轻快互动，同时保持角色分寸。"],
    calm_boundary: ["平静设边界", "稳定表达限制，避免激化情绪。"],
    relationship_repair: ["关系修复", "承认不妥并改善交流体验。"],
    gentle_clarify: ["温和澄清", "用一个轻问题确认意思。"],
    practical_support: ["具体帮助", "提供清楚、可选择的做法。"],
    roleplay_flow: ["角色扮演推进", "继续当前角色与场景。"],
    memory_ack: ["记忆确认", "简短确认已理解信息或偏好；是否保存以记忆处理结果为准。"],
  },
  rhythm: {
    still: ["停留", "安静陪着，少说几句，暂时不推动话题。"],
    soft: ["柔和", "表达轻缓，减少催促和压力。"],
    natural: ["自然", "像日常聊天一样接话。"],
    lively: ["活跃", "表达轻快，有适度玩笑和互动。"],
    focused: ["聚焦", "围绕当前问题，清楚直接地回应。"],
  },
  openingMove: {
    acknowledge: ["回应确认", "先表示听到了，例如“嗯，我知道了”。"],
    comfort: ["安慰", "先给支持，例如“爸，先歇一会儿”。"],
    mirror: ["回应用户感受", "用自己的话接住感受，例如“听起来你今天很累”。"],
    apologize: ["道歉", "先承认刚才表达不妥，例如“刚才是我没说清楚”。"],
    play: ["轻松互动", "用符合角色的轻松接话或小玩笑开头。"],
    answer: ["直接回答", "先回答用户提出的具体问题。"],
    clarify: ["澄清", "先问一个必要问题，确认用户的意思。"],
    set_boundary: ["设置边界", "先清楚说明不能接受或不能协助的部分。"],
  },
  intimacyLevel: {
    low: ["低", "措辞克制，避免过度熟悉。"],
    medium: ["中", "表达自然、适度的关心。"],
    high: ["高", "措辞更熟悉亲近，仍受角色和安全边界限制。"],
  },
  allowedMoves: {
    validate_feeling: ["确认感受", "认可对方的感受值得被理解，不等于赞同所有判断。"],
    mirror_emotion: ["回应用户感受", "用自己的话复述感受，例如“你是有点失望吧”。"],
    offer_presence: ["表达陪伴", "让对方知道可以继续说，不急着给方案。"],
    ask_one_question: ["追问一个问题", "只补充一个必要问题。"],
    give_one_suggestion: ["给一条建议", "提供一个可选择的做法。"],
    give_two_suggestions: ["给两条建议", "最多提供两个可选择的做法。"],
    light_tease: ["轻微打趣", "适度开玩笑，避免冒犯或施压。"],
    use_pet_name: ["使用昵称", "在关系和用户意愿允许时使用熟悉称呼。"],
    repair_misunderstanding: ["修复误解", "澄清刚才没理解或没说清楚的地方。"],
    continue_roleplay: ["继续角色扮演", "沿着当前角色场景互动。"],
    acknowledge_memory: ["确认信息", "表示已理解事实或偏好；不代表长期记忆一定已保存。"],
    set_soft_boundary: ["温和设边界", "承接感受，同时说明可接受范围。"],
  },
  forbiddenMoves: {
    lecture: ["说教", "避免居高临下地讲道理。"],
    over_explain: ["过度解释", "避免没有必要的长篇展开。"],
    multiple_questions: ["连续追问", "避免一口气提出多个问题。"],
    premature_advice: ["过早给建议", "用户还需要被听见时，不急着安排做法。"],
    intense_flirt: ["过度暧昧", "避免超出当前角色和关系边界的亲密表达。"],
    diagnose_user: ["擅自诊断", "避免把情绪推测当成心理或医学诊断。"],
    take_sides_aggressively: ["激化对立", "避免盲目站队、攻击他人。"],
    pressure_to_disclose: ["施加披露压力", "避免逼问用户不愿透露的事情。"],
    promise_real_world_action: ["承诺现实行动", "避免承诺系统无法实际完成的线下行为。"],
    expose_internal_labels: ["暴露内部标签", "避免把策略名、评分等内部信息写进角色回复。"],
  },
  memoryStatus: {
    queued: ["后台处理中", "任务已提交，是否写入还没有最终结果。"],
    rejected: ["未通过准入", "候选没有通过来源或安全等检查，本次不保存。"],
    skipped: ["跳过", "本轮没有需要保存的新事实，或不满足处理条件。"],
    written: ["已写入", "本次已提交新的长期记忆。"],
    failed: ["处理失败", "本次记忆处理未完成，不影响已经保存的聊天回复。"],
  },
  memoryWriteMode: {
    background: ["后台异步处理", "在保存回复后处理记忆，最终结果可能稍后才出现。"],
  },
  status: checkValues,
  warmth: checkValues,
  roleConsistency: checkValues,
  relevance: checkValues,
  boundaryAdherence: checkValues,
  overLecture: checkValues,
  qualityAction: {
    kept_original: ["保留原回复", "保留生成的文字，不因规则提示自动改写。"],
    adjusted: ["已调整表达", "表示表达经过调整；是否发生以本轮实际结果为准。"],
    degraded: ["已降级", "表示改用较保守的处理；是否发生以本轮实际结果为准。"],
  },
} satisfies {
  [Key in keyof typeof ConversationProcessEnumValues]: Record<
    (typeof ConversationProcessEnumValues)[Key][number],
    Explanation
  >;
};

const fields = {
  today: ["今天日期", "服务端使用的今天日期，用于理解“今天”和“明天”等相对时间。"],
  tomorrow: ["明天日期", "按服务端时区计算的明天日期。"],
  timeZone: ["时区", "计算日期和时间时采用的地区时区。"],
  shortTermMemoryCount: ["短期消息数", "本轮分析使用的近期已完成消息数量，不是整段对话的全部消息数。"],
  longTermMemoryCount: ["长期记忆数", "本轮实际读取的有效长期记忆数量；为 0 也可能是未授权或记忆已关闭。"],
  contextSources: ["上下文来源", "本轮参考的背景类型。短期消息和会话摘要属于当前对话，长期记忆需要单独授权。"],
  safetyLevel: ["安全等级", "判断本轮请求需要多谨慎地回应，不是对用户本人的评价。"],
  category: ["安全分类", "本轮识别出的主要风险类型，用于确定回应边界。"],
  boundaryAction: ["边界动作", "安全检查后采取的处理方式，例如继续、温和设限或拒绝危险部分。"],
  riskTarget: ["风险对象", "风险表达主要指向谁；无法确定时显示未知。"],
  immediacy: ["紧迫程度", "判断现实危险是否可能很快发生，用于确定是否优先关注安全。"],
  allowMemoryExtraction: ["允许记忆候选", "安全检查是否允许本轮进入记忆候选流程；是也不代表已保存，还需通过其他检查。"],
  primary: ["主意图", "推测用户这句话最主要想做什么。"],
  secondary: ["次要意图", "同一句话中还包含的其他交流目的；没有补充意图时为空。"],
  confidence: ["置信度", "模型对意图判断的把握程度，范围 0–1；越大越有把握，不是准确率保证。"],
  userNeed: ["用户需求", "推测用户最希望得到什么，例如被听见、安慰或建议。"],
  requestedAgentAction: ["期望动作", "推测用户希望 Agent 具体怎样回应。"],
  relationshipSignal: ["关系信号", "本轮措辞中拉近、疏远或修复关系的线索，只表示当前推测。"],
  shouldClarify: ["需要澄清", "是否需要先问一个轻问题，避免误解用户的意思。"],
  primaryEmotion: ["主要情绪", "根据当前文本推测最明显的感受，不是对用户心理状态的确定判断。"],
  secondaryEmotions: ["次要情绪", "可能同时存在的其他感受，例如开心中带一点担忧。"],
  intensity: ["情绪强度", "情绪表现有多明显，范围 0–1；越大表示越强烈，不代表更危险。"],
  valence: ["情绪倾向", "整体感受偏正向、负向、中性还是混合；原术语叫情绪效价。"],
  arousal: ["激动程度", "情绪有多活跃或激动；开心和生气都可能很高，疲惫时可能很低。"],
  needsComfort: ["需要安慰", "是否建议先提供情绪支持，再处理事情本身。"],
  needsDeescalation: ["需要降温", "是否需要放缓表达，避免冲突或激动进一步升级。"],
  replyTone: ["回复语气", "本轮建议采用的语气，例如平静、温暖或轻松。"],
  stage: ["关系阶段", "结合历史互动估计当前熟悉程度，作为表达分寸的参考。"],
  relationshipDirection: ["关系变化", "当前字段展示的仍是关系阶段，不是与上一轮相比的升降结果。"],
  trustLevel: ["信任等级", "根据互动历史估计可以多熟悉地交流，不代表对现实信任的测量。"],
  stability: ["关系稳定性", "估计交流是稳定、正在加深，还是需要更谨慎地修复。"],
  boundaryMode: ["边界模式", "本轮应该多明确地保持分寸，例如自然交流、谨慎回应或清楚设限。"],
  intimacyPermission: ["亲近表达上限", "关系判断允许的熟悉程度上限，最终表达还会受到安全与回复策略限制。"],
  pacing: ["关系推进节奏", "决定保持、放慢还是适度增加了解，描述关系互动，不是打字速度。"],
  riskSignals: ["风险信号", "关系判断中需要留意的线索，例如历史较少、冲突或过度依赖。"],
  route: ["回应方向", "根据安全、意图和情绪选择整体处理方式，例如安慰、澄清或具体帮助。"],
  responseLength: ["回复长度", "本轮建议展开到什么程度，最终句数还受回复策略约束。"],
  shouldAskQuestion: ["追问", "是否允许补充问题；是表示可以问，不表示每次都必须问。"],
  shouldGiveAdvice: ["给建议", "是否适合提出做法；是表示可以给，具体数量由建议上限约束。"],
  shouldUsePetName: ["使用昵称", "是否允许使用符合当前关系与用户意愿的熟悉称呼。"],
  shouldMirrorEmotion: ["回应用户感受", "是否用自己的话接住感受，例如“听起来你今天很累”；否表示本轮不特别要求这一步。"],
  policy: ["回复策略", "把回应方向组合成具体表达规则，供模型组织本轮回复。"],
  sentenceBudget: ["句数范围", "希望回复包含的句数区间，例如 1–3 表示尽量用一到三句话表达。"],
  rhythm: ["表达节奏", "控制说话的表达方式和推进力度，例如安静陪着或聚焦问题；不控制逐字显示速度。"],
  openingMove: ["开场动作", "回复开头优先做什么，例如先安慰、回应感受或直接回答，不是固定开场白。"],
  intimacyLevel: ["表达亲近程度", "本轮措辞可以多熟悉亲近，不能超出角色与用户边界。"],
  questionLimit: ["最多追问", "本轮回复允许的问题数量上限；0 表示不追问。"],
  adviceLimit: ["最多建议", "本轮回复允许的建议数量上限；0 表示先不提做法。"],
  allowedMoves: ["允许动作", "本轮可以使用的表达方式，不要求把列表中的每一项都说一遍。"],
  forbiddenMoves: ["禁止动作", "本轮需要避免的表达，例如说教、连续追问或逼迫披露。"],
  memoryExtractionAllowed: ["允许记忆候选", "本轮是否允许进入记忆整理流程；最终是否写入以记忆状态为准。"],
  memoryStatus: ["记忆状态", "本次记忆处理的结果；后台处理中表示还未确认写入，回复完成不代表记忆也已完成。"],
  memoryWriteMode: ["记忆写入方式", "说明记忆何时处理；后台异步处理的结果可能晚于聊天回复。"],
  memoryWrittenCount: ["新增记忆数", "本轮实际提交的新记忆数量，不是当前 Agent 的全部记忆数量。"],
  sourceMessageLength: ["回复字符数", "提交给本轮记忆流程的已保存回复字符数，不是 Token 数量。"],
  status: ["检查状态", "规则检查的整体结果；通过表示未命中当前规则，不保证回复完全正确。"],
  sentenceCount: ["句子数量", "规则在回复中识别出的句子数量，用于与句数范围比较。"],
  questionCount: ["问题数量", "规则识别出的问句数量，用于检查是否超过追问上限。"],
  adviceCount: ["建议数量", "规则识别出的建议型表达数量，用于检查是否超过建议上限。"],
  violationCount: ["命中问题数", "本轮命中的检查规则数量，不是错误事实的数量。"],
  warmth: ["回应温度", "检查是否出现说教、过度解释或破坏角色感的表达；不是模型 temperature 参数。"],
  roleConsistency: ["角色一致性", "检查内部标签泄露、打破角色感等规则；不代表完整验证了所有角色设定。"],
  relevance: ["相关性", "当前主要通过句数和问题数等规则提示无必要展开，不是完整的语义相关性评分。"],
  boundaryAdherence: ["边界遵守", "检查过度亲密、擅自诊断、施压或无法兑现的现实承诺等表达。"],
  overLecture: ["说教程度", "检查是否命中说教、施压或过早给建议等规则。"],
  qualityAction: ["处理动作", "说明检查后是否调整回复；当前规则提示保留原文供查看，不会仅因提示自动改写。"],
} satisfies Record<ConversationProcessFieldKey, Explanation>;

export function getProcessFieldHelp(key: ConversationProcessFieldKey): ProcessHelp {
  const [label, description] = fields[key];
  const values = (enumHelp as Partial<Record<ConversationProcessFieldKey, ValueHelp>>)[key];
  return { label, description, values };
}

export function formatProcessFieldValue(field: ConversationProcessField): string {
  const { values } = getProcessFieldHelp(field.key);
  if (Array.isArray(field.value)) {
    return field.value.length
      ? field.value.map((value, index) => values?.[value]?.[0]
        ?? (Array.isArray(field.displayValue) ? field.displayValue[index] : undefined)
        ?? value).join("、")
      : "无";
  }
  if (field.value === null) return "暂无结果";
  if (typeof field.value === "boolean") return field.value ? "是" : "否";
  return values?.[String(field.value)]?.[0]
    ?? (typeof field.displayValue === "string" ? field.displayValue : String(field.value));
}
