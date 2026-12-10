// Browser-only RPC fixture: every /rpc request is intercepted before authentication.
(() => {
  const originalFetch = window.fetch.bind(window);
  const now = Date.now();
  const conversation = (index) => ({
    id: `c${index}`, agentId: "test-agent", title: `Synthetic conversation ${index}`,
    messageCount: 2, updatedAtMs: now - index * 1000, relationship: "轻松聊天",
    lastMessage: "A synthetic sidebar preview with enough text to test the line clamp",
    hasUnreadCareEvent: index === 0 && fixture.unread,
  });
  const message = (id, role, content, time, extra = {}) => ({
    id, role, content, createdAtMs: time, status: "completed", feedback: null,
    agentId: "test-agent", conversationId: "c0", clientMessageId: null, ...extra,
  });
  const fixture = window.__webAudit = {
    requests: [], failMemory: false, failEvents: false, failPlan: false,
    memories: [{
      id: "preset-memory",
      agentId: "test-agent",
      type: "preset_family",
      content: "[family_context] 周野18岁，是高三学生。",
      importance: 5,
      status: "active",
      sourceMessageId: null,
      sourceExcerpt: null,
      sourceCreatedAtMs: null,
      createdAtMs: now,
      updatedAtMs: now,
    }],
    holdSave: false, holdGenerate: false, holdFeedback: false, holdAssistantMessage: false, holdTextDelta: false, unread: false, events: [],
    skillSessions: [], skillRuns: [], skillPermissionGrants: [],
    plan: { id: "plan", agentId: "test-agent", enabled: true, frequency: "daily",
      preferredTime: "21:30", scenes: ["night"], tone: "gentle", customPrompt: null },
    histories: { c0: [
      message("u0", "user", "A synthetic question", now - 3000, { clientMessageId: "client-u0" }),
      message("a0", "assistant", "A completed synthetic answer", now - 2000, { clientMessageId: "client-u0:assistant" }),
      message("u1", "user", "Retry this synthetic question", now - 1000, { clientMessageId: "client-u1" }),
      message("a1", "assistant", "An interrupted synthetic answer", now, { status: "failed", clientMessageId: "client-u1:assistant" }),
    ], c1: Array.from({ length: 82 }, (_, index) => message(
      `legacy-history-${index}`, index % 2 ? "assistant" : "user",
      index % 2 ? `History reply ${index}\n\nA paragraph with enough content to wrap across several lines in this conversation.\n\n- First detail\n- Second detail` :
        `History question ${index}: keep this message in the same visible position while earlier messages load.`,
      now - (82 - index) * 1000, { conversationId: "c1" },
    )) },
  };
  const json = (data, status = 200) => new Response(JSON.stringify(status < 400 ?
    { ok: true, data, meta: { requestId: "synthetic", timestamp: new Date().toISOString() } } :
    { ok: false, error: { code: "TEST.FAILURE", message: data } }), { status, headers: { "content-type": "application/json" } });
  const wait = async (flag) => {
    while (fixture[flag]) await new Promise((resolve) => setTimeout(resolve, 20));
  };
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, "");
    if (!path.startsWith("/rpc/")) return originalFetch(input, init);
    const payload = request.method === "POST" || request.method === "PATCH" ? await request.clone().json().catch(() => ({})) : null;
    fixture.requests.push({ path, method: request.method, query: url.search, payload });
    if (path === "/rpc/user/profile") return json({ id: "synthetic", name: "Synthetic QA", email: "qa@example.test" });
    if (path === "/rpc/chat/workspace") return json({ agentId: "test-agent", memoryEnabled: true });
    if (path === "/rpc/skills/catalog") return json({
      skills: [
        { id: "active-listening", version: "1.0.0", name: "主动倾听", description: "先接住感受，暂时不急着给建议。", kind: "prompt", scopes: ["single_chat"], triggerExamples: ["你先听我说，别急着给建议"], enabled: true, available: true, permissionCodes: [] },
        { id: "decision-clarifier", version: "1.0.0", name: "决策澄清", description: "梳理选项、约束和取舍。", kind: "prompt", scopes: ["single_chat"], triggerExamples: ["两个工作机会我很纠结"], enabled: true, available: true, permissionCodes: [] },
        { id: "goal-breakdown", version: "1.0.0", name: "目标拆解", description: "把目标变成现在能开始的步骤。", kind: "prompt", scopes: ["single_chat"], triggerExamples: ["帮我把学习目标拆成步骤"], enabled: true, available: true, permissionCodes: [] },
        { id: "long-term-goal-planning", version: "1.0.0", name: "长期目标规划", description: "分多轮收集信息，形成阶段计划。", kind: "workflow", scopes: ["single_chat"], triggerExamples: ["规划未来三个月的英语学习目标"], enabled: true, available: true, permissionCodes: [] },
        { id: "memory-recall", version: "1.0.0", name: "记忆检索", description: "读取当前 Agent 的长期记忆。", kind: "tool", scopes: ["single_chat"], triggerExamples: ["你还记得我喜欢什么吗"], enabled: true, available: true, permissionCodes: ["memory:read"] },
      ],
    });
    if (path === "/rpc/chat/model-test" && request.method === "POST") {
      return json({ connected: true, providerName: payload.providerName || "自定义服务", model: payload.model });
    }
    if (path === "/rpc/skills/sessions") {
      const conversationId = url.searchParams.get("conversationId");
      return json({
        sessions: fixture.skillSessions.filter((session) => (!conversationId || session.conversationId === conversationId) &&
          (url.searchParams.get("activeOnly") === "false" || ["active", "waiting_user"].includes(session.status))),
        runs: fixture.skillRuns.filter((run) => !conversationId || run.conversationId === conversationId),
      });
    }
    if (/^\/rpc\/skills\/sessions\/[^/]+\/cancel$/.test(path) && request.method === "POST") {
      const session = fixture.skillSessions.find((item) => item.id === path.split("/").at(-2));
      if (!session) return json("Session not found", 404);
      session.status = "cancelled";
      session.pendingQuestion = null;
      return json({ session });
    }
    if (path === "/rpc/skills/permissions") {
      if (request.method === "PATCH") {
        const enabled = Boolean(payload?.enabled);
        const grant = enabled ? {
            id: "synthetic-memory-grant",
            skillId: "memory-recall",
            skillVersion: "1.0.0",
            permission: "memory:read",
            scopeType: "user",
            scopeId: "synthetic",
            status: "active",
            grantedAtMs: now,
            revokedAtMs: null,
            updatedAtMs: now,
          } : null;
        fixture.skillPermissionGrants = grant ? [grant] : [];
        return json({ grant });
      }
      return json({ grants: fixture.skillPermissionGrants });
    }
    if (path === "/rpc/chat/memories") return fixture.failMemory ? json("Synthetic memory read failed", 500) : json({ memories: fixture.memories, nextCursor: null });
    if (path === "/rpc/chat/conversations") {
      const second = url.searchParams.has("cursor");
      return json({ conversations: Array.from({ length: second ? 7 : 40 }, (_, index) => conversation(index + (second ? 40 : 0))), nextCursor: second ? null : "page-two" });
    }
    if (/\/care-plan$/.test(path)) {
      if (request.method === "PATCH") {
        await wait("holdSave");
        fixture.plan = { ...fixture.plan, ...payload };
        return json({ plan: fixture.plan });
      }
      return fixture.failPlan ? json("Synthetic plan read failed", 500) : json({ plan: fixture.plan });
    }
    if (/\/care-events$/.test(path)) return fixture.failEvents ? json("Synthetic events read failed", 500) : json({ events: fixture.events });
    if (/\/care-events\/generate$/.test(path)) {
      await wait("holdGenerate");
      const id = `care-${fixture.events.length}`;
      const event = { id, agentId: "test-agent", carePlanId: "plan", conversationId: "c0", messageId: id,
        scene: "night", status: "generated", message: fixture.plan.customPrompt || "Synthetic care message",
        generatedAtMs: Date.now(), readAtMs: null };
      fixture.events.push(event);
      fixture.histories.c0.push(message(id, "assistant", event.message, event.generatedAtMs));
      fixture.unread = true;
      return json({ event });
    }
    if (/\/feedback$/.test(path)) {
      const id = path.split("/").at(-2);
      const stored = Object.values(fixture.histories).flat().find((item) => item.id === id);
      await wait("holdFeedback");
      if (request.method === "DELETE") { stored.feedback = null; return json({ deleted: true }); }
      stored.feedback = { rating: payload.rating, reason: payload.reason || null, note: null, updatedAtMs: Date.now() };
      return json({ feedback: stored.feedback });
    }
    if (/\/conversations\/c\d+$/.test(path)) {
      const id = path.split("/").at(-1);
      if (id === "c0") fixture.unread = false;
      if (id === "c1") {
        const end = Number(url.searchParams.get("cursor") ?? 82);
        const start = Math.max(0, end - 40);
        return json({ conversation: { ...conversation(1), messageCount: 82 },
          messages: fixture.histories.c1.slice(start, end), nextCursor: start ? String(start) : null });
      }
      return json({ conversation: conversation(Number(id.slice(1))), messages: fixture.histories[id] || [], nextCursor: null });
    }
    if (path === "/rpc/chat" && request.method === "POST") {
      const lastUser = payload.messages.filter((item) => item.role === "user").at(-1);
      const text = lastUser.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
      const session = fixture.skillSessions.find((item) => item.conversationId === payload.conversationId && item.planning && ["active", "waiting_user"].includes(item.status));
      if (session) {
        const planning = session.planning;
        if (text === "确认保存这份计划" && planning.draft) {
          planning.plan = { ...planning.draft, confirmedAtMs: Date.now() };
          planning.draft = null; session.status = "active"; session.currentStep = "track_progress";
          session.pendingQuestion = "可以更新里程碑进度，或记录本次复盘。";
        } else if (/^更新计划进度：第[1-6]阶段 /u.test(text) && planning.plan) {
          const index = Number(/第([1-6])阶段/u.exec(text)[1]) - 1;
          const label = text.split(" ").at(-1);
          planning.plan.milestones[index].status = ({ 未开始: "pending", 进行中: "in_progress", 已完成: "done", 受阻: "blocked" })[label];
        } else if (text.startsWith("复盘：") && planning.plan) {
          planning.reviews.push({ note: text.slice(3), createdAtMs: Date.now() });
          planning.draft = { ...structuredClone(planning.plan), version: planning.plan.version + 1, confirmedAtMs: null };
          session.status = "waiting_user"; session.currentStep = "review_plan"; session.pendingQuestion = "请确认保存这份计划，或说明想修改的地方。";
        } else if (text === "完成这项目标" && planning.plan?.milestones.every((milestone) => milestone.status === "done")) {
          session.status = "completed"; session.currentStep = "completed"; session.pendingQuestion = null; session.completedAtMs = Date.now();
        }
        session.revision += 1; session.updatedAtMs = Date.now();
      }
      const stored = fixture.histories.c0;
      let reply = stored.find((item) => item.clientMessageId === `${lastUser.id}:assistant`);
      if (!stored.some((item) => item.clientMessageId === lastUser.id)) stored.push(message(`db-${lastUser.id}`, "user", lastUser.parts[0].text, Date.now(), { clientMessageId: lastUser.id }));
      if (!reply) { reply = message(`db-reply-${lastUser.id}`, "assistant", "", Date.now() + 1, { clientMessageId: `${lastUser.id}:assistant` }); stored.push(reply); }
      const encoder = new TextEncoder();
      const assistantId = `${lastUser.id}:assistant`;
      const emit = (value) => encoder.encode(`data: ${JSON.stringify(value)}\n\n`);
      return new Response(new ReadableStream({
        async start(controller) {
          reply.content = "Synthetic streaming";
          reply.status = "streaming";
          controller.enqueue(emit({ type: "data-process", transient: true, id: `${assistantId}:process`, data: {
            version: 1, turnId: assistantId, sequence: 0, stage: "receive",
            assistantClientId: assistantId,
            title: "接收信息", status: "completed", summary: "已收到这句话",
            details: { fields: [{ key: "safetyLevel", label: "安全等级", value: "safe", displayValue: "安全", description: "本轮请求的风险等级" }] },
          }}));
          controller.enqueue(emit({ type: "data-process", transient: true, id: `${assistantId}:skill`, data: {
            version: 1, turnId: assistantId, assistantClientId: assistantId, sequence: 1,
            stage: "skill", title: "Skill 选择与执行", status: "completed", summary: "主动倾听已接入本轮回复",
            details: {
              conclusion: "回复方法已接入，不代表模型一定遵循每一项表达要求。",
              fields: [
                { key: "skillSelected", label: "是否选中", value: true },
                { key: "skillName", label: "能力名称", value: "主动倾听" },
                { key: "skillKind", label: "能力类型", value: "prompt" },
                { key: "skillTrigger", label: "触发方式", value: "explicit" },
                { key: "skillExecutionStatus", label: "执行结果", value: "completed" },
                { key: "skillExecuted", label: "实际执行", value: true },
                { key: "skillApplied", label: "本轮是否生效", value: true },
                { key: "skillEffect", label: "生效方式", value: "prompt_instruction" },
                { key: "skillReused", label: "复用已有结果", value: false },
                { key: "skillReason", label: "选择或处理原因", value: "用户通过指令选择了主动倾听。" },
              ],
            },
          }}));
          await wait("holdAssistantMessage");
          controller.enqueue(emit({ type: "start", messageId: assistantId }));
          controller.enqueue(emit({ type: "text-start", id: assistantId }));
          await wait("holdTextDelta");
          controller.enqueue(emit({ type: "text-delta", id: assistantId, delta: "Synthetic streaming " }));
          await wait("holdStream");
          reply.content = "Synthetic streaming completed"; reply.status = "completed";
          controller.enqueue(emit({ type: "text-delta", id: assistantId, delta: "completed" }));
          controller.enqueue(emit({ type: "text-end", id: assistantId }));
          controller.enqueue(emit({ type: "finish", finishReason: "stop" }));
          controller.close();
        },
      }), { headers: { "content-type": "text/event-stream" } });
    }
    return json(`Unexpected synthetic endpoint: ${path}`, 500);
  };
})();
