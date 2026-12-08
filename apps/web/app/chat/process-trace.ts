import type { ConversationProcessEvent, MemoryWriteSummary } from "@repo/contracts";

export type ProcessTrace = {
  turnId: string | null;
  assistantClientId: string | null;
  nodes: Record<string, ConversationProcessEvent>;
  order: string[];
  missingSequences: number[];
  firstSequences: Record<string, number>;
  seenSequences: number[];
};

export const emptyProcessTrace: ProcessTrace = {
  turnId: null,
  assistantClientId: null,
  nodes: {},
  order: [],
  missingSequences: [],
  firstSequences: {},
  seenSequences: [],
};

export function withMemoryWriteSummary(
  trace: ProcessTrace,
  outcome: MemoryWriteSummary | null | undefined,
  messageId: string,
): ProcessTrace {
  if (!outcome) return trace;
  const previous = trace.nodes.memory;
  const statusLabels = { queued: "后台处理中", written: "已写入", skipped: "未新增", rejected: "未写入", failed: "处理失败" };
  const startedAtMs = previous?.startedAtMs ?? (outcome.status === "queued" ? outcome.updatedAtMs : undefined);
  return applyProcessEvent({ ...trace, turnId: trace.turnId ?? messageId }, {
    version: 1,
    turnId: trace.turnId ?? messageId,
    assistantClientId: trace.assistantClientId ?? messageId,
    sequence: Math.max(-1, ...trace.seenSequences) + 1,
    stage: "memory",
    title: "记忆处理",
    status: outcome.status === "queued" ? "running" : outcome.status === "failed" ? "failed" : "completed",
    summary: outcome.summary,
    ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    ...(outcome.status === "queued" ? {} : {
      completedAtMs: outcome.updatedAtMs,
      ...(startedAtMs !== undefined ? { durationMs: Math.max(0, outcome.updatedAtMs - startedAtMs) } : {}),
    }),
    details: {
      ...previous?.details,
      conclusion: outcome.summary,
      fields: [
        ...(previous?.details?.fields ?? []).filter((field) => !["memoryStatus", "memoryWrittenCount", "memoryWriteMode"].includes(field.key)),
        { key: "memoryStatus", label: "记忆状态", value: outcome.status, displayValue: statusLabels[outcome.status] },
        { key: "memoryWrittenCount", label: "新增记忆条数", value: outcome.status === "queued" ? null : outcome.writtenCount, displayValue: outcome.status === "queued" ? "待确认" : `${outcome.writtenCount} 条` },
        { key: "memoryWriteMode", label: "写入方式", value: "background", displayValue: "回复完成后后台处理" },
      ],
    },
  });
}

function rebuildTraceIndex(
  nodes: Record<string, ConversationProcessEvent>,
  firstSequences: Record<string, number>,
  seenSequences: number[],
) {
  const orderedNodes = Object.values(nodes).sort(
    (a, b) =>
      (firstSequences[a.stage] ?? a.sequence) -
        (firstSequences[b.stage] ?? b.sequence) ||
      a.stage.localeCompare(b.stage),
  );
  const sequences = [...new Set(seenSequences)].sort((a, b) => a - b);
  const missingSequences: number[] = [];
  for (
    let sequence = sequences[0] ?? 0;
    sequence < (sequences.at(-1) ?? sequence);
    sequence += 1
  ) {
    if (!sequences.includes(sequence)) missingSequences.push(sequence);
    if (missingSequences.length >= 32) break;
  }
  return {
    order: orderedNodes.map((node) => node.stage),
    missingSequences,
  };
}

export function applyProcessEvent(
  current: ProcessTrace,
  event: ConversationProcessEvent,
): ProcessTrace {
  if (current.turnId && current.turnId !== event.turnId) return current;
  const key = event.stage;
  const nodes =
    current.nodes[key] && current.nodes[key]!.sequence >= event.sequence
      ? current.nodes
      : { ...current.nodes, [key]: event };
  const firstSequences = { ...current.firstSequences };
  if (
    firstSequences[key] === undefined ||
    event.sequence < firstSequences[key]!
  ) {
    firstSequences[key] = event.sequence;
  }
  const seenSequences = current.seenSequences.includes(event.sequence)
    ? current.seenSequences
    : [...current.seenSequences, event.sequence]
      .sort((a, b) => a - b)
      .slice(-1024);
  const index = rebuildTraceIndex(nodes, firstSequences, seenSequences);
  return {
    ...current,
    turnId: event.turnId,
    assistantClientId:
      event.assistantClientId ?? current.assistantClientId ?? null,
    nodes,
    ...index,
    firstSequences,
    seenSequences,
  };
}

export function finalizeProcessTrace(
  current: ProcessTrace,
  status: Exclude<ConversationProcessEvent["status"], "started" | "running">,
  summary: string,
): ProcessTrace {
  const activeStage = [...current.order]
    .reverse()
    .find((stage) => {
      const node = current.nodes[stage];
      return node?.status === "started" || node?.status === "running";
    });
  if (!activeStage) return current;
  const node = current.nodes[activeStage];
  if (!node) return current;
  const completedAtMs = Date.now();
  const nodes = {
    ...current.nodes,
    [activeStage]: {
      ...node,
      status,
      summary: summary.slice(0, 240),
      completedAtMs,
      ...(node.startedAtMs !== undefined
        ? { durationMs: Math.max(0, completedAtMs - node.startedAtMs) }
        : {}),
    },
  };
  return {
    ...current,
    nodes,
    ...rebuildTraceIndex(nodes, current.firstSequences, current.seenSequences),
  };
}
