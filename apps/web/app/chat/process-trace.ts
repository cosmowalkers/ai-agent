import type { ConversationProcessEvent } from "@repo/contracts";

export type ProcessTrace = {
  turnId: string | null;
  nodes: Record<string, ConversationProcessEvent>;
  order: string[];
};

export const emptyProcessTrace: ProcessTrace = {
  turnId: null,
  nodes: {},
  order: [],
};

export function applyProcessEvent(
  current: ProcessTrace,
  event: ConversationProcessEvent,
): ProcessTrace {
  if (current.turnId && current.turnId !== event.turnId) return current;
  const key = event.stage;
  if (current.nodes[key] && current.nodes[key]!.sequence >= event.sequence) return current;
  const nodes = { ...current.nodes, [key]: event };
  return {
    turnId: event.turnId,
    nodes,
    order: current.order.includes(key) ? current.order : [...current.order, key],
  };
}
