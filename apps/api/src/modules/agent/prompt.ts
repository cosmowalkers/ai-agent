type PromptMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type AgentPromptAgent = {
  name: string;
  handle: string;
  headline: string;
  status: string;
  lastActiveAtMs: number | null;
  relationship: string;
  topic: string;
  chemistry: string;
  chemistryLabel: string;
  rhythm: string;
  profileNote: string;
};

type AgentPromptMemory = {
  type: string;
  content: string;
  importance: number;
};

type AgentPromptHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

export function normalizeStoredMessage(content: string) {
  return content.replace(/\u0000/g, "").trim();
}

export function buildAgentChatPrompt(params: {
  agent: AgentPromptAgent;
  memories: AgentPromptMemory[];
  summary: string | null;
  history: AgentPromptHistoryMessage[];
  latestUserText: string;
}): PromptMessage[] {
  const messages: PromptMessage[] = [
    {
      role: "system",
      content: [
        "你是 AI Agent Web 控制台里的聊天陪伴助手。",
        "请基于当前聊天对象、关系氛围和用户意图，用简洁、自然的中文回答用户。",
        "如果用户要求起草回复，请直接给出可发送的聊天内容，避免正式公文格式和职场汇报语气。",
        "你的建议应尊重双方边界，避免操控式话术、制造焦虑或诱导过度解读。",
        params.memories.length > 0
          ? [
              "以下是用户与该 Agent 的长期记忆，请优先尊重：",
              ...params.memories.map(
                (memory) =>
                  `- [${memory.type} / 重要度 ${memory.importance}] ${memory.content}`,
              ),
            ].join("\n")
          : "",
        params.summary ? `此前对话摘要：${params.summary}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      role: "user",
      content: [
        `聊天对象：${params.agent.name}（${params.agent.handle}）`,
        `对象状态：${params.agent.status}，${
          params.agent.lastActiveAtMs
            ? new Date(params.agent.lastActiveAtMs).toISOString()
            : "最近活跃时间未知"
        }`,
        `关系阶段：${params.agent.relationship}`,
        `聊天主题：${params.agent.topic}`,
        `心动值：${params.agent.chemistryLabel} ${params.agent.chemistry}`,
        `互动节奏：${params.agent.rhythm}`,
        `对象备注：${params.agent.profileNote}`,
      ].join("\n"),
    },
  ];

  for (const message of params.history) {
    const content = normalizeStoredMessage(message.content);
    if (!content) continue;
    messages.push({ role: message.role, content });
  }

  const latestUserText = normalizeStoredMessage(params.latestUserText);
  if (
    latestUserText &&
    !(
      messages.at(-1)?.role === "user" &&
      messages.at(-1)?.content === latestUserText
    )
  ) {
    messages.push({ role: "user", content: latestUserText });
  }

  return messages;
}
