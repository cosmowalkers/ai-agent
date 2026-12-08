import { and, eq, sql } from "drizzle-orm";
import { MemoryWriteSummarySchema, type MemoryWriteSummary } from "@repo/contracts";
import type { ApiDb } from "@/db/client";
import { agentConversationMessages } from "@/db/schema";

export function readMemoryWriteSummary(metadataJson: string | null): MemoryWriteSummary | null {
  try {
    const result = MemoryWriteSummarySchema.safeParse(JSON.parse(metadataJson ?? "{}").memoryWrite);
    if (!result.success) return null;
    if (result.data.status === "queued" && Date.now() - result.data.updatedAtMs > 35_000) {
      return { ...result.data, status: "failed", summary: "后台记忆处理结果未能及时确认，请刷新记忆列表查看是否已保存。" };
    }
    return result.data;
  } catch {
    return null;
  }
}

export async function saveMemoryWriteSummary(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  conversationId: string;
  assistantClientId: string;
  outcome: MemoryWriteSummary;
}) {
  const outcome = JSON.stringify(MemoryWriteSummarySchema.parse(params.outcome));
  await params.db.update(agentConversationMessages).set({
    metadataJson: sql`json_set(coalesce(${agentConversationMessages.metadataJson}, '{}'), '$.memoryWrite', json(${outcome}))`,
  }).where(and(
    eq(agentConversationMessages.userId, params.userId),
    eq(agentConversationMessages.agentId, params.agentId),
    eq(agentConversationMessages.conversationId, params.conversationId),
    eq(agentConversationMessages.clientMessageId, params.assistantClientId),
    eq(agentConversationMessages.role, "assistant"),
    eq(agentConversationMessages.status, "completed"),
  )).run();
}
