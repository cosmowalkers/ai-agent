export type CandidateAgentMemory = {
  type: string;
  content: string;
  importance: number;
};

function classifyMemoryType(text: string) {
  if (/不喜欢|不要|避免|边界|压力|操控|套路/.test(text)) {
    return "边界";
  }

  if (/喜欢|偏好|更希望|倾向|习惯/.test(text)) {
    return "偏好";
  }

  if (/目标|想要|希望|正在/.test(text)) {
    return "关系目标";
  }

  return "对话风格";
}

export function extractCandidateMemories(params: {
  userText: string;
  assistantText: string;
}) {
  const normalizedUserText = params.userText.replace(/\u0000/g, "").trim();
  const candidates: CandidateAgentMemory[] = [];

  if (!normalizedUserText) {
    return candidates;
  }

  const shouldRemember =
    /我|不喜欢|喜欢|希望|想要|以后|记住|别|不要|需要|习惯|倾向/.test(
      normalizedUserText,
    );

  if (!shouldRemember) {
    return candidates;
  }

  candidates.push({
    type: classifyMemoryType(normalizedUserText),
    content: normalizedUserText.slice(0, 500),
    importance: /记住|不要|不喜欢|边界|以后/.test(normalizedUserText) ? 5 : 3,
  });

  return candidates;
}
