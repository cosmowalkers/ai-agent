type SummaryMessage = {
  role: "user" | "assistant";
  content: string;
};

export function buildConversationSummary(params: {
  previousSummary: string | null;
  recentMessages: SummaryMessage[];
  userText: string;
  assistantText: string;
}) {
  const sourceLines = [
    params.previousSummary ? `既有摘要：${params.previousSummary}` : "",
    ...params.recentMessages
      .slice(-8)
      .map(
        (message) =>
          `${message.role === "user" ? "用户" : "Agent"}：${message.content}`,
      ),
    `用户：${params.userText}`,
    `Agent：${params.assistantText}`,
  ].filter(Boolean);

  return sourceLines.join("\n").replace(/\s+/g, " ").trim().slice(-1600);
}
