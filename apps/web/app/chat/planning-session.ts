import type { SkillSessionSummary } from "@repo/contracts";

export function shouldDisplayPlanningSession(
  session: SkillSessionSummary,
  conversationId: string | null,
) {
  if (session.conversationId !== conversationId) return false;
  if (session.status === "active" || session.status === "waiting_user") return true;
  return session.status === "completed" && Boolean(session.planning?.plan);
}
