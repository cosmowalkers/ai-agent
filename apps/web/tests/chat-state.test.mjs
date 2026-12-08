import assert from "node:assert/strict";
import test from "node:test";
import { mergeConversations, mergeThreadMessages, uiMessages } from "../app/chat/state.ts";
import {
  applyProcessEvent,
  emptyProcessTrace,
  finalizeProcessTrace,
  withMemoryWriteSummary,
} from "../app/chat/process-trace.ts";

const stored = (id, role, content, time, extra = {}) => ({
  id, role, content, createdAtMs: time, conversationId: "c", agentId: "a",
  status: "completed", clientMessageId: null, feedback: null, ...extra,
});

test("persisted memory results restore process details and update an already open trace", () => {
  const queued = { status: "queued", writtenCount: 0, summary: "后台处理中", updatedAtMs: 1000 };
  const restored = withMemoryWriteSummary(emptyProcessTrace, queued, "reply");
  assert.deepEqual(restored.order, ["memory"]);
  assert.equal(restored.nodes.memory.status, "running");
  const completed = withMemoryWriteSummary(restored, {
    ...queued, status: "written", writtenCount: 1, summary: "已保存生日", updatedAtMs: 2000,
  }, "reply");
  assert.equal(completed.nodes.memory.status, "completed");
  assert.equal(completed.nodes.memory.summary, "已保存生日");
  assert.equal(completed.nodes.memory.details.fields.find((field) => field.key === "memoryWrittenCount").value, 1);
  assert.deepEqual(completed.order, ["memory"]);
});
test("refresh retains all 47 loaded rows, updates by ID, and does not move existing rows", () => {
  const loaded = Array.from({ length: 47 }, (_, index) => ({ id: `${index}`, title: `row ${index}` }));
  const refreshed = mergeConversations(loaded, loaded.slice(0, 40).map((item) => ({ ...item, title: "updated" })));
  assert.equal(refreshed.length, 47);
  assert.deepEqual(refreshed.map((item) => item.id), loaded.map((item) => item.id));
  assert.equal(refreshed[0].title, "updated");
  assert.equal(refreshed[46].title, "row 46");
});

test("care merge is idempotent and retains local pending turns and older history", () => {
  const older = stored("old", "assistant", "earlier", 1);
  const care = stored("care", "assistant", "take a break", 2);
  const local = { id: "draft-turn", role: "user", parts: [{ type: "text", text: "still sending" }] };
  const current = [...uiMessages([older]), local];
  const result = mergeThreadMessages(mergeThreadMessages(current, [care]), [care]);
  assert.deepEqual(result.map((message) => message.id), ["old", "care", "draft-turn"]);
  assert.equal(result.at(-1), local);
  assert.equal(result[1].metadata.status, "completed");
});

test("finish reconciliation attaches actual IDs and status without duplicating live replies", () => {
  const user = stored("db-user", "user", "hello", 1, { clientMessageId: "client-user" });
  const reply = stored("db-reply", "assistant", "hello back", 2, { clientMessageId: "client-user:assistant" });
  const live = [
    { id: "client-user", role: "user", parts: [{ type: "text", text: "hello" }] },
    { id: "live-reply", role: "assistant", parts: [{ type: "text", text: "hello back" }] },
  ];
  const result = mergeThreadMessages(live, [user, reply]);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, "live-reply");
  assert.equal(result[1].metadata.id, "db-reply");
  assert.equal(result[1].metadata.status, "completed");
  const failed = mergeThreadMessages(result, [{ ...reply, status: "failed" }]);
  assert.equal(failed[1].metadata.status, "failed");
});

test("a completed retry replaces failed metadata without stealing an adjacent care message", () => {
  const user = stored("user", "user", "try again", 1, { clientMessageId: "client" });
  const failed = stored("failed", "assistant", "partial", 2, { status: "failed", clientMessageId: "client:assistant" });
  const care = stored("care", "assistant", "care after failure", 3);
  const complete = { ...failed, id: "completed-retry", status: "completed", content: "finished" };
  const current = uiMessages([user, failed, care]);
  const result = mergeThreadMessages(current, [user, complete, care]);
  assert.equal(result.length, 3);
  assert.equal(result[1].id, "failed");
  assert.equal(result[1].metadata.id, "completed-retry");
  assert.equal(result[1].metadata.status, "completed");
  assert.equal(result[2].metadata.id, "care");
});

test("fresh history may cover only the latest page without discarding older loaded messages", () => {
  const all = Array.from({ length: 80 }, (_, index) => stored(`${index}`, index % 2 ? "assistant" : "user", "text", index));
  const result = mergeThreadMessages(uiMessages(all), all.slice(40));
  assert.equal(result.length, 80);
  assert.deepEqual(result.map((message) => message.metadata.id), all.map((message) => message.id));
});

test("process trace is idempotent, keeps first stage order, and reports sequence gaps", () => {
  const event = (stage, sequence, status = "completed") => ({
    version: 1,
    turnId: "turn-1",
    sequence,
    stage,
    title: stage,
    status,
    summary: `${stage}-${sequence}`,
  });
  let trace = applyProcessEvent(emptyProcessTrace, event("generation", 4));
  trace = applyProcessEvent(trace, event("receive", 0));
  trace = applyProcessEvent(trace, event("safety", 2));
  assert.deepEqual(trace.order, ["receive", "safety", "generation"]);
  assert.deepEqual(trace.missingSequences, [1, 3]);
  const duplicate = applyProcessEvent(trace, event("safety", 1));
  assert.equal(duplicate.nodes.safety.sequence, 2);
  const otherTurn = applyProcessEvent(trace, { ...event("finish", 5), turnId: "turn-2" });
  assert.deepEqual(otherTurn, trace);
});

test("process trace counts every received event, not only the latest event per stage", () => {
  const event = (stage, sequence, status, assistantClientId = "client-user:assistant") => ({
    version: 1,
    turnId: "turn-1",
    assistantClientId,
    sequence,
    stage,
    title: stage,
    status,
    summary: `${stage}-${status}`,
  });
  let trace = emptyProcessTrace;
  trace = applyProcessEvent(trace, event("receive", 0, "started"));
  trace = applyProcessEvent(trace, event("receive", 1, "completed"));
  trace = applyProcessEvent(trace, event("context", 2, "started"));
  trace = applyProcessEvent(trace, event("context", 3, "completed"));

  assert.deepEqual(trace.order, ["receive", "context"]);
  assert.deepEqual(trace.missingSequences, []);
  assert.deepEqual(trace.seenSequences, [0, 1, 2, 3]);
  assert.equal(trace.assistantClientId, "client-user:assistant");
});

test("process trace keeps the earliest sequence when same-stage events arrive out of order", () => {
  const event = (stage, sequence) => ({
    version: 1,
    turnId: "turn-1",
    sequence,
    stage,
    title: stage,
    status: sequence === 1 ? "completed" : "started",
    summary: `${stage}-${sequence}`,
  });
  let trace = applyProcessEvent(emptyProcessTrace, event("context", 3));
  trace = applyProcessEvent(trace, event("receive", 4));
  trace = applyProcessEvent(trace, event("context", 2));
  assert.deepEqual(trace.order, ["context", "receive"]);
  assert.equal(trace.firstSequences.context, 2);
  assert.equal(trace.nodes.context.sequence, 3);
});

test("process trace can locally close an active node after stop or error", () => {
  const started = {
    version: 1,
    turnId: "turn-1",
    assistantClientId: "assistant-1",
    sequence: 0,
    stage: "generation",
    title: "回复生成",
    status: "started",
    summary: "正在生成",
  };
  const trace = applyProcessEvent(emptyProcessTrace, started);
  const canceled = finalizeProcessTrace(trace, "canceled", "回复已停止");
  assert.equal(canceled.nodes.generation.status, "canceled");
  assert.equal(canceled.nodes.generation.summary, "回复已停止");

  const failed = finalizeProcessTrace(trace, "failed", "回复生成失败");
  assert.equal(failed.nodes.generation.status, "failed");
  assert.equal(failed.nodes.generation.summary, "回复生成失败");
});
