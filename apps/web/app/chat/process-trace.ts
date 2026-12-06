import type { ConversationProcessEvent } from "@repo/contracts";

export type ProcessTrace = {
  turnId: string | null;
  nodes: Record<string, ConversationProcessEvent>;
  order: string[];
  missingSequences: number[];
  firstSequences: Record<string, number>;
};

export const emptyProcessTrace: ProcessTrace = {
  turnId: null,
  nodes: {},
  order: [],
  missingSequences: [],
  firstSequences: {},
};

export function applyProcessEvent(
  current: ProcessTrace,
  event: ConversationProcessEvent,
): ProcessTrace {
  if (current.turnId && current.turnId !== event.turnId) return current;
  const key = event.stage;
  if (current.nodes[key] && current.nodes[key]!.sequence >= event.sequence) {
    const firstSequences = { ...current.firstSequences };
    if (firstSequences[key] === undefined || event.sequence < firstSequences[key]!) {
      firstSequences[key] = event.sequence;
      const orderedNodes = Object.values(current.nodes).sort(
        (a, b) => (firstSequences[a.stage] ?? a.sequence) - (firstSequences[b.stage] ?? b.sequence),
      );
      const sequences = orderedNodes.map((node) => node.sequence);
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
        ...current,
        order: orderedNodes.map((node) => node.stage),
        missingSequences,
        firstSequences,
      };
    }
    return current;
  }
  const nodes = { ...current.nodes, [key]: event };
  const firstSequences = { ...current.firstSequences };
  if (firstSequences[key] === undefined) firstSequences[key] = event.sequence;
  const orderedNodes = Object.values(nodes).sort(
    (a, b) => (firstSequences[a.stage] ?? a.sequence) - (firstSequences[b.stage] ?? b.sequence),
  );
  const sequences = orderedNodes.map((node) => node.sequence);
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
    turnId: event.turnId,
    nodes,
    order: orderedNodes.map((node) => node.stage),
    missingSequences,
    firstSequences,
  };
}
