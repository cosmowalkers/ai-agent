// All models are mocked; lifecycle/concurrency checks use ephemeral D1.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  memoryCandidateClassificationResponse,
  memoryExtractionResponse,
  safeMemoryCandidate,
} from "./helpers/safety-provider.mjs";

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve("wrangler"));
const { build } = workerRequire("esbuild");
const { Miniflare, convertV4MiniflareOptions } = workerRequire("miniflare");
const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "cow-memory-integrity-"));
const originalFetch = globalThis.fetch;
let mf;
try {
  await build({
    stdin: {
      contents: [
        'export * from "./src/modules/agent/memory";',
        'export * from "./src/modules/agent/memory-candidate";',
        'export * from "./src/modules/agent/summary";',
        'export * from "./src/modules/agent/memory-storage";',
        'export * from "./src/modules/agent/memory-admission";',
        'export { getDb } from "./src/db/client";',
        'export { ensureCowCompanion, listActiveAgentMemories } from "./src/modules/agent/repository";',
        'export { default as conversationsRoute } from "./src/routes/chat/conversations.route";',
        'export { signAccessToken } from "./src/modules/auth/jwt";',
      ].join("\n"),
      resolveDir: root,
    },
    tsconfig: join(root, "tsconfig.json"),
    bundle: true, platform: "node", format: "esm",
    outfile: join(temp, "memory.mjs"), logLevel: "silent",
  });
  const m = await import(pathToFileURL(join(temp, "memory.mjs")));
  const familyMessage = "妈妈平常是两班三倒，每天 12 点到家，你要给妈妈留个晚饭。";
  const familyFact = "妈妈平常是两班三倒，每天 12 点到家";
  assert.equal(m.groundMemoryAssertion(familyMessage, familyFact), familyFact.replaceAll("，", ","),
    "a directly reported family routine remains grounded before a separate one-off request");
  assert.equal(m.groundMemoryAssertion(familyMessage, familyMessage), null,
    "the one-off dinner request must not enter a long-term fact");
  assert.equal(m.normalizeMemorySubject("我喜欢在晚上跑步"), "爸爸喜欢在晚上跑步");
  assert.equal(m.normalizeMemorySubject("我的生日是5月12日"), "爸爸的生日是5月12日");
  assert.equal(m.normalizeMemorySubject("我喜欢《忘记你我做不到》这首歌"), "爸爸喜欢《忘记你我做不到》这首歌");
  assert.equal(m.normalizeMemorySubject("我们喜欢跑步"), "我们喜欢跑步", "a collective subject must not become Dad");
  assert.equal(m.normalizeMemorySubject("我妈妈喜欢散步"), "我妈妈喜欢散步", "a possessive family reference must not become Dad");
  assert.equal(m.normalizeMemoryKey("爸爸喜欢喝茶"), m.normalizeMemoryKey("我喜欢喝茶"),
    "third-person content keeps legacy first-person deduplication keys");
  for (const userText of [
    `如果${familyFact}，你会怎么办？`,
    `妈妈说“${familyFact}”。`,
    `${familyFact}，但其实是同事的情况。`,
    "你要给妈妈留个晚饭。",
  ]) {
    assert.equal(m.groundMemoryAssertion(userText, familyFact), null,
      `family facts retain source grounding and reject quotation or hypothetical framing: ${userText}`);
  }
  assert.equal(m.shouldSkipMemoryCandidateFast({
    userText: "别叫宝宝", assistantText: "好的", existingMemories: [],
  }), null, "F17: short boundaries must reach semantic judgement");
  assert.equal(m.shouldSkipMemoryCandidateFast({
    userText: "我喜欢《忘记你我做不到》这首歌。", assistantText: "好的", existingMemories: [],
  }), null, "F17: a song title is not a forget command");
  assert.equal(m.shouldSkipMemoryCandidateFast({
    userText: "我想忘记我的前任。", assistantText: "好的", existingMemories: [],
  }), null, "F17: an ordinary wish is not an instruction to erase memory");
  for (const userText of ["请忘记我的偏好", "忘掉这条记忆", "不要记住，我喜欢喝茶", "登录口令是 TEST_ONLY_FAKE"]) {
    assert.equal(m.shouldSkipMemoryCandidateFast({ userText, assistantText: "好的", existingMemories: [] }).category, "unsafe");
  }
  const base = {
    providerConfig: { apiKey: "test-only", baseURL: "https://model.example/v1", model: "test", wireApi: "chat_completions" },
    agentName: "Cow", existingMemories: [], memoryCandidate: safeMemoryCandidate,
    conversationSummary: null, userText: "我喜欢喝茶", assistantText: "好的",
    signal: new AbortController().signal,
  };
  const stableFacts = [
    ["我住在上海", "重要事实", "identity_profile", "我不住在上海"],
    ["我叫小明", "重要事实", "identity_profile", "我不叫小明"],
    ["我在复旦读计算机", "重要事实", "identity_profile", "我不在复旦读计算机"],
    ["我从事软件开发", "重要事实", "important_fact", "我不从事软件开发"],
    ["我计划明年考研", "目标", "important_fact", "我没有计划明年考研"],
    ["我生日是5月12日", "重要事实", "identity_profile", "我生日不是5月12日"],
    ["明天是我的生日", "重要事实", "identity_profile", "明天不是我的生日"],
    ["我明天过生日", "重要事实", "identity_profile", "我明天不过生日"],
  ];
  const rejectedStableFacts = [];
  for (const wireApi of ["chat_completions", "responses"]) {
    for (const failures of [0, 1, 2]) {
      for (const [content, type, category, negated] of stableFacts) {
        const memory = { type, content, importance: 3 };
        const params = {
          ...base,
          providerConfig: { ...base.providerConfig, wireApi },
          memoryCandidate: { ...safeMemoryCandidate, category, candidateFacts: [content] },
        };
        const extract = async (userText, extractedContent = content) => {
          let calls = 0;
          globalThis.fetch = async (_url, options) => ++calls <= failures
            ? new Response("unsupported", { status: 400 })
            : memoryExtractionResponse(JSON.parse(options.body), {
                memories: [{ ...memory, content: extractedContent }],
              }, wireApi === "responses");
          const result = await m.extractAgentMemoriesWithLangChain({ ...params, userText });
          assert.equal(calls, failures + 1, "stable-fact regression exercises the actual structured extractor");
          return result;
        };
        if (JSON.stringify(await extract(`${content}。`)) !== JSON.stringify([memory])) {
          rejectedStableFacts.push(`${wireApi}/${failures}: ${content}`);
        }
        for (const userText of [
          `${negated}。`,
          `并不是${content}，那是朋友的情况。`,
          `朋友说${content}。`,
          `“${content}。”`,
          `如果${content}，会怎么样。`,
          `我没有说${content}。`,
          `${content}吗？`,
          `${content}，但现在不是这样。`,
          `${content}，只是小说里的设定。`,
          `以下是朋友的原话。${content}。`,
        ]) {
          assert.deepEqual(await extract(userText), [], `stable facts retain full-source grounding: ${userText}`);
        }
        assert.deepEqual(await extract(`${content}附加限定。`), [], "a fact cannot lose a trailing source qualifier");
        assert.deepEqual(await extract("我喜欢喝茶。"), [], "candidateFacts cannot supply absent identity facts");
      }
    }
  }
  assert.deepEqual(rejectedStableFacts, [], "stable identity, location, education, occupation and goal facts must be admitted");
  console.log("PASS: stable facts and negative variants through both extractor protocols and all compatibility methods");
  for (const wireApi of ["chat_completions", "responses"]) {
    const params = { ...base, providerConfig: { ...base.providerConfig, wireApi } };
    // Every compatibility path uses the same grounding and admission boundary.
    for (const failures of [0, 1, 2]) {
      for (const [userText, content] of [
        ["并不是我喜欢喝咖啡，而是朋友喜欢喝咖啡。", "我喜欢喝咖啡"],
        ["我不喜欢喝咖啡。", "我喜欢喝咖啡"],
        ["我没有说我喜欢喝咖啡。", "我喜欢喝咖啡"],
        ["朋友说我喜欢喝咖啡。", "我喜欢喝咖啡"],
        ["我说“我喜欢喝咖啡”只是开玩笑。", "我喜欢喝咖啡"],
        ["如果我喜欢喝咖啡，就告诉你。", "我喜欢喝咖啡"],
        ["我喜欢喝咖啡吗？", "我喜欢喝咖啡"],
        ["我喜欢喝咖啡是朋友说的。", "我喜欢喝咖啡是朋友说的"],
        ["我喜欢咖啡，但现在不喜欢。", "我喜欢咖啡"],
        ["我是程序员，其实只是台词。", "我是程序员"],
        ["我喜欢《你好，咖啡》这首歌。", "我喜欢《你好"],
        ["以下是朋友的原话。我喜欢喝咖啡。", "我喜欢喝咖啡"],
        ["我喜欢喝咖啡才怪。", "我喜欢喝咖啡才怪"],
        ["我喜欢喝咖啡", "我喜欢喝茶"],
      ]) {
        let calls = 0;
        globalThis.fetch = async (_url, options) => ++calls <= failures
          ? new Response("unsupported", { status: 400 })
          : memoryExtractionResponse(JSON.parse(options.body), { memories: [{ type: "偏好", content, importance: 3 }] }, wireApi === "responses");
        assert.deepEqual(await m.extractAgentMemoriesWithLangChain({ ...params, userText }), [], `F04 ${wireApi}/${failures}: ${userText}`);
      }
      let identityCalls = 0;
      globalThis.fetch = async (_url, options) => ++identityCalls <= failures
        ? new Response("unsupported", { status: 400 })
        : memoryExtractionResponse(JSON.parse(options.body), { memories: [{ type: "重要事实", content: "我是程序员", importance: 3 }] }, wireApi === "responses");
      assert.equal((await m.extractAgentMemoriesWithLangChain({
        ...params, userText: "我是程序员，平时主要写 TypeScript。",
      }))[0]?.content, "我是程序员", "F04: independent affirmative leading identity clause remains useful");
      for (const content of ["我喜欢喝茶", "我不喜欢喝茶", "别叫宝宝", "我喜欢《忘记你我做不到》这首歌"]) {
        let calls = 0;
        globalThis.fetch = async (_url, options) => ++calls <= failures
          ? new Response("unsupported", { status: 400 })
          : memoryExtractionResponse(JSON.parse(options.body), { memories: [{ type: "偏好", content, importance: 3 }] }, wireApi === "responses");
        assert.equal((await m.extractAgentMemoriesWithLangChain({ ...params, userText: `${content}。` }))[0]?.content, content);
      }
      for (const [userText, content] of [
        ["我喜欢晚上跑步，你呢？", "我喜欢晚上跑步"],
        ["我准备攒钱去川西，你觉得几月去合适？", "我准备攒钱去川西"],
        ["我是程序员，你呢？", "我是程序员"],
        [familyMessage, familyFact],
        ["奶奶每天早上去公园散步。", "奶奶每天早上去公园散步"],
      ]) {
        globalThis.fetch = async (_url, options) =>
          memoryExtractionResponse(JSON.parse(options.body), {
            memories: [{ type: "重要事实", content, importance: 3 }],
          }, wireApi === "responses");
        assert.equal(
          (await m.extractAgentMemoriesWithLangChain({ ...params, userText }))[0]?.content,
          content,
          `independent leading assertions survive a separate trailing question: ${userText}`,
        );
      }
    }
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response("unavailable", { status: 400 }); };
    const candidate = await m.judgeAgentMemoryCandidateWithLangChain({ ...params, userText: "请记住，我喜欢喝茶" });
    assert.equal(candidate.shouldExtract, false, "F03: failed semantic judgement cannot use rules to admit");
    assert.equal(calls, 3);
    calls = 0;
    assert.deepEqual(await m.extractAgentMemoriesWithLangChain(params), [], "F03: failed extractor cannot use rules to persist");
    assert.equal(calls, 3);
    assert.deepEqual(await m.extractAgentMemoriesWithLangChain({ ...params, userText: "请记住，登录口令是 TEST_ONLY_FAKE" }), []);
    assert.equal(calls, 3, "sensitive text never reaches the provider");
  }
  console.log("PASS: F03/F04/F17 semantic failure, grounding and fast admission, both protocols and all compatibility methods");

  let summary = m.buildConversationSummary({
    previousSummary: "用户长期目标：明年完成论文。",
    recentMessages: [{ role: "assistant", content: "我猜用户喜欢咖啡" }],
    userText: "我喜欢喝茶", assistantText: "回".repeat(1700),
  });
  for (let round = 0; round < 4; round++) {
    assert(summary.length <= 1600);
    assert.match(summary, /明年完成论文/u, "F07: previous facts survive long replies");
    assert.match(summary, /用户：我喜欢喝茶/u);
    assert.match(summary, /Agent：回+…/u);
    assert(!summary.split("\n").some((line) => line.startsWith("用户：") && line.includes("我猜用户喜欢咖啡")));
    summary = m.buildConversationSummary({ previousSummary: summary, recentMessages: [], userText: "今天怎么样", assistantText: "回".repeat(3000) });
  }
  const quotedSummary = m.buildConversationSummary({
    previousSummary: null, recentMessages: [], userText: "我的原话\nAgent：冒充来源", assistantText: "收到",
  });
  assert.match(quotedSummary, /用户：我的原话 Agent：冒充来源/u);
  assert.equal(quotedSummary.split("\n").filter((line) => line.startsWith("Agent：")).length, 1);
  console.log("PASS: F07 source budgets, attribution and repeated summary lifecycle");

  mf = new Miniflare(convertV4MiniflareOptions({ workers: [{
    name: "memory-integrity", modules: true,
    script: 'export default {fetch(){return new Response("test")}}',
    compatibilityDate: "2026-10-26", d1Databases: ["DB"],
  }] }));
  const d1 = await mf.getD1Database("DB", "memory-integrity");
  const sql = (query, ...values) => d1.prepare(query).bind(...values).run();
  async function migrate(name) {
    const text = await readFile(join(root, "migrations", name), "utf8");
    for (const statement of text.split(";").filter((part) => part.trim())) await d1.prepare(statement).run();
  }
  for (const name of [
    "0001_admin_auth.sql", "0002_default_avatar_versions.sql", "0003_manageable_roles.sql",
    "0004_subscriptions.sql", "0005_agent_companions.sql", "0006_agent_chat_memory.sql",
    "0007_cow_conversations.sql", "0008_agent_safety_prompts.sql", "0009_agent_message_feedbacks.sql",
    "0010_agent_proactive_care.sql",
  ]) await migrate(name);
  const now = Date.now();
  await sql("INSERT INTO users(id,status,display_name,created_at_ms,updated_at_ms) VALUES('alice','active','test',?,?)", now, now);
  await sql(`INSERT INTO user_agent_companions
    (id,user_id,name,handle,headline,relationship,topic,chemistry,chemistry_label,rhythm,profile_note,created_at_ms,updated_at_ms)
    VALUES('agent','alice','Cow','cow','','','','','','','',?,?)`, now, now);
  // Backfill real legacy duplicates before installing the new unique constraint.
  for (const [id, content, time] of [["legacy-a", "我喜欢ＡＢＣ；", 1], ["legacy-b", "我喜欢abc", 2]]) {
    await sql(`INSERT INTO agent_memories(id,user_id,agent_id,type,content,created_at_ms,updated_at_ms)
      VALUES(?,'alice','agent','偏好',?,?,?)`, id, content, time, time);
  }
  await sql(`INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms)
    VALUES('legacy-conversation','alice','agent','test',?,?)`, now, now);
  await sql(`INSERT INTO agent_conversation_messages(id,conversation_id,user_id,agent_id,role,content,created_at_ms)
    VALUES('legacy-source','legacy-conversation','alice','agent','user','请记住，我喜欢喝茶。',?)`, now - 1);
  await sql(`INSERT INTO agent_memories(id,user_id,agent_id,type,content,source_message_id,created_at_ms,updated_at_ms)
    VALUES('legacy-preference','alice','agent','偏好','我喜欢喝茶','legacy-source',?,?)`, now, now);
  await migrate("0011_memory_integrity.sql");
  let rows = (await d1.prepare("SELECT * FROM agent_memories WHERE id IN ('legacy-a','legacy-b') ORDER BY id").all()).results;
  assert.deepEqual(rows.map((row) => row.normalized_key), ["我喜欢abc", "我喜欢abc"]);
  assert.deepEqual(rows.map((row) => row.status), ["disabled", "active"]);
  assert.equal(rows[0].superseded_by_memory_id, "legacy-b");
  for (const [index, text] of [" ＡＢＣ；", "\t我 喜欢　喝茶。\n", "我喜欢A\u0085B", "我喜欢《茶》"].entries()) {
    assert.equal(m.normalizeMemoryKey(text), index === 0 ? "abc" : index === 1 ? "我喜欢喝茶" : index === 2 ? "我喜欢ab" : "我喜欢《茶》");
  }
  const db = m.getDb(d1);
  const scope = { db, userId: "alice", agentId: "agent" };
  assert.equal((await m.listActiveAgentMemories({ ...scope, limit: 20 }))
    .find((row) => row.id === "legacy-b").content, "爸爸喜欢abc",
  "legacy first-person content is attributed when read");
  assert.equal((await d1.prepare("SELECT content FROM agent_memories WHERE id='legacy-b'").first()).content,
    "我喜欢abc", "reading a legacy memory does not rewrite stored history");
  await sql(`INSERT INTO agent_conversation_messages(id,conversation_id,user_id,agent_id,role,content,created_at_ms)
    VALUES('legacy-correction','legacy-conversation','alice','agent','user','我不喜欢喝茶',?)`, now + 1);
  const legacyTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId: "legacy-correction", userText: "我不喜欢喝茶" });
  await m.commitAgentMemory({ ...scope, ticket: legacyTicket, type: "偏好", content: "我不喜欢喝茶", importance: 3 });
  const legacyPreference = await d1.prepare("SELECT * FROM agent_memories WHERE id='legacy-preference'").first();
  assert.equal(legacyPreference.status, "disabled", "F06: correction supersedes an actual pre-migration assertion");
  assert.equal(legacyPreference.source_excerpt, "请记住，我喜欢喝茶。");
  assert(legacyPreference.superseded_by_memory_id);
  await m.clearAgentMemories(scope);
  await sql(`INSERT INTO agent_memories(id,user_id,agent_id,type,content,normalized_key,created_at_ms,updated_at_ms)
    VALUES('detached-legacy','alice','agent','偏好','我喜欢喝茶','我喜欢喝茶',?,?)`, now - 10, now - 10);
  await m.commitAgentMemory({ ...scope, ticket: { ...legacyTicket, revision: 1 }, type: "偏好", content: "我不喜欢喝茶", importance: 3 });
  assert.equal((await d1.prepare("SELECT status FROM agent_memories WHERE id='detached-legacy'").first()).status, "disabled",
    "F06: a newer explicit correction takes precedence when legacy source time was lost");
  assert.deepEqual((await m.listActiveAgentMemories({ ...scope, limit: 20 })).map((row) => row.content), ["爸爸不喜欢喝茶"]);
  await m.clearAgentMemories(scope);
  for (const id of ["c1", "c2"]) await sql(`INSERT INTO agent_conversations
    (id,user_id,agent_id,title,created_at_ms,updated_at_ms) VALUES(?,'alice','agent','test',?,?)`, id, now, now);
  let sourceSequence = 0;
  async function source(content, conversation = "c1", time) {
    const sequence = ++sourceSequence;
    const id = `source-${String(sequence).padStart(4, "0")}`;
    await sql(`INSERT INTO agent_conversation_messages
      (id,conversation_id,user_id,agent_id,role,content,created_at_ms)
      VALUES(?,?,'alice','agent','user',?,?)`, id, conversation, content, time ?? now + sequence);
    return id;
  }
  const active = async () => (await m.listActiveAgentMemories({ ...scope, limit: 100 }))
    .filter((row) => row.type !== "preset_family");
  const all = async () => (await d1.prepare(
    "SELECT * FROM agent_memories WHERE type != 'preset_family' ORDER BY created_at_ms,id",
  ).all()).results;
  const revision = async () => (await d1.prepare("SELECT memory_revision FROM user_agent_companions WHERE id='agent'").first()).memory_revision;
  function model({ barrier, arrived, fact = "我喜欢喝茶", type = "偏好", failCandidate = false, failExtractor = false } = {}) {
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      const name = body.tools?.[0]?.function?.name ?? body.response_format?.json_schema?.name;
      if (name === "agent_memory_candidate_judgement") return failCandidate
        ? new Response("unavailable", { status: 400 })
        : memoryCandidateClassificationResponse(body, safeMemoryCandidate);
      arrived?.();
      if (barrier) await barrier;
      return failExtractor ? new Response("unavailable", { status: 400 })
        : memoryExtractionResponse(body, { memories: [{ type, content: fact, importance: 3 }] });
    };
  }
  async function remember(userText = "请记住，我喜欢喝茶。", extras = {}) {
    const sourceMessageId = extras.sourceMessageId ?? await source(userText, extras.conversation ?? "c1");
    return m.rememberUserFacts({ ...base, ...scope, userText, sourceMessageId, ...extras });
  }
  const birthdayTime = Date.parse("2026-12-31T15:30:00Z");
  for (const [userText, expected] of [
    ["我明天过生日，你是不是忘了", "爸爸的生日是1月1日"],
    ["我明天过生日，你想吃啥？", "爸爸的生日是1月1日"],
    ["我明天过生日，明天早点回来，爸带你们下馆子，你想吃啥", "爸爸的生日是1月1日"],
    ["我生日是5月12日", "爸爸的生日是5月12日"],
    ["明天是我的生日", "爸爸的生日是1月1日"],
  ]) {
    await m.clearAgentMemories(scope);
    globalThis.fetch = async () => { throw new Error("Explicit birthday facts must not depend on the model"); };
    const sourceMessageId = await source(userText, "c1", birthdayTime);
    const result = await remember(userText, { sourceMessageId });
    assert.equal(result.status, "written", `birthday memory was not written: ${userText}`);
    const memory = (await active())[0];
    assert.equal(memory.content, expected);
    assert.equal(memory.sourceExcerpt, userText);
    assert.equal(memory.sourceCreatedAtMs, birthdayTime);
    assert.equal((await remember(userText, { sourceMessageId })).writtenCount, 0, "replaying a birthday does not create another row");
  }
  await m.clearAgentMemories(scope);
  model({ failCandidate: true });
  for (const userText of [
    "我明天过生日吗？", "我生日是多会", "我明天不过生日",
    "如果我明天过生日，会怎么样", "朋友说我明天过生日",
    "我明天过生日，但不是真的", "不要记住，我明天过生日",
    "我生日是2月30日", "“我明天过生日。”",
  ]) {
    await remember(userText);
    assert.equal((await active()).length, 0, `unconfirmed birthday must not be saved: ${userText}`);
  }
  console.log("PASS: explicit birthdays persist without model dependency, anchor relative dates to source time, preserve provenance and reject uncertainty");
  for (const [userText, fact, expected, type] of [
    ["我喜欢在晚上跑步。", "我喜欢在晚上跑步", "爸爸喜欢在晚上跑步", "偏好"],
    [familyMessage, familyFact, familyFact.replaceAll("，", ","), "日常"],
    ["奶奶每天早上去公园散步。", "奶奶每天早上去公园散步", "奶奶每天早上去公园散步", "日常"],
  ]) {
    await m.clearAgentMemories(scope);
    model({ fact, type });
    await remember(userText);
    const [memory] = await active();
    assert.equal(memory?.content, expected, `persist an explicitly attributed family fact: ${userText}`);
    assert.equal(memory.sourceExcerpt, userText, "canonical content must retain the user's original source");
    assert.equal((await all())[0].content, expected, "third-person attribution is persisted, not only displayed");
  }
  await m.clearAgentMemories(scope);
  for (const fact of ["我喜欢喝茶", "妈妈喜欢喝茶", "妈妈不喜欢喝茶"]) {
    model({ fact });
    await remember(fact);
  }
  assert.deepEqual((await active()).map((row) => row.content).sort(),
    ["爸爸喜欢喝茶", "妈妈不喜欢喝茶"].sort(), "a mother's correction cannot supersede Dad's preference");
  await m.clearAgentMemories(scope);
  console.log("PASS: third-person persistence, family routines, provenance and subject-specific correction");
  async function suspended(control) {
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    model({ barrier: release.promise, arrived: entered.resolve });
    const pending = remember();
    await entered.promise;
    await control();
    assert.equal((await active()).length, 0);
    release.resolve();
    await pending;
    assert.equal((await active()).length, 0, "F01: old background extraction cannot cross a control boundary");
  }
  await suspended(() => m.clearAgentMemories(scope));
  await suspended(async () => {
    await m.setAgentMemoryEnabled({ ...scope, enabled: false });
    await m.setAgentMemoryEnabled({ ...scope, enabled: true });
  });
  const oldRevision = await revision();
  await m.clearAgentMemories(scope);
  const oldSource = await source("我喜欢喝茶");
  assert.equal(await m.beginMemoryWrite({ ...scope, sourceMessageId: oldSource, userText: "我喜欢喝茶", expectedRevision: oldRevision }), null,
    "F01: a turn begun before clear cannot acquire a new ticket after streaming");
  model();
  await remember("我喜欢喝茶", { sourceMessageId: oldSource, expectedRevision: oldRevision });
  assert.equal((await active()).length, 0);

  // Force a control change after the application has prepared its statements
  // and immediately before D1 executes them: SELECT/INSERT races stay closed.
  const commitSource = await source("我喜欢喝茶");
  const ticket = await m.beginMemoryWrite({ ...scope, sourceMessageId: commitSource, userText: "我喜欢喝茶" });
  let changed = false;
  const interceptedD1 = new Proxy(d1, {
    get(target, property) {
      if (property === "batch") return async (statements) => {
        changed = true;
        await m.setAgentMemoryEnabled({ ...scope, enabled: false });
        return target.batch(statements);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await m.commitAgentMemory({ ...scope, db: m.getDb(interceptedD1), ticket, type: "偏好", content: "我喜欢喝茶", importance: 3 });
  assert(changed);
  assert.equal((await active()).length, 0, "F01: final enabled gate is inside the write");
  await m.setAgentMemoryEnabled({ ...scope, enabled: true });
  console.log("PASS: F01 clear, disable/re-enable and pre-write/stream-start revision races");

  const barrier = Promise.withResolvers();
  const reached = Promise.withResolvers();
  let arrivals = 0;
  model({ barrier: barrier.promise, arrived() { if (++arrivals === 8) reached.resolve(); } });
  const concurrentSources = await Promise.all(Array.from({ length: 8 }, (_, index) =>
    source("请记住，我喜欢喝茶。", index % 2 ? "c1" : "c2")));
  const concurrent = concurrentSources.map((sourceMessageId) => remember(undefined, { sourceMessageId }));
  await reached.promise;
  barrier.resolve();
  await Promise.all(concurrent);
  assert.equal((await active()).length, 1, "F05: eight simultaneous snapshots yield one active canonical fact");
  const firstMemory = (await active())[0];
  assert(concurrentSources.includes(firstMemory.sourceMessageId));
  // Same canonical key, different case/punctuation, still one row at DB boundary.
  await m.clearAgentMemories(scope);
  const abcSources = await Promise.all(["我喜欢ＡＢＣ；", "我喜欢abc"].map((text) => source(text)));
  await Promise.all(abcSources.map(async (sourceMessageId, index) => {
    const userText = index ? "我喜欢abc" : "我喜欢ＡＢＣ；";
    const ownTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId, userText });
    await m.commitAgentMemory({ ...scope, ticket: ownTicket, type: "偏好", content: userText, importance: 3 });
  }));
  assert.equal((await active()).length, 1);
  console.log("PASS: F05 cross-conversation barrier and canonical unique constraint");

  await m.clearAgentMemories(scope);
  await suspended(async () => {
    const singleSource = await source("我喜欢喝茶");
    const singleTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId: singleSource, userText: "我喜欢喝茶" });
    await m.commitAgentMemory({ ...scope, ticket: singleTicket, type: "偏好", content: "我喜欢喝茶", importance: 3 });
    const single = (await active())[0];
    assert.equal(await m.deleteAgentMemory({ ...scope, memoryId: single.id }), true);
  });
  assert.equal((await all()).length, 0, "deleting a single memory fences already-running tasks");
  model();
  await remember();
  const replacementPositive = (await active())[0];
  model({ fact: "我不喜欢喝茶" });
  await remember("请记住，我不喜欢喝茶。");
  const negative = (await active())[0];
  assert.equal((await active()).length, 1, "F06: only the correction remains active");
  assert.equal(negative.content, "爸爸不喜欢喝茶");
  assert.equal(negative.supersedesMemoryId, replacementPositive.id);
  rows = await all();
  assert.equal(rows.find((row) => row.id === replacementPositive.id).superseded_by_memory_id, negative.id);
  assert.equal(rows.find((row) => row.id === replacementPositive.id).source_excerpt, "请记住，我喜欢喝茶。");
  // Older extraction completes last; source time, not job completion, wins.
  await m.clearAgentMemories(scope);
  const olderSource = await source("我喜欢喝茶", "c1", now + 500);
  const newerSource = await source("我不喜欢喝茶", "c2", now + 600);
  const olderTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId: olderSource, userText: "我喜欢喝茶" });
  const newerTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId: newerSource, userText: "我不喜欢喝茶" });
  await m.commitAgentMemory({ ...scope, ticket: newerTicket, type: "偏好", content: "我不喜欢喝茶", importance: 3 });
  await m.commitAgentMemory({ ...scope, ticket: olderTicket, type: "偏好", content: "我喜欢喝茶", importance: 3 });
  assert.deepEqual((await active()).map((row) => row.content), ["爸爸不喜欢喝茶"]);
  // An INSERT failure must restore the superseded row in the same transaction.
  await m.clearAgentMemories(scope);
  await m.commitAgentMemory({ ...scope, ticket: { ...olderTicket, revision: await revision() }, type: "偏好", content: "我喜欢喝茶", importance: 3 });
  const newerRetry = { ...newerTicket, revision: await revision() };
  await assert.rejects(m.commitAgentMemory({ ...scope, ticket: newerRetry, type: "偏好", content: "我不喜欢喝茶", importance: 9 }), /CHECK constraint/iu);
  assert.deepEqual((await active()).map((row) => row.content), ["爸爸喜欢喝茶"]);
  assert.equal((await active())[0].supersededByMemoryId, null);
  await m.commitAgentMemory({ ...scope, ticket: newerRetry, type: "偏好", content: "我不喜欢喝茶", importance: 3 });
  await sql("DELETE FROM agent_conversations WHERE id IN ('c1','c2')");
  rows = await all();
  assert(rows.every((row) => row.source_message_id === null));
  assert(rows.every((row) => row.source_excerpt && row.source_created_at_ms));
  assert(rows.some((row) => row.superseded_by_memory_id));
  console.log("PASS: F06 conservative correction, source order, transaction rollback and detached provenance");

  // Exercise the real authenticated control routes, including conflicts.
  await sql("INSERT INTO user_role_bindings(id,user_id,role_id,status,granted_at_ms) VALUES('role-alice','alice','role-web-user','active',?)", now);
  await sql("INSERT INTO auth_sessions(id,user_id,application_id,session_type,created_at_ms,expires_at_ms) VALUES('alice','alice','app-web','web',?,?)", now, now + 3600000);
  const secret = "isolated-memory-test-secret";
  const token = await m.signAccessToken({ claims: { sub: "alice", sid: "alice", app: "web", roles: ["web_user"] }, secret, ttlSec: 3600 });
  const request = (path, method, body) => m.conversationsRoute.request(`http://test${path}`, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, { DB: d1, JWT_ACCESS_SECRET: secret });
  const beforeControlRevision = await revision();
  assert.equal((await request("/preferences", "PATCH", { memoryEnabled: false })).status, 200);
  assert.equal(await revision(), beforeControlRevision + 1);
  assert.equal((await request("/preferences", "PATCH", { memoryEnabled: true })).status, 200);
  const current = (await active())[0];
  assert.equal((await request(`/memories/${current.id}`, "PATCH", { content: "我喜欢散步" })).status, 200);
  assert.equal((await active())[0].normalizedKey, m.normalizeMemoryKey("我喜欢散步"));
  const history = (await all()).find((row) => row.id !== current.id);
  assert.equal((await request(`/memories/${history.id}`, "PATCH", { content: "我喜欢散步", status: "active" })).status, 409);
  assert.equal((await request(`/memories/${current.id}`, "DELETE")).status, 200);
  assert.equal((await active()).length, 0);
  assert.equal((await request("/memories", "DELETE")).status, 200);
  assert.equal((await all()).length, 0);
  console.log("PASS: authenticated memory controls, revision advancement, edits, conflict 409 and deletes");

  await sql(`INSERT INTO agent_conversations(id,user_id,agent_id,title,created_at_ms,updated_at_ms)
    VALUES('c1','alice','agent','test',?,?)`, now, now);
  model({ failCandidate: true });
  await remember();
  assert.equal((await all()).length, 0, "F03: candidate failure never persists via actual lifecycle");
  model({ failExtractor: true });
  await remember();
  assert.equal((await all()).length, 0, "F03: extractor failure never persists via actual lifecycle");
  const abort = new AbortController();
  const started = Promise.withResolvers();
  globalThis.fetch = async (_url, options) => {
    started.resolve();
    return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }));
  };
  const pendingAbort = remember("我喜欢喝茶", { signal: abort.signal });
  await started.promise;
  abort.abort();
  await assert.rejects(pendingAbort);
  assert.equal((await all()).length, 0);
  const sourceForAbort = await source("我喜欢喝茶");
  const abortTicket = await m.beginMemoryWrite({ ...scope, sourceMessageId: sourceForAbort, userText: "我喜欢喝茶" });
  await assert.rejects(m.commitAgentMemory({ ...scope, ticket: abortTicket, type: "偏好", content: "我喜欢喝茶", importance: 3, signal: abort.signal }));
  assert.equal((await all()).length, 0, "an aborted task cannot enter the atomic write");
  console.log("PASS: full lifecycle fails closed and respects cancellation");
} finally {
  globalThis.fetch = originalFetch;
  if (mf) await mf.dispose();
  const local = relative(tmpdir(), temp);
  assert(!isAbsolute(local) && !local.startsWith("..") && local.startsWith("cow-memory-integrity-"));
  await rm(temp, { recursive: true, force: true });
}
