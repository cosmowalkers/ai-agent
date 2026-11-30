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
    return "目标";
  }

  return "日常";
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

  const shouldRemember = /记住|我(不喜欢|喜欢|习惯|偏好|正在|的目标)|以后.{0,12}(请|希望|不要)/.test(normalizedUserText);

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
