import type { ApiBindings } from "@/types";

export function isAllowedWebOrigin(
  origin: string | undefined,
  bindings: Pick<ApiBindings, "WEB_ORIGIN" | "WEB_ADDITIONAL_ORIGINS">,
): boolean {
  if (!origin) return false;
  return [
    bindings.WEB_ORIGIN,
    ...(bindings.WEB_ADDITIONAL_ORIGINS?.split(",").map((value) =>
      value.trim(),
    ) ?? []),
  ].includes(origin);
}
