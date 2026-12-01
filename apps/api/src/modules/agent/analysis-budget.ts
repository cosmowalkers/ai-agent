export type AnalysisBudget = {
  readonly signal: AbortSignal;
  run<T>(
    stage: string,
    action: (signal: AbortSignal) => Promise<T>,
    fallback: () => T,
  ): Promise<T>;
  dispose(): void;
};

// Create once per turn and dispose in finally. Stage labels must be static
// internal identifiers; model inputs, responses and errors are never logged.
export function createAnalysisBudget(
  requestSignal: AbortSignal,
  timeoutMs = 20_000,
): AnalysisBudget {
  if (
    !Number.isFinite(timeoutMs) ||
    timeoutMs < 0 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new RangeError("Invalid analysis budget timeout");
  }

  const controller = new AbortController();
  const deadline = performance.now() + timeoutMs;
  const timeoutReason = new DOMException(
    "Analysis budget expired",
    "TimeoutError",
  );
  const disposedReason = new DOMException(
    "Analysis budget disposed",
    "AbortError",
  );
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cleanup() {
    clearTimeout(timer);
    timer = undefined;
    requestSignal.removeEventListener("abort", onRequestAbort);
  }

  function onRequestAbort() {
    cleanup();
    controller.abort(requestSignal.reason);
  }

  function expire() {
    cleanup();
    controller.abort(timeoutReason);
  }

  function checkActive() {
    // The request still wins if it was cancelled after the budget expired.
    requestSignal.throwIfAborted();
    if (!controller.signal.aborted && performance.now() >= deadline) expire();
    controller.signal.throwIfAborted();
  }

  if (requestSignal.aborted) {
    onRequestAbort();
  } else {
    requestSignal.addEventListener("abort", onRequestAbort, { once: true });
    timer = setTimeout(expire, timeoutMs);
  }

  return {
    signal: controller.signal,
    async run<T>(
      stage: string,
      action: (signal: AbortSignal) => Promise<T>,
      fallback: () => T,
    ): Promise<T> {
      const startedAt = performance.now();
      let outcome: "success" | "fallback" | "cancelled" | "error" = "error";
      let removeAbortListener = () => {};

      try {
        checkActive();
        const aborted = new Promise<never>((_, reject) => {
          const onAbort = () => reject(controller.signal.reason);
          controller.signal.addEventListener("abort", onAbort, { once: true });
          removeAbortListener = () =>
            controller.signal.removeEventListener("abort", onAbort);
        });
        // Attach the race before invoking the action, including sync throws.
        const actionResult = Promise.resolve().then(() => {
          checkActive();
          return action(controller.signal);
        });
        const result = await Promise.race([actionResult, aborted]);
        checkActive();
        outcome = "success";
        return result;
      } catch (error) {
        if (requestSignal.aborted) {
          outcome = "cancelled";
          throw requestSignal.reason;
        }
        if (
          controller.signal.aborted &&
          controller.signal.reason === timeoutReason
        ) {
          const result = fallback();
          if (requestSignal.aborted) {
            outcome = "cancelled";
            throw requestSignal.reason;
          }
          outcome = "fallback";
          return result;
        }
        outcome = controller.signal.aborted ? "cancelled" : "error";
        throw error;
      } finally {
        removeAbortListener();
        console.info("agent.analysis", {
          stage: /^[a-z][a-z0-9_-]{0,63}$/i.test(stage) ? stage : "analysis",
          elapsedMs: Math.round(performance.now() - startedAt),
          outcome,
        });
      }
    },
    dispose() {
      cleanup();
      // End pending races even when a provider ignores the supplied signal.
      controller.abort(disposedReason);
    },
  };
}
