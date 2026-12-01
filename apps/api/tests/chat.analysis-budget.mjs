import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mock } from "node:test";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler"))("esbuild");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-analysis-budget-"));
const originalInfo = console.info;
const logs = [];
const budgets = [];

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function trackAbortListeners(signal) {
  const active = new Set();
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (type, listener, options) => {
    if (type === "abort") active.add(listener);
    return add(type, listener, options);
  };
  signal.removeEventListener = (type, listener, options) => {
    if (type === "abort") active.delete(listener);
    return remove(type, listener, options);
  };
  return active;
}

try {
  await build({
    entryPoints: [join(root, "src/modules/agent/analysis-budget.ts")],
    tsconfig: join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "analysis-budget.mjs"),
    logLevel: "silent",
  });
  const { createAnalysisBudget } = await import(
    pathToFileURL(join(temp, "analysis-budget.mjs"))
  );
  console.info = (...args) => logs.push(args);
  mock.timers.enable({ apis: ["setTimeout"] });
  let clock = 0;
  mock.method(performance, "now", () => clock);

  function tick(ms) {
    clock += ms;
    mock.timers.tick(ms);
  }

  function budget(request = new AbortController(), timeoutMs) {
    const value = createAnalysisBudget(request.signal, timeoutMs);
    budgets.push(value);
    return value;
  }

  const request = new AbortController();
  const requestListeners = trackAbortListeners(request.signal);
  const shared = budget(request, 20);
  const stageListeners = trackAbortListeners(shared.signal);
  assert.equal(requestListeners.size, 1);
  let fallbackCalls = 0;
  const fallback = () => {
    fallbackCalls += 1;
    return "fallback";
  };
  assert.equal(
    await shared.run(
      "safety",
      async (signal) => {
        assert.equal(signal, shared.signal);
        assert.equal(signal.aborted, false);
        return "safe";
      },
      fallback,
    ),
    "safe",
  );
  assert.equal(stageListeners.size, 0, "success removes the stage listener");

  tick(12);
  const delayed = deferred();
  let secondCalls = 0;
  const second = shared.run(
    "intent",
    () => {
      secondCalls += 1;
      return delayed.promise;
    },
    fallback,
  );
  await Promise.resolve();
  assert.equal(secondCalls, 1);
  assert.equal(stageListeners.size, 1);
  tick(7);
  assert.equal(shared.signal.aborted, false);
  tick(1);
  assert.equal(
    await second,
    "fallback",
    "stage two shares stage one's deadline",
  );
  assert.equal(shared.signal.reason.name, "TimeoutError");
  assert.equal(requestListeners.size, 0, "expiry removes the request listener");
  assert.equal(stageListeners.size, 0, "expiry removes the stage listener");
  assert.equal(fallbackCalls, 1);
  delayed.reject(new Error("late provider failure containing private text"));
  await Promise.resolve();
  let laterCalls = 0;
  assert.equal(
    await shared.run(
      "emotion",
      async () => {
        laterCalls += 1;
        return "unexpected";
      },
      fallback,
    ),
    "fallback",
  );
  assert.equal(laterCalls, 0, "expired budgets never start later model calls");

  const afterExpiryReason = new Error("request cancelled after expiry");
  request.abort(afterExpiryReason);
  await assert.rejects(
    shared.run(
      "relationship",
      async () => {
        laterCalls += 1;
      },
      fallback,
    ),
    (error) => error === afterExpiryReason,
  );
  assert.equal(fallbackCalls, 2, "request cancellation never falls back");
  assert.equal(laterCalls, 0);

  const cancelledRequest = new AbortController();
  const cancelledListeners = trackAbortListeners(cancelledRequest.signal);
  const cancelled = budget(cancelledRequest, 50);
  const pendingListeners = trackAbortListeners(cancelled.signal);
  const noncooperative = deferred();
  const pending = cancelled.run(
    "safety",
    () => noncooperative.promise,
    fallback,
  );
  await Promise.resolve();
  const cancellationReason = new DOMException(
    "Client disconnected",
    "AbortError",
  );
  cancelledRequest.abort(cancellationReason);
  await assert.rejects(pending, (error) => error === cancellationReason);
  assert.equal(cancelled.signal.reason, cancellationReason);
  assert.equal(cancelledListeners.size, 0);
  assert.equal(pendingListeners.size, 0);
  await assert.rejects(
    cancelled.run(
      "intent",
      async () => {
        laterCalls += 1;
      },
      fallback,
    ),
    (error) => error === cancellationReason,
  );
  assert.equal(laterCalls, 0);
  noncooperative.resolve("late success");

  const preCancelled = new AbortController();
  preCancelled.abort(new DOMException("Request timeout", "TimeoutError"));
  const preCancelledListeners = trackAbortListeners(preCancelled.signal);
  const preCancelledBudget = budget(preCancelled, 10);
  await assert.rejects(
    preCancelledBudget.run(
      "safety",
      async () => {
        laterCalls += 1;
      },
      fallback,
    ),
    (error) => error === preCancelled.signal.reason,
  );
  assert.equal(preCancelledListeners.size, 0);
  assert.equal(laterCalls, 0);

  const errorBudget = budget(undefined, 50);
  const errorListeners = trackAbortListeners(errorBudget.signal);
  for (const providerError of [
    new Error("provider credentials and private text"),
    new DOMException("Provider's own timeout", "TimeoutError"),
    new DOMException("Provider's own abort", "AbortError"),
  ]) {
    await assert.rejects(
      errorBudget.run(
        "safety",
        async () => {
          throw providerError;
        },
        fallback,
      ),
      (error) => error === providerError,
    );
    assert.equal(errorListeners.size, 0);
  }
  const syncError = new Error("synchronous provider failure");
  await assert.rejects(
    errorBudget.run(
      "intent",
      () => {
        throw syncError;
      },
      fallback,
    ),
    (error) => error === syncError,
  );

  const disposalRequest = new AbortController();
  const disposalListeners = trackAbortListeners(disposalRequest.signal);
  const disposed = budget(disposalRequest, 30);
  const disposalStageListeners = trackAbortListeners(disposed.signal);
  const disposalPending = disposed.run(
    "safety",
    () => deferred().promise,
    fallback,
  );
  await Promise.resolve();
  disposed.dispose();
  disposed.dispose();
  await assert.rejects(disposalPending, { name: "AbortError" });
  assert.equal(disposalListeners.size, 0);
  assert.equal(disposalStageListeners.size, 0);
  await assert.rejects(
    disposed.run(
      "intent",
      async () => {
        laterCalls += 1;
      },
      fallback,
    ),
    { name: "AbortError" },
  );
  assert.equal(laterCalls, 0);

  const beforeInvocationRequest = new AbortController();
  const beforeInvocation = budget(beforeInvocationRequest, 30);
  const beforeInvocationPending = beforeInvocation.run(
    "safety",
    async () => {
      laterCalls += 1;
    },
    fallback,
  );
  beforeInvocationRequest.abort(cancellationReason);
  await assert.rejects(
    beforeInvocationPending,
    (error) => error === cancellationReason,
  );
  assert.equal(
    laterCalls,
    0,
    "cancellation before invocation prevents the action",
  );

  const simultaneousRequest = new AbortController();
  const simultaneous = budget(simultaneousRequest, 5);
  const simultaneousPending = simultaneous.run(
    "safety",
    () => deferred().promise,
    fallback,
  );
  await Promise.resolve();
  tick(5);
  simultaneousRequest.abort(cancellationReason);
  await assert.rejects(
    simultaneousPending,
    (error) => error === cancellationReason,
  );

  const zero = budget(undefined, 0);
  assert.equal(
    await zero.run(
      "safety",
      async () => {
        laterCalls += 1;
      },
      fallback,
    ),
    "fallback",
  );
  assert.equal(laterCalls, 0);

  const defaultBudget = budget();
  tick(19_999);
  assert.equal(defaultBudget.signal.aborted, false);
  tick(1);
  assert.equal(defaultBudget.signal.reason.name, "TimeoutError");

  const fallbackError = new Error("fallback failure");
  await assert.rejects(
    zero.run(
      "safety",
      async () => "unexpected",
      () => {
        throw fallbackError;
      },
    ),
    (error) => error === fallbackError,
  );

  const lateTimer = budget(undefined, 5);
  clock += 5;
  assert.equal(
    await lateTimer.run(
      "intent",
      async () => {
        laterCalls += 1;
      },
      () => "fallback",
    ),
    "fallback",
  );
  assert.equal(
    laterCalls,
    0,
    "elapsed deadlines apply before the timer callback runs",
  );

  const fallbackCancellationRequest = new AbortController();
  const fallbackCancellation = budget(fallbackCancellationRequest, 0);
  await assert.rejects(
    fallbackCancellation.run(
      "safety",
      async () => "unexpected",
      () => {
        fallbackCancellationRequest.abort(cancellationReason);
        return "fallback";
      },
    ),
    (error) => error === cancellationReason,
  );

  const logBudget = budget(undefined, 5);
  await logBudget.run(
    "private text, credentials: secret",
    async () => "private",
    fallback,
  );
  assert.equal(logs.at(-1)[1].stage, "analysis");

  for (const timeout of [-1, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => createAnalysisBudget(new AbortController().signal, timeout),
      RangeError,
    );
  }
  assert.equal(fallbackCalls, 3);
  assert.ok(logs.some(([, details]) => details.outcome === "success"));
  assert.ok(logs.some(([, details]) => details.outcome === "fallback"));
  assert.ok(logs.some(([, details]) => details.outcome === "cancelled"));
  assert.ok(logs.some(([, details]) => details.outcome === "error"));
  for (const [label, details] of logs) {
    assert.equal(label, "agent.analysis");
    assert.deepEqual(Object.keys(details).sort(), [
      "elapsedMs",
      "outcome",
      "stage",
    ]);
    assert.ok(Number.isFinite(details.elapsedMs) && details.elapsedMs >= 0);
  }
  assert.doesNotMatch(
    JSON.stringify(logs),
    /private|credentials|Client|disconnected/,
  );
  originalInfo("Analysis budget tests passed");
} finally {
  for (const value of budgets) value.dispose();
  mock.timers.reset();
  mock.restoreAll();
  console.info = originalInfo;
  await rm(temp, { recursive: true, force: true });
}
