import { loadSkillInstructions } from "./loader";
import { SkillExecutionError } from "./errors";
import type {
  SkillCandidate,
  SkillExecutionContext,
  SkillExecutionResult,
  SkillKind,
  SkillRunner,
} from "./types";

const promptSkillRunner: SkillRunner = {
  async run(candidate, context) {
    context.signal.throwIfAborted();
    const instruction = loadSkillInstructions(candidate);
    if (!instruction) {
      throw new SkillExecutionError(
        "SKILL_EXECUTION_FAILED",
        "Prompt Skill 没有可加载的指令资源",
      );
    }
    context.signal.throwIfAborted();
    const waitsForUser = candidate.version.manifest.session?.supported === true;
    return {
      systemInstructions: [instruction],
      completionStatus: waitsForUser ? "waiting_user" : "completed",
    };
  },
};

const unavailableRunner = (kind: SkillKind): SkillRunner => ({
  async run() {
    throw new SkillExecutionError(
      "SKILL_RUNTIME_UNSUPPORTED",
      `当前运行时尚未支持 ${kind} Skill`,
    );
  },
});

const runners: Record<SkillKind, SkillRunner> = {
  prompt: promptSkillRunner,
  workflow: unavailableRunner("workflow"),
  tool: unavailableRunner("tool"),
  background: unavailableRunner("background"),
};

export function getSkillRunner(kind: SkillKind) {
  return runners[kind];
}

export function skillInstructions(result: SkillExecutionResult) {
  return result.systemInstructions?.filter(Boolean).join("\n") ?? "";
}

