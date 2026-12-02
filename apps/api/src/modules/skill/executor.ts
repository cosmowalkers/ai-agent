import { SkillManifestSchema } from "./types";
import { SkillExecutionError, toSkillError } from "./errors";
import { getSkillRunner } from "./runners";
import type {
  SkillCandidate,
  SkillExecutionContext,
  SkillExecutionResult,
} from "./types";

const DEFAULT_PROMPT_TIMEOUT_MS = 2_000;

function assertFixedVersion(candidate: SkillCandidate) {
  const manifest = SkillManifestSchema.safeParse(candidate.version.manifest);
  if (!manifest.success ||
    candidate.version.skillId !== candidate.definition.id ||
    manifest.data.id !== candidate.definition.id ||
    manifest.data.version !== candidate.version.version) {
    throw new SkillExecutionError(
      "SKILL_VERSION_INVALID",
      "Skill 版本合同校验失败",
    );
  }
}

function executionSignal(params: {
  signal: AbortSignal;
  timeoutMs: number;
}) {
  return AbortSignal.any([
    params.signal,
    AbortSignal.timeout(params.timeoutMs),
  ]);
}

export async function executeSkill(params: {
  candidate: SkillCandidate;
  context: SkillExecutionContext;
  timeoutMs?: number;
}): Promise<SkillExecutionResult> {
  assertFixedVersion(params.candidate);
  const signal = executionSignal({
    signal: params.context.signal,
    timeoutMs: params.timeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS,
  });
  const runner = getSkillRunner(params.candidate.version.manifest.kind);
  try {
    signal.throwIfAborted();
    const result = await runner.run(params.candidate, {
      ...params.context,
      signal,
    });
    signal.throwIfAborted();
    return result;
  } catch (error) {
    throw toSkillError(error);
  }
}

export function skillExecutionTimeoutMs(candidate: SkillCandidate) {
  return candidate.version.manifest.kind === "prompt"
    ? DEFAULT_PROMPT_TIMEOUT_MS
    : 10_000;
}

