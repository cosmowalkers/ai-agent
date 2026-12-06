import assert from "node:assert/strict";
import test from "node:test";
import { mergeConversations, mergeThreadMessages, uiMessages } from "../app/chat/state.ts";
import { applyProcessEvent, emptyProcessTrace } from "../app/chat/process-trace.ts";

const stored = (id, role, content, time, extra = {}) => ({
  id, role, content, createdAtMs: time, conversationId: "c", agentId: "a",
  status: "completed", clientMessageId: null, feedback: null, ...extra,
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
