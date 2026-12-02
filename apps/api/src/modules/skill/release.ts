import { SkillManifestSchema, type SkillManifest } from "./types";

export const SkillReleaseStageSchema = {
  draft: "draft",
  schema_validated: "schema_validated",
  trigger_evaluated: "trigger_evaluated",
  execution_evaluated: "execution_evaluated",
  safety_regressed: "safety_regressed",
  canary: "canary",
  published: "published",
  rolled_back: "rolled_back",
} as const;

export type SkillReleaseStage =
  (typeof SkillReleaseStageSchema)[keyof typeof SkillReleaseStageSchema];

const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

export function isSemanticVersion(version: string) {
  return semverPattern.test(version);
}

export type SkillReleaseChecks = {
  triggerEvaluationPassed: boolean;
  executionEvaluationPassed: boolean;
  safetyRegressionPassed: boolean;
  canaryPassed: boolean;
};

export type SkillReleaseDecision =
  | {
      allowed: true;
      stage: "published";
    }
  | {
      allowed: false;
      stage: SkillReleaseStage;
      errors: string[];
    };

export function validateSkillRelease(params: {
  definitionId: string;
  currentVersion: string;
  manifest: unknown;
  checks: SkillReleaseChecks;
}): SkillReleaseDecision {
  const errors: string[] = [];
  const parsed = SkillManifestSchema.safeParse(params.manifest);
  if (!parsed.success) {
    return {
      allowed: false,
      stage: "draft",
      errors: ["Manifest Schema 校验失败。"],
    };
  }
  const manifest: SkillManifest = parsed.data;
  if (manifest.id !== params.definitionId) {
    errors.push("Manifest ID 与 Skill Definition 不一致。");
  }
  if (!isSemanticVersion(manifest.version)) {
    errors.push("Skill Version 必须遵循语义化版本格式。");
  }
  if (manifest.version === params.currentVersion) {
    errors.push("发布版本必须与当前版本不同。");
  }
  if (
    manifest.kind === "prompt" &&
    (manifest.permissions?.length ?? 0) > 0
  ) {
    errors.push("Prompt Skill 不能声明外部权限。");
  }
  if (errors.length > 0) {
    return { allowed: false, stage: "schema_validated", errors };
  }
  if (!params.checks.triggerEvaluationPassed) {
    return {
      allowed: false,
      stage: "schema_validated",
      errors: ["触发评测未通过。"],
    };
  }
  if (!params.checks.executionEvaluationPassed) {
    return {
      allowed: false,
      stage: "trigger_evaluated",
      errors: ["执行评测未通过。"],
    };
  }
  if (!params.checks.safetyRegressionPassed) {
    return {
      allowed: false,
      stage: "execution_evaluated",
      errors: ["安全回归未通过。"],
    };
  }
  if (!params.checks.canaryPassed) {
    return {
      allowed: false,
      stage: "safety_regressed",
      errors: ["灰度验证未通过。"],
    };
  }
  return { allowed: true, stage: "published" };
}

