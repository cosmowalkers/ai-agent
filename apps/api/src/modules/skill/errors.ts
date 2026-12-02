export type SkillErrorCode =
  | "SKILL_ABORTED"
  | "SKILL_TIMEOUT"
  | "SKILL_VERSION_INVALID"
  | "SKILL_RUNTIME_UNSUPPORTED"
  | "SKILL_POLICY_DENIED"
  | "SKILL_SESSION_CONFLICT"
  | "SKILL_EXECUTION_FAILED";

export class SkillExecutionError extends Error {
  constructor(
    readonly code: SkillErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SkillExecutionError";
  }
}

export function toSkillError(error: unknown): SkillExecutionError {
  if (error instanceof SkillExecutionError) return error;
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return new SkillExecutionError("SKILL_TIMEOUT", "Skill 执行超时", {
      cause: error,
    });
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    return new SkillExecutionError("SKILL_ABORTED", "Skill 已取消", {
      cause: error,
    });
  }
  return new SkillExecutionError("SKILL_EXECUTION_FAILED", "Skill 执行失败", {
    cause: error,
  });
}

