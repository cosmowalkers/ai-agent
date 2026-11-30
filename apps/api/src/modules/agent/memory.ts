import { and, eq } from "drizzle-orm";
import type { ApiDb } from "@/db/client";
import { agentMemories } from "@/db/schema";
import { findUserAgentCompanionOwner, insertAgentMemory } from "./repository";

export type CandidateAgentMemory = {
  type: string;
  content: string;
  importance: number;
};

const REMEMBER_PREFIX = /^(?:请)?记住(?:这件事)?[，,:：\s]*/;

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

export function extractCandidateMemories(params: { userText: string }) {
  const normalizedUserText = params.userText
    .normalize("NFKC")
    .replace(/\u0000/g, "")
    .trim();
  const candidates: CandidateAgentMemory[] = [];

  if (
    !normalizedUserText ||
    /(?:不要|别|不用|不必)(?:帮我|为我)?(?:记住|记录|保存)|忘掉|忘记/.test(
      normalizedUserText,
    )
  ) {
    return candidates;
  }

  // Store individual user assertions, not whole turns or assistant guesses.
  // Questions, negated consent and oversized statements are not stable facts.
  for (const statement of normalizedUserText.match(
    /[^。！？!?\n]+[。！？!?\n]*/g,
  ) ?? []) {
    if (/[?？]/.test(statement)) continue;
    const text = statement.replace(/[。！？!?\n]+$/, "").trim();
    if (!text) continue;
    const explicit = REMEMBER_PREFIX.test(text);
    const content = text.replace(REMEMBER_PREFIX, "").trim();
    if (
      !content ||
      content.length > 500 ||
      (!explicit &&
        !/^我(?:不喜欢|喜欢|习惯|偏好|正在|的目标)|^以后.{0,12}(?:请|希望|不要)/.test(
          content,
        ))
    )
      continue;
    candidates.push({
      type: classifyMemoryType(content),
      content,
      importance: explicit || /不要|不喜欢|边界|以后/.test(content) ? 5 : 3,
    });
    if (candidates.length === 2) break;
  }

  return candidates;
}
function memoryKey(content: string) {
  return content
    .normalize("NFKC")
    .replace(REMEMBER_PREFIX, "")
    .replace(/[\s，。！？、,.!?:：;；]+/g, "")
    .toLowerCase();
}

export async function rememberUserFacts(params: {
  db: ApiDb;
  userId: string;
  agentId: string;
  userText: string;
  sourceMessageId: string;
}) {
  const { db, userId, agentId } = params;
  const agent = await findUserAgentCompanionOwner(db, { userId, agentId });
  if (!agent?.memoryEnabled) return;
  const candidates = extractCandidateMemories({ userText: params.userText });
  if (!candidates.length) return;
  const existing = await db
    .select({ content: agentMemories.content })
    .from(agentMemories)
    .where(
      and(eq(agentMemories.userId, userId), eq(agentMemories.agentId, agentId)),
    )
    .all();
  const known = new Set(existing.map((row) => memoryKey(row.content)));
  for (const candidate of candidates) {
    const key = memoryKey(candidate.content);
    if (known.has(key)) continue;
    await insertAgentMemory({
      db,
      userId,
      agentId,
      ...candidate,
      id: crypto.randomUUID(),
      sourceMessageId: params.sourceMessageId,
      nowMs: Date.now(),
    });
    known.add(key);
  }
}
