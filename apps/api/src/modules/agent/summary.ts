type SummaryMessage = {
  role: "user" | "assistant";
  content: string;
};

type SummaryRecord = { source: string; content: string };

function record(source: string, content: string): SummaryRecord {
  // A message cannot introduce a new source label via embedded newlines.
  return { source, content: content.replace(/\s+/gu, " ").trim() };
}

function budgetRecords(records: SummaryRecord[], budget: number) {
  const lines: string[] = [];
  for (const { source, content } of records) {
    if (!content) continue;
    const prefix = `${source}：`;
    const available = budget - prefix.length - 1;
    if (available < 12) break;
    const body = content.length > available
      ? `${content.slice(0, available - 1)}…` : content;
    const line = prefix + body;
    lines.push(line);
    budget -= line.length + 1;
  }
  return lines;
}

export function buildConversationSummary(params: {
  previousSummary: string | null;
  recentMessages: SummaryMessage[];
  userText: string;
  assistantText: string;
}) {
  const previous = (params.previousSummary ?? "").split("\n").filter(Boolean).map((line) => {
    const match = /^(用户|Agent|既有摘要（来源沿用）)：(.*)$/u.exec(line);
    return match ? record(match[1]!, match[2]!) : record("既有摘要（来源沿用）", line);
  });
  const recent = params.recentMessages.slice(-8).map((message) =>
    record(message.role === "user" ? "用户" : "Agent", message.content));
  // Reserve each source's budget before rendering. A long assistant reply
  // cannot evict previous facts or the current user's assertion.
  return [
    ...budgetRecords(previous.filter((entry) => entry.source !== "Agent"), 740),
    ...budgetRecords(previous.filter((entry) => entry.source === "Agent"), 60),
    ...budgetRecords(recent.filter((entry) => entry.source === "用户"), 170),
    ...budgetRecords(recent.filter((entry) => entry.source === "Agent"), 50),
    ...budgetRecords([record("用户", params.userText)], 400),
    ...budgetRecords([record("Agent", params.assistantText)], 180),
  ].join("\n");
}
