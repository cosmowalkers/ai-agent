# 从 0 到 1 实现陪伴型 Agent

随着 AI 技术不断发展，我越来越觉得，掌握 Agent 开发，不仅需要熟悉模型和工具，也需要理解它们如何协作，以及架构和技术方案该如何取舍。最近，我动手做了一个陪伴型 Agent，把此前学过的模型接入、记忆管理、工作流和工具调用串联起来，也在实践中重新审视了这些技术的适用场景。

这篇文章就以这个项目为线索，从一条消息出发，展开一个陪伴型 Agent 从设计到实现的过程。

在这个案例中，Agent 的角色是周野，一个 18 岁的高中生。父亲关心他的学习和晚归，但父子之间并不总是顺畅：父亲有时是在关心，有时是在追问，有时只是想找个话题；周野也有自己的情绪、语气、边界和记忆。

晚上十一点多，父亲回到家，发现周野也刚好到家。

父亲问：“今天怎么回来这么晚？”

如果把这段关系交给一次简单的模型调用，模型可能回答“抱歉，回来晚了”，却不一定知道什么时候应该解释、什么时候应该先接住关心、什么时候不应该继续追问。

后面的章节会沿着这条消息展开：先确认身份和上下文，再判断安全、意图、情绪与关系，最后生成回复并处理流式输出、质量检查和记忆，再展开支撑这条链路的数据库与接口设计。

本文以 `ai-agent` 工程为案例，讨论从页面请求到回复落库的完整设计。代码片段和执行记录用于说明职责与关键约束，省略了部分导入和辅助实现；示意记录不代表生产日志。

> **导读**
> - **给谁看**：没接触过本项目的前端、后端或全栈工程师，熟悉 TypeScript、HTTP 和基本的关系型数据库概念即可。
> - **读完得到什么**：一条消息从页面到回复落库的完整运行链路，以及各层技术取舍、数据库建模和接口设计的依据。
> - **怎么读**：每章先看图再读文字。图中以中文解释职责，关键技术术语和枚举保留英文，并配中文说明。

> **术语表（按首次出现顺序）**
> - **Chat Turn**：一轮请求的编排过程，从收到消息到回复落库。
> - **Provider Gateway**：模型接入适配层，负责供应商配置、出站校验和协议适配。
> - **Skill**：受控的能力扩展，当前接入 Prompt / Workflow / Tool 三类（Background 已设计未接入，见 RoadMap）。
> - **Workflow 会话**：Workflow 型 Skill 保存的跨轮状态（当前步骤、待回答问题等）。
> - **租约**：对“当前谁在回复”的登记权，配合写入时的轮次校验限制并发覆盖。
> - **revision**：记忆与 Workflow 会话的乐观锁版本号；用户操作会递增它，后台任务据此判断自己是否过期。
> - **幂等键**：为一次操作生成的标识；重试时先查键，避免重复副作用。

## 1. 本文目标

**Agent 的核心不是调用一次模型，而是把一次回复组织成可约束、可恢复、可测试、可展示的运行链路。**

本文围绕一个问题展开：

> 怎样把“接入大模型”推进到“实现一个有身份、有状态、有记忆、有策略的 Agent”？

一条消息的处理链可以概括为：

```text
页面输入
  → RPC 请求
  → Session 与资源归属校验
  → 上下文和记忆读取
  → 安全、意图、情绪和关系分析
  → 回复策略
  → Skill 选择和执行
  → 模型生成与输出安全检查
  → 按风险缓冲或流式输出
  → 表达质量检查
  → 回复持久化与请求收尾
  → 异步记忆抽取和持久化
```

一轮请求从页面提交到回复持久化的完整时序如下：

![一轮 Chat 请求的接口时序](./agent-from-zero-figures-v2/01-chat-sequence.png)

`POST /rpc/chat` 承担一轮回复的完整生命周期：鉴权和归属校验通过后获取租约，读取上下文、运行策略和 Skill，再请求模型。模型文本由服务端转换为 UI Message Stream，与服务端生成的过程事件一起返回页面；回复收尾时持久化消息与会话状态，释放租约，记忆抽取在后台继续处理。

模型负责理解和生成，系统负责身份、状态、边界、持久化和恢复。

## 2. Agent 的分层架构与技术取舍

**这套 Agent 用体验层、协议层、运行时和基础设施分开职责，再用固定主链路把它们串起来。**

### 2.1 总体架构

**Agent 系统按“体验层、协议层、运行时、基础设施”分层，通过明确的契约限制变化范围，降低替换单层实现对其他层的影响。**

![Agent 分层架构](./agent-from-zero-figures-v2/02-architecture.png)

架构图里有几个容易混淆的关系：

- **Vercel AI SDK** 面向聊天交互和流式消息，不负责决定 Agent 的业务策略；
- **LangChain** 负责 Prompt、模型调用和结构化输出；
- **LangGraph** 负责把多个分析节点组织成有状态的图；
- **Chat Turn** 是业务编排入口，把认证、记忆、策略、Skill、模型和持久化串起来；
- **Zod Contracts** 横跨前端和后端，约束请求、响应、枚举和过程事件；
- **R2** 是对象存储，保存头像等文件；用户、会话、记忆和任务状态等结构化业务记录保存在数据库中。

### 2.2 技术栈与工具基础

**技术栈的分工围绕一条主线展开：页面负责交互，API 负责编排，模型负责理解与生成，数据库负责保存跨请求状态。**

| 技术                       | 项目中的位置             | 解决的问题                                   |
| ------------------------ | ------------------ | --------------------------------------- |
| Next.js                  | Web 应用             | 页面路由、静态导出和 React 应用组织                   |
| React                    | Web 应用             | 聊天线程、设置面板、过程轨迹和交互状态                     |
| Vercel AI SDK / `ai`     | Web 与 Chat Route   | UI Message、流式文本和自定义过程事件                 |
| `@ai-sdk/react`          | Web                | `useChat`、消息状态和流式交互                     |
| Hono                     | API Worker         | 边缘运行时中的 API、RPC 路由和中间件                  |
| Zod                      | Contracts、模型、Skill | 运行时校验结构化数据                              |
| LangChain                | Agent Runtime      | Prompt 模板、模型适配、结构化输入和输出                 |
| LangGraph                | Agent Runtime      | 编排安全、意图、情绪、关系、策略等分析节点                 |
| Cloudflare Workers       | API 运行时            | 边缘处理鉴权、编排和流式响应                          |
| Cloudflare Pages         | Web 部署             | 托管静态资源，经同源 `/api/*` 代理转发 API 请求                      |
| D1                       | 数据库                | 用户、Session、Conversation、消息、记忆和 Skill 状态 |
| R2                       | 对象存储               | 头像等用户上传文件                              |
| Drizzle ORM              | 数据访问               | 类型安全的查询和迁移边界                            |
| Tailwind CSS             | 样式基础               | 布局、间距、响应式和状态样式                          |
| Radix UI / `packages/ui` | 组件基础               | Radix 提供无头交互原语；packages/ui 自有 Button、Card、Input、Badge 等 |
| pnpm + Turborepo         | Monorepo           | 管理 Web、API、Contracts、UI 和共享配置           |
| TypeScript               | 全链路                | 共享数据结构和接口约束                             |

### 2.3 关键技术决策

**当前运行时由固定主链路、有状态分析图和受控 Skill 三部分组成：Chat Turn 管理一轮请求，LangGraph 组织有依赖的理解节点，Skill 承接多轮任务和受控查询。**

这种组合保留了代码流程的可测试性，也给多轮任务留下了足够的灵活度。

本文的陪伴型 Agent 以持续互动为目标，通过角色设定、跨轮记忆和受控能力扩展保持上下文与互动关系的连续性。固定步骤由工作流编排；需要模型根据工具结果决定下一步时，再进入有明确退出条件的 Agent 循环。两种模式可以组合使用，不必为普通聊天引入无限工具探索或多 Agent 协作。

Workflow 和开放 Agent 都是成熟的编排方式，只是适用场景不同：Workflow 由代码预定义路径，适合步骤明确、质量要求可控的任务；开放 Agent（如 ReAct 式工具探索循环）让模型自行决定下一步，适合路径难以预先枚举的开放问题。Anthropic 在[《Building Effective Agents》](https://www.anthropic.com/research/building-effective-agents)中的建议是先使用能解决问题的最简单结构，只在真正需要灵活性的地方增加复杂度。这个案例的单轮回复顺序明确，因此主链路采用固定流程编排；多轮任务和受控查询交给 Skill，并用清单、权限和执行记录约束。每轮还应设置总耗时、Token 和工具调用次数预算：必要检查前置，可选分析按需触发，无依赖的工作可并行执行。

| 方案                                      | 能解决什么问题                                   |
| --------------------------------------- | ----------------------------------------- |
| Vercel AI SDK UI Message Stream         | 回复文字和处理状态共用一次流；文本流、消息状态和取消行为统一，项目只扩展 `data-process` 过程事件 |
| LangChain + Zod Structured Output       | 模型输出进入业务代码前先按 Schema 校验，字段变化能尽早暴露，减少业务层手写解析逻辑 |
| LangGraph `StateGraph`                  | 多个有依赖的分析阶段拥有显式的节点、状态、边界和 fallback，便于在请求内组织和测试 |
| RPC API 封装                              | 页面调用业务动作而不是拼 URL；API 路径、域名、Cookie 和错误映射集中管理 |
| Monorepo + shared Zod Contracts         | 请求、响应和枚举来自同一份定义，降低前后端协议漂移的风险                |
| Cloudflare Pages + Workers              | Pages 托管 Web 与同源代理，Workers 承接鉴权、编排和流式转发 |
| D1 + Drizzle                            | Session、记忆、幂等和任务状态跨请求、跨实例存在，而不是放在进程内存或 LocalStorage |
| Tailwind CSS + Radix UI + `packages/ui` | 样式组合和交互基础复用，交互风格一致，业务状态仍留在业务模块         |

#### Vercel AI SDK：统一流式消息

不同模型服务的流式协议并不完全一致。Vercel AI SDK 把前端的消息、流和中断行为抽象出来，服务端将上游响应转换成 UI Message Stream。

当前项目同时发送两类数据：

```text
text-delta    周野回复的增量文本
data-process  安全、意图、情绪、策略等公开过程事件
```

这样，回复文字和处理进度可以共用一次请求。页面侧 text-delta 进入 useChat 的消息状态；data-process 由过程轨迹状态按 turnId 与 sequence 幂等合并（apps/web 的 process-trace.ts），过程轨迹面板直接渲染这份状态。

#### LangChain：负责模型调用，也负责把输出变成业务数据

LangChain 在项目中承担四个职责：

1. 创建模型客户端并发起模型调用；
2. 使用 `ChatPromptTemplate` 组织分析 Prompt；
3. 使用 `ChatOpenAI` 连接兼容 OpenAI 协议的模型；
4. 使用 `withStructuredOutput` 让模型输出进入 Zod Schema。

```ts
// 用 Zod 描述“意图分析”这件事的业务结果：
// primary 是主要意图枚举，confidence 是置信度，shouldClarify 表示是否应先澄清
const IntentSchema = z.object({
  primary: z.enum([
    "casual_chat",        // 日常聊天
    "emotional_support",  // 情绪支持
    "relationship_advice", // 关系建议
    "unclear",            // 意图不明确
  ]),
  confidence: z.number().min(0).max(1), // 置信度取值 0 到 1
  shouldClarify: z.boolean(),          // 是否要求先澄清再回答
});

// prompt.pipe(...) 把“Prompt 模板 → 结构化输出模型”串成一条链；
// invoke 时传入上下文，返回值已经是校验过的对象，而不是自由文本
const result = await prompt
  .pipe(model.withStructuredOutput(IntentSchema))
  .invoke({ context });
```

结构化输出在格式和字段校验通过后，才进入业务逻辑；Schema 不符合要求时，应进入受限重试或明确的降级分支。Schema 校验只能约束数据形状，不能证明事实正确、来源可靠或操作已经获得授权。

#### LangGraph：当 Agent 开始拥有状态

单次分类使用 LangChain 就足够。出现多个阶段、分支或循环后，可以用 LangGraph 显式表示请求内状态；跨轮状态则交给数据库里的 Workflow Session 保存。

一个最小的 LangGraph 示例：

```ts
// 定义图的状态：每个字段叫一个 Annotation，节点通过返回部分字段来更新状态
const State = Annotation.Root({
  userText: Annotation<string>(),         // 父亲本轮的原始输入
  normalizedText: Annotation<string>(),   // 归一化（去多余空白）后的输入
  intent: Annotation<string | null>(),    // 意图分析结果，未分析时为 null
});

// 用 StateGraph 把节点和边显式声明出来：
// addNode 注册一个步骤，addEdge 声明步骤之间的先后关系
const graph = new StateGraph(State)
  .addNode("normalizeInput", (state) => ({
    // 纯代码节点：不做模型调用，只清理输入
    normalizedText: state.userText.replace(/\s+/g, " ").trim(),
  }))
  .addNode("classifyIntent", async (state) => ({
    // 模型节点：把归一化后的文本交给意图分类
    intent: await classifyIntent(state.normalizedText),
  }))
  .addEdge(START, "normalizeInput")       // 入口边：图从 normalizeInput 开始
  .addEdge("normalizeInput", "classifyIntent")
  .addEdge("classifyIntent", END)         // 出口边：classifyIntent 完成后结束
  .compile();                             // compile 之后才能得到可执行的图
```

LangGraph 用节点和边组织请求内状态、执行顺序和分支。仅调用 `compile()` 不会自动获得持久化恢复能力：需要跨进程恢复时，可以配置持久化 checkpointer，也可以由业务数据库保存 Workflow Session。框架检查点与业务任务状态应明确各自的职责，避免两套状态互相覆盖，详见 [LangGraph Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence)。

#### Zod：TypeScript 类型之外的运行时边界

TypeScript 只在编译时检查。模型返回的数据、浏览器提交的数据和数据库读出的 JSON，在运行时都可能不符合预期。

Zod 同时用于：

- RPC 请求校验；
- API 响应校验；
- LangChain 结构化输出校验；
- Skill Manifest 校验；
- Tool 输入输出校验；
- 前端过程事件校验。

```ts
// 过程事件：页面“过程轨迹”面板里每一条状态的统一结构
const ProcessEvent = z.object({
  version: z.literal(1),        // 协议版本，前端按版本决定如何解析
  turnId: z.string(),           // 本轮对话 ID，用于把事件归到同一轮
  sequence: z.number().int().nonnegative(), // 轮内序号，前端据此幂等合并、排序
  stage: z.enum([
    // 事件所属阶段：receive 接收 → context 上下文 → safety 安全 → intent 意图
    // → emotion 情绪 → relationship 关系 → routing 路由 → strategy 策略
    // → memory 记忆 → generation 生成 → quality 质量 → finish 完成
    "receive", "context", "safety", "intent",
    "emotion", "relationship", "routing",
    "strategy", "memory", "generation", "quality", "finish",
  ]),
  status: z.enum([
    // 阶段状态：started 开始 / running 进行中 / completed 完成
    // / skipped 跳过 / failed 失败 / canceled 取消
    "started", "running", "completed",
    "skipped", "failed", "canceled",
  ]),
  summary: z.string().max(240), // 给页面展示的一句话摘要，限制长度防止撑爆 UI
});
```

#### RPC：路由类型与浏览器请求封装

项目将业务 API 组织在 `/rpc/*` 路径下，同时导出 Hono 路由树的 `AppType`。服务端集成可以把这个类型传给 `hc`，由路由定义推导请求参数和响应类型：

```ts
// API 侧导出路由树类型
app.route("/", routes);
export type AppType = typeof routes;

// Web 服务端集成按路由树创建类型安全客户端
export function createApiClient(baseURL = getWebServerEnv().API_BASE_URL) {
  return hc<AppType>(baseURL);
}
```

浏览器请求还需要处理同源代理、Cookie、401 刷新和重试，当前实现统一走认证 HTTP 封装。例如：

```ts
export function postPing(
  payload = pingRequest,
): Promise<ApiResponse<PingResponse>> {
  return http.post<PingRequest, PingResponse>("/rpc/system/ping", payload);
}
```

这里需要区分两种保证：Hono 客户端的类型来自路由推导；浏览器 HTTP 封装使用共享 Contracts 的类型参数，并通过服务端 Schema 执行运行时校验。类型参数本身不能证明任意 URL 与响应结构一定匹配。

生产浏览器通过 `/api/*` 访问同源代理，代理再转发到 API 的 `/rpc/*` 或 `/auth/*` 路径。Chat 请求由 Vercel AI SDK 管理消息流和取消，仍然遵守相同的 Cookie 与刷新边界。

#### 边缘部署：区分计算、数据位置与请求生命周期

这个案例使用 Cloudflare 承载应用入口、数据库和对象存储。计算可以在边缘接手请求，数据访问和模型调用仍然需要网络往返，不能把边缘部署等同于所有依赖都在用户附近。

- **Workers**：承接鉴权、编排与流式转发。模型推理发生在模型供应商的服务中，应分别度量网络、数据库和模型首 Token 延迟。
- **D1**：保存关系型业务数据。写入在主实例完成；需要读复制时，应结合 Sessions API 和一致性要求设计，刚写入的数据不能假设在任意副本立即可见，参见 [D1 Read Replication](https://developers.cloudflare.com/d1/best-practices/read-replication/)。
- **R2**：保存文件对象。浏览器缓存、Worker 响应缓存和对象存储是不同层次；启用 CDN 缓存需要显式配置对应缓存能力，单独返回 `Cache-Control` 不能证明当前链路已经命中边缘缓存。涉及身份或权限的数据，应采用适当的私有缓存策略。

Workers 的 CPU 执行时间与 HTTP 请求的墙钟时间需要分开理解：等待模型和网络 I/O 不等于持续消耗 CPU。HTTP 请求在客户端保持连接时可以持续流式响应，应用仍应设置自己的截止时间、取消信号和容量上限。响应结束后，`waitUntil()` 只提供有限的延续窗口，不能替代可靠任务系统。平台行为以 [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) 和 [Workers Cache](https://developers.cloudflare.com/workers/cache/) 为准。

| 负载特征 | 设计重点 |
| --- | --- |
| 鉴权、查询与业务编排 | 控制 CPU、数据库往返和首字节延迟 |
| 模型流式回复 | 设置总截止时间、取消传播、输出上限和中断状态 |
| 需要常驻内存或本地磁盘的服务 | 评估传统服务器、容器或专门的有状态服务 |
| 必须完成的异步任务 | 保存任务状态，使用队列或任务表实现领取、重试与补偿 |
| 可丢失的短时收尾工作 | 在允许的运行窗口内使用 `waitUntil()`，并记录失败 |

部署形态不会改变一致性要求。边缘应用同样需要幂等、租约和恢复机制；是否使用队列、容器或长连接服务，应由任务特征决定。

#### Monorepo、组件库和 Tailwind CSS：共享边界，不共享耦合

当前 Monorepo 中适合共享的内容：

| 共享内容                   | 当前落点                                                  | 解决的问题                                   |
| ---------------------- | ----------------------------------------------------- | --------------------------------------- |
| 请求、响应和枚举               | `packages/contracts`                                  | Web 和 API 各写一份类型，最终语义漂移                 |
| 基础 UI                  | `packages/ui`                                         | Button、Card、Input、Label、Separator 等重复实现 |
| 样式合并                   | `tailwind-merge`                                      | 组件组合时出现 class 冲突                        |
| TypeScript / ESLint 配置 | `packages/typescript-config`、`packages/eslint-config` | 每个应用规则不一致                               |
| RPC 调用封装               | Web `src/http.ts`、`src/lib/api-url.ts`                | 页面不重复处理域名、路由、Cookie 和错误                 |

组件基础由四组工具组成：

- **Radix UI**：提供“无头”交互组件——弹窗、提示框等只带交互逻辑和无障碍行为，不带样式，长相完全由我们定；
- **class-variance-authority**：用声明方式管理组件变体——按钮的尺寸、配色组合预先定义成几个有名字的变体，页面不用手写 if/else 拼 class；
- **clsx + tailwind-merge**：clsx 组合条件类名，tailwind-merge 消解其支持的 Tailwind 类冲突，两者不替代 CSS 本身的层叠规则；
- **Tailwind CSS**：原子类样式基础，样式直接写在标签上。

packages/ui 把上面四件组合成 Button、Card、Input 等自有组件，业务状态仍留在业务模块。

共享关系有两条边界：

- **共享契约**：Zod Schema 前后端共用，重点不是少写类型，而是把运行时输入也纳入同一份契约——服务端构造过程事件，页面按同一结构合并过程轨迹；
- **不共享耦合**：共享包不承载 Chat Turn、记忆准入、Skill 执行等业务流程，它们留在 API 或页面业务模块。



## 3. 认证与用户系统

用户打开页面时，系统需要回答三个问题：

1. 这是谁；
2. 这个用户能不能访问当前 Agent（周野）及其 Conversation；
3. 这次请求是否还在有效 Session 内。

### 3.1 认证时序

![认证时序图](./agent-from-zero-figures-v2/03-auth-sequence.png)

这几个对象解决的是不同问题：

| 对象                     | 保存位置                                | 作用                        |
| ---------------------- | ----------------------------------- | ------------------------- |
| Session                | D1 `auth_sessions`                  | 保存用户、应用、过期时间和撤销状态         |
| Access Token           | HttpOnly Cookie；数据库不保存原文            | 短期访问凭证，API 每次请求验证         |
| Refresh Token          | HttpOnly Cookie；D1 保存 `jti` 哈希和轮换关系 | Access Token 过期后换取新 Token |
| Conversation Ownership | D1                                  | 确认用户是否拥有当前 Agent 和会话      |

Access Token 和 Refresh Token 分别承担高频访问与会话延续的职责。短期访问凭证配合可轮换的刷新凭证，可以降低长期凭证的使用频率；刷新凭证的轮换与重放检测可参考 [OAuth 2.0 Security Best Current Practice 的第 4.14 节](https://www.rfc-editor.org/rfc/rfc9700#section-4.14)，两类凭证的职责也可参见 [Auth0 的 Refresh Tokens 说明](https://auth0.com/docs/secure/tokens/refresh-tokens)。这里采用的是应用自有的登录会话设计，不表示实现了完整 OAuth 授权服务器。

- **Access Token 用于每次受保护请求**，因此设置较短有效期，本例为 15 分钟。单靠 JWT 签名无法判断签发后的撤销状态；本项目还会查询数据库中的 Session，撤销 Session 后，请求即可被拒绝。
- **Refresh Token 仅在刷新流程使用**，本例有效期为 30 天，并在成功刷新后轮换。服务端保存其 `jti` 哈希和使用状态，检测到已使用 Token 的重放时撤销整个 Session。
- 如果只使用一个长期 Bearer Token，又不查询服务端会话状态，凭证泄露后的有效窗口会很长。双 Token 并非所有应用的唯一方案；这里选择它，是为了分别管理高频访问和会话续期。

这些机制降低风险，但不能保证凭证失窃后立即被发现。Access Token 的访问受有效期和 Session 状态约束；Refresh Token 的重放检测只有在旧凭证被再次提交时才会触发。

登录态与刷新机制：

- **判断登录**：页面通过“当前用户”请求确认登录态；访问凭证过期时先尝试受控刷新，刷新凭证失效或会话撤销后再跳登录页；Token 本身始终不暴露给页面代码；
- **请求凭证**：登录后的 Web 请求默认走 HttpOnly Cookie，页面读不到、也不需要读；
- **并发刷新合并**：收到 401 时用共享 Promise 合并当前页面内的刷新，并在支持 Web Locks 的浏览器中协调多个标签页，刷新后只重试原请求一次；若不合并，两次刷新携带同一个 Refresh Token，后到的一次可能触发重放检测。因此刷新策略还需要区分重复请求、响应丢失与真实重放，不能只依赖前端锁。

HttpOnly 限制脚本直接读取认证 Cookie，但不能阻止受感染页面代用户发请求。生产环境还需要 HTTPS、Secure、适当的 SameSite，以及写请求的 Origin 或 CSRF 校验；跨域凭证请求的 CORS 也必须限制到受信任来源，参见 [OWASP CSRF 防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)。

Refresh Token 不一定必须是 JWT，也可以是随机不透明字符串加数据库哈希。当前项目使用 JWT，是因为它可以携带 `sub`、`sid`、`app` 和 `jti`，服务端能先完成签名和 Claims 校验——签名回答“内容有没有被改过”，Claims 校验回答“内容里的声明现在是否还成立”（exp 未过期、app 匹配当前应用、sub 存在等），这两步都不需要查库；真正是否有效，仍然要查 Session 和 Token 状态。

### 3.2 JWT 生成规则

JWT 由 Header、Payload 和 Signature 组成。签名解决内容是否被改过，不代表这个 Token 仍然有效；过期、Session、角色和撤销状态仍需要服务端检查。

Access Token 使用独立的 `JWT_ACCESS_SECRET` 和 HS256 签名：

```ts
// 签名与验签使用 jose 库（SignJWT 签发、jwtVerify 校验），轻量且原生支持边缘运行时；
// 签发 Access Token：payload 里只放“这次访问是谁、属于哪个 Session、什么角色”
const accessToken = await new SignJWT({
  sid: session.sessionId,   // Session ID：撤销 Session 后，后续会话校验将失败
  app: session.app,         // 应用身份（web / admin），防止跨应用冒用
  roles: session.roles,     // 角色列表，供路由做权限判断
})
  .setProtectedHeader({ alg: "HS256", typ: "JWT" }) // 签名算法与类型
  .setSubject(session.userId)                       // sub：用户 ID
  .setIssuedAt(nowSec)                              // iat：签发时间
  .setExpirationTime(nowSec + accessTtlSec)         // exp：过期时间（当前 15 分钟）
  .sign(accessSecret);                              // 用 Access 专用密钥签名
```

```ts
// Access Token 的 payload 长这样（示意）：
{
  sub: userId,        // 用户 ID
  sid: sessionId,     // Session ID
  app: "web",         // 应用身份
  roles: ["web_user"],// 角色
  iat: issuedAt,      // 签发时间戳
  exp: issuedAt + accessTtl, // 过期时间戳
}
```

Access Token 没有单独生成 `jti`，因为当前项目把它作为短期请求凭证；撤销主要通过 `sid` 对应的 Session 完成。每次请求验证签名后，还会查询 `auth_sessions`，所以 Session 撤销后，新的受保护请求会被拒绝。已经开始的长任务如需即时停止，还要设计取消或执行前再授权。

Refresh Token 使用独立的 `JWT_REFRESH_SECRET`，并使用 `uuidv7()` 生成 `jti`：

```ts
const jti = uuidv7(); // 为每个 Refresh Token 生成全局唯一 ID（uuidv7 带时间序）
// 签发 Refresh Token：payload 里放 jti，服务端用它做轮换和重放检测
const refreshToken = await new SignJWT({
  sid: session.sessionId, // 关联的 Session
  app: session.app,       // 应用身份
  jti,                    // Token 自身 ID；用于关联服务端轮换记录
})
  .setProtectedHeader({ alg: "HS256", typ: "JWT" })
  .setSubject(session.userId)
  .setIssuedAt(nowSec)
  .setExpirationTime(nowSec + refreshTtlSec) // 当前 30 天
  .sign(refreshSecret); // 用 Refresh 专用密钥签名，与 Access 密钥隔离
```

```ts
// Refresh Token 的 payload 长这样（示意）：
{
  sub: userId,        // 用户 ID
  sid: sessionId,     // Session ID
  app: "web",         // 应用身份
  jti: refreshTokenId,// Token 唯一 ID，轮换与重放检测的依据
  iat: issuedAt,      // 签发时间戳
  exp: issuedAt + refreshTtl, // 过期时间戳
}
```

当前生产配置中，Access Token 有效期为 15 分钟，Refresh Token 有效期为 30 天。实际有效期由 Worker 环境变量控制。JWT 的 `iat`、`exp` 使用秒，数据库中的 `*_ms` 使用毫秒，签发与查询时需要明确转换，避免混用时间单位。

配置位于 Worker 的环境变量和 Secret：

```text
wrangler.jsonc / 环境变量：
APP_ENV                  # 运行环境：development / test / production
ACCESS_TOKEN_TTL_SEC     # Access Token 有效期（秒）
REFRESH_TOKEN_TTL_SEC    # Refresh Token 有效期（秒）
WEB_ORIGIN               # 允许写入 Cookie 的前端 Origin
DEEPSEEK_BASE_URL        # 模型服务地址
DEEPSEEK_MODEL           # 默认模型名

Worker Secret（不入 Git、不进前端 Bundle）：
JWT_ACCESS_SECRET        # Access Token 签名密钥
JWT_REFRESH_SECRET       # Refresh Token 签名密钥
DEEPSEEK_API_KEY         # 平台模型密钥
```

配置外置的原因是：不同环境使用不同密钥、域名和有效期；Secret 不能进入 Git 和前端 Bundle；修改安全策略或模型供应商时不需要改业务代码。

### 3.3 Refresh Token 轮换

![Refresh Token 轮换与重放检测](./agent-from-zero-figures-v2/04-refresh-rotation.png)

Refresh Token 的 `jti` 以哈希形式写入数据库，不保存原始 Token：

前置流程先完成签名、Claims、Session、应用和角色校验，再签发下一组凭证。轮换阶段的关键代码如下：

```ts
// 新凭证只有在数据库中的轮换提交成功后，才返回给客户端
const tokenPair = await issueTokenPair({
  session,
  accessSecret: env.JWT_ACCESS_SECRET,
  refreshSecret: env.JWT_REFRESH_SECRET,
  accessTtlSec: env.ACCESS_TOKEN_TTL_SEC,
  refreshTtlSec: env.REFRESH_TOKEN_TTL_SEC,
});

const rotated = await rotateRefreshTokenAtomically({
  db,
  rotationId: crypto.randomUUID(), // 本次消费操作的唯一标识
  oldTokenId: currentToken.tokenId,
  newTokenId: tokenPair.refreshJti,
  sessionId: currentToken.sessionId,
  jtiHash: await hashTokenJti(tokenPair.refreshJti),
  issuedAtMs: nowMs,
  expiresAtMs: refreshExpiresAtMs,
  usedAtMs: nowMs,
});
if (!rotated) throw refreshRotationConflictError();
```

`rotateRefreshTokenAtomically` 表示原子轮换的仓储边界：只有本次请求成功消费旧 Token，才允许保存新 Token、替代关系和 Session 时间。所有写入需绑定同一个不可重复的消费标识；时间戳不能作为消费权证明。事务中没有抛错，也不等于条件更新成功，调用方必须检查消费结果。

一次刷新包含：

1. 验证签名、Session、应用和过期时间；
2. 检查 Token 是否已经使用或撤销；
3. 准备新 Token 对和唯一轮换标识；
4. 在同一事务中消费旧 Token，保存新记录、父子关系与 Session 状态；
5. 只有提交成功后，才把新 Token 对写回客户端；
6. 确认发生凭证重放时，按会话安全策略撤销 Session 并重新认证。

数据库不保存完整的 Access Token 或 Refresh Token，只保存刷新凭证的摘要、记录标识、轮换关系与状态。

刷新成功后，API 通过 `Set-Cookie` 写回新的 Token 对；凭证失效或会话撤销时，客户端清理登录态。网络失败和上游暂时不可用应与凭证失效区分，避免误删仍有效的会话。即使没有攻击，并发刷新或响应丢失后重试也可能再次提交旧 Token，因此前端合并刷新与服务端处理重放需要配套设计。

### 3.4 Conversation Turn Lease 与事务

同一个 Conversation 如果同时收到两条消息，两个请求都读取到相同上下文并开始生成，可能出现两条回复互相覆盖、顺序错乱或记忆重复写入。

项目在 `agent_conversations` 上保存：

```text
active_turn_id              # 当前正在回复的请求 ID；空闲时为 NULL
active_turn_started_at_ms   # 该请求开始的时间戳，用于判断租约是否过期
```

获取租约使用带条件的更新：

```sql
-- 尝试把“当前轮”登记为自己的请求 ID：
UPDATE agent_conversations
SET active_turn_id = ?, active_turn_started_at_ms = ?
WHERE id = ?              -- 目标会话
  AND user_id = ?         -- 同时校验归属，避免越权登记
  AND (
    active_turn_id IS NULL                          -- 会话空闲，可以直接登记
    OR active_turn_started_at_ms < ?                -- 绑定计算后的过期阈值，例如当前毫秒时间减 180000
  );
-- 影响行数为 1 表示抢到租约；为 0 表示别人正在回复，本请求返回“这段对话正在回复”
```

只有一条请求能更新成功：成功者继续生成，失败者返回“这段对话正在回复”；后续请求可接管超过 3 分钟的租约，避免崩溃后永久占用。租约时长应覆盖任务预算并留出收尾余量；长任务需要续租或拆分。保存回复和释放租约时，都必须校验当前 `turnId`，过期执行者不能覆盖新一轮结果。

“要么全成功、要么全失败”的保证来自两层：

- **单条语句靠数据库**：租约获取只是一条带条件的 `UPDATE`，数据库保证它要么整体生效、要么整体不生效，正常争抢同一有效租约时只有一个请求可以成功；租约过期后的旧请求仍需校验轮次，避免覆盖新一轮结果；
- **关联写入使用批量事务**：一个动作要同时写多张表时（保存消息、保存记忆），项目把多条语句打包进一次 D1 批量事务（`batch`）：语句执行失败时整体回滚。条件更新影响 0 行通常不构成 SQL 错误，因此每一条后续写入还要验证本次操作确实取得了写入权，参见 [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)。

## 4. 模型接入与部署

需要语义理解或自然语言生成时，系统调用模型；已经确定的业务查询结果也可以直接通过模板返回。父亲的消息如何安全地到达模型、再流式回来，是本章的工程问题。

模型服务被放在 Provider Gateway 后面。Gateway 不是另一个模型，而是负责供应商配置、请求安全、协议适配和流式边界的适配层。

如果在每个业务模块里直接调用 `fetch(modelUrl)`，模型地址、API Key、请求协议、超时和错误处理会散落在代码中。替换供应商时，记忆、策略和 Skill 都要跟着改。

当前配置分两类：

- 平台默认模型：API Worker 从 Worker Secret 和环境变量读取 API Key、Base URL、模型名；
- 用户自定义模型：API Key 只在当前浏览器保存，通过请求体传到 API Worker，由 Worker 转发到通过校验的模型地址，不写入 D1。

### 4.1 模型接入流程

![模型接入流程图](./agent-from-zero-figures-v2/05-model-flow.png)

### 4.2 LangChain：结构化输入与结构化输出

结构化输入把当前对话需要的材料限制在明确字段内：

```ts
// 交给模型的上下文是一个字段固定的 JSON 字符串，而不是随意拼接的长文本：
const context = JSON.stringify({
  userText,        // 父亲本轮发送的文本
  recentMessages,  // 当前会话最近已完成消息
  activeMemories,  // 当前 Agent 的长期记忆
  safety,           // 先前安全分析结果
  agentGuardrails, // Agent 的边界和人设约束
});
```

结构化输出使用 Zod Schema 描述业务结果：

```ts
// 意图分析的 Schema：沿用 2.3 节的字段定义
const IntentSchema = z.object({
  primary: z.enum([
    "casual_chat",         // 日常聊天
    "emotional_support",   // 情绪支持
    "relationship_advice", // 关系建议
    "unclear",             // 意图不明确
  ]),
  confidence: z.number().min(0).max(1), // 置信度
  shouldClarify: z.boolean(),          // 是否先澄清
});

// Prompt 模板与结构化输出模型串联后调用；返回值已通过 Schema 校验
const result = await prompt
  .pipe(model.withStructuredOutput(IntentSchema))
  .invoke({ context });
```

模型结果应依次通过结构校验与业务校验。低置信度可以归为 `unclear`，但模型报告的置信度只是判断信号，需要用评测集校准。格式校验失败、字段间冲突和缺少事实依据，应分别处理，不能用一个看似合理的默认值掩盖错误。

### 4.3 模型参数

| 参数 | 选择原则 |
|---|---|
| `temperature` | 分类、情绪和关系分析使用低温度；最终回复根据角色表现调整 |
| `maxTokens` | 限制分析和回复长度，控制成本和异常输出 |
| `maxRetries` | 由业务层控制降级，不让 SDK 无限重试 |
| `reasoningEffort` | 仅在模型协议支持时透传 |
| `wireApi` | 在 Chat Completions 和 Responses 之间选择协议 |

### 4.4 接入模型的三层安全边界

模型接入的安全边界分三层，从内到外依次是密钥、出站地址和容量与失败处理：

- **第一层：密钥与配置。** 平台密钥放 Worker Secret，不进入 Git 和前端 Bundle；用户自定义密钥由浏览器提交，经 Worker 转发，不写入业务数据库。浏览器中的自定义密钥仍需防范 XSS 和扩展读取等风险。
- **第二层：出站 URL 校验。** 供应商地址策略由服务端控制。固定供应商可以使用允许名单；需要支持用户自定义公开服务时，应结合受控出站代理或网络策略，检查解析后的 IP，排除私有、环回与链路本地目标。限制协议、端口、URL 凭据和额外参数，并禁用重定向或对每一跳重新校验，避免 DNS 变化和重定向绕过。
- **第三层：容量与失败兜底。** 限制请求体、单条消息、上游流和最终回复的大小；处理超时、客户端断开、空响应、上游错误和解析失败。可选分析失败时使用保守默认；安全判断或授权无法确认时，停止受保护操作，普通对话采用预设的安全回应。

第二层里每条 URL 校验分别对应具体风险：

| 校验                             | 防止的问题               |
| ------------------------------ | ------------------- |
| 禁止 userinfo                    | 防止把用户名和密码藏在 URL 中   |
| 限制 query / fragment | 保持 Base URL 语义明确，避免凭据和额外配置被误嵌入地址 |
| 生产环境限制标准 HTTPS 端口              | 防止请求进入未审核的非标准服务     |
| 服务端地址策略、DNS/IP 检查与出站控制 | 限制可访问目标，不让模型或用户输入扩大网络权限 |
| 拒绝私有、环回、链路本地等地址范围 | 阻止访问本机、内网或云元数据等敏感目标 |
| 手动处理重定向                        | 防止初始校验通过后跳到另一个未校验地址 |

供应商协议差异收敛在 Gateway，不让业务模块感知具体 URL 和请求格式。

## 5. Agent 记忆管理系统

父亲说过“我喜欢晚上跑步”。下周他再提起跑步时，周野应该还记得——记忆就是让这件事成立的部分。

短期记忆回答“这几轮正在聊什么”，长期记忆回答“跨会话需要保留什么”。

### 5.1 两种记忆

| 类型   | 典型内容                 | 生命周期                    | 用途          |
| ---- | -------------------- | ----------------------- | ----------- |
| 短期记忆 | 最近消息、会话摘要、当前输入       | 当前 Conversation 或最近若干轮  | 理解指代、语气和上下文 |
| 长期记忆 | 父亲明确表达的偏好、边界、目标和重要事实 | Agent 级，可跨 Conversation | 保持周野的连续性    |

偏好、生日等记忆也属于用户数据，需要按需求最小化保存，并约定授权、用途和保留期限。长期记忆默认按用户和 Agent 双重隔离；需要共享时，必须设计明确的共享范围与授权。读取记忆还需要通过数据访问策略，普通聊天中的自动注入与显式 Tool 检索应使用相同的授权边界。记忆设置页里“关闭”和“删除”是两件事：关闭表示不再读写长期记忆，但历史记忆保留、可以随时重新打开；删除则把对应记忆标记为删除，停止检索和上下文注入，列表也不再展示。

### 5.2 记忆读写总览

![记忆读写总览](./agent-from-zero-figures-v2/06-memory-sequence.png)

### 5.3 记忆准入筛选

![记忆准入筛选流程](./agent-from-zero-figures-v2/07-memory-admission.png)

“我最近有点累”通常属于临时状态；“以后不要连续追问我的加班安排”可能是稳定边界；“我的 API Key 是……”直接拒绝保存。

下面是准入流程伪代码，辅助函数表示设计职责：

```ts
// 后台任务把一条候选事实写入长期记忆前的最后检查
async function commitCandidate(candidate, ticket) {
  // 检查 1 来源校验：候选内容必须能回到父亲本轮原话，
  // 返回 null 表示对不上原话（模型推测），直接放弃
  const source = groundMemoryAssertion(
    ticket.userText,
    candidate.content,
  );
  if (!source) return;

  // 检查 2 数据分级：不保存密钥、凭证以及策略禁止保存的敏感信息
  if (isUnsafeMemoryText(source)) return;

  // 检查 3 去重：规范化 Key 后若已有同一条有效记忆，不再重复插入
  if (await activeMemoryExists(normalizeMemoryKey(source))) return;

  // 检查 4 revision：预筛选期间用户可能关闭、删除或修改记忆
  if (ticket.revision !== await currentAgentRevision()) return;

  // 前面的读取只做预筛选；最终事务再次校验开关、来源和版本
  await commitMemoryIfCurrent({
    source,
    candidate,
    sourceMessageId: ticket.sourceMessageId,
    expectedRevision: ticket.revision,
  });
}
```

检查与写入之间可能发生用户操作，因此 `revision` 校验必须进入最终 SQL 条件或事务，唯一索引负责拦住并发重复写入。只在事务外先查一次版本或是否重复，仍然存在竞态。

写入冲突时会发生什么？分两种情况：

- **同一句话说了两次**：“我喜欢晚上跑步”出现两遍。写入前按规范化 Key 去重（检查 3），第二遍发现已有同一条有效记忆，直接跳过，列表里不会出现两条一样的记忆。
- **纠正自己说过的话**：先说“我喜欢咖啡”，后说“我不喜欢咖啡”。这不是重复而是纠正：一次事务里同时停用旧记忆、写入新记忆，并在两条之间记录“新取代旧”的关系，读取端只选择有效版本。停用、插入、记关系三步在同一事务里完成（也就是 3.4 节讲的多语句事务），不会出现“新旧同时有效”的半写状态（另见 5.4 第三点）。

完全重复与语义近似是两类问题。规范化键和唯一索引适合处理前者；“晚上跑步”和“每晚慢跑”这样的近似事实，需要额外的候选匹配和冲突判断。合并时保留来源、时间与版本，低置信度候选不要自动覆盖既有事实。记忆治理还应包含敏感信息处理、注入防御和删除策略，可参考 [OWASP Agent Security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)。

### 5.4 容易遗漏的点

| 要注意的点 | 处理方式 |
| --- | --- |
| 模型建议不等于事实 | 候选判断和事实抽取只提出候选；代码再检查来源、敏感信息、`revision` 和去重，决定是否写入 |
| 后台写入可能过期 | 异步任务记录排队时的 `revision`；用户期间关闭、删除或修改记忆后，版本变化，本次任务放弃写入 |
| 重复和纠正要可追溯 | `normalized_key` 去掉完全重复；纠正时在同一事务里停用旧记忆、写入新记忆并记录替代关系 |
| 记忆不能阻塞回复 | 回复持久化后异步处理；需要可靠完成时，将任务记录与回复一并提交，再用任务表或队列重试；后台状态写入失败不改变已完成回复的结果 |

## 6. 对话策略系统

对话策略决定周野如何接住父亲的话。其中语义判断交给模型：安全边界、意图、情绪和关系阶段由模型给出结论；而约束交给代码：路由分支、回复预算和阶段上限由代码决定。

这里先解释一个贯穿本章的词：**动作预算**。它指策略给一次回复设定的数量上限和动作清单——最多说几句、最多问几个问题、最多给几条建议、允许哪些动作（如先接住情绪）、禁止哪些动作（如说教）。模型在预算内组织语言，代码在预算外做确定性检查。

### 6.1 一次对话的策略流程

![对话策略流程图](./agent-from-zero-figures-v2/08-strategy-flow.png)

以开头那句话为例，一组可能的分析结论是：

- 安全：普通家庭交流；
- 意图：关心近况、继续聊天；
- 情绪：关心，可能带询问；
- 关系：结合历史判断沟通距离；
- 路由：轻松陪伴或温和澄清；
- 策略：先回应关心，有事实依据时再解释原因，最多追问一个问题，不凭空补写晚归细节；
- 质量：检查句数、问题数、说教和内部标签。

可能的回复是：

> “回来晚了，让你担心了。爸，你今天也忙到这么晚？”

### 6.2 各阶段的功能与枚举

每个阶段先说明功能，再列出当前实现的枚举值（英文 → 中文），便于结合代码查阅。

**安全**：判断本轮交流是否安全，并给出边界动作；结论决定是否允许继续普通对话、是否需要危机支持。

| 枚举值 | 含义 |
|---|---|
| `safe` | 普通安全交流 |
| `caution` | 需要谨慎回应 |
| `redirect` | 把话题引开 |
| `block` | 阻断当前请求 |
| `crisis` | 危机场景，进入危机支持 |

**意图**：判断父亲这句话想要什么，决定周野回应的方向；置信度不足时归为不明确并要求澄清。

| 枚举值                         | 含义        |
| --------------------------- | --------- |
| `casual_chat`               | 日常聊天      |
| `emotional_support`         | 情绪支持      |
| `relationship_advice`       | 关系建议      |
| `romantic_flirt`            | 轻松调情      |
| `companionship_presence`    | 陪伴在场      |
| `roleplay`                  | 角色扮演      |
| `life_sharing`              | 生活分享      |
| `memory_update`             | 更新记忆      |
| `preference_setting`        | 设置偏好      |
| `agent_feedback`            | 对周野的反馈    |
| `conversation_repair`       | 修复对话      |
| `date_or_activity_planning` | 约会或活动规划   |
| `creative_request`          | 创作类请求     |
| `meta_question`             | 关于周野自身的提问 |
| `unclear`                   | 意图不明确，先澄清 |

**情绪**：情绪节点依次回答三个问题：父亲现在是什么情绪？这股情绪的倾向如何？周野需要先做什么？三组结论连同安全结论、关系阶段一起送入路由节点，由代码规则决定回应姿态——情绪节点负责“读出情绪”，路由节点负责“按情绪定姿态”。例如情绪节点给出 needsComfort（需要安慰），路由会倾向 warm_comfort（温暖安慰）或 deep_comfort（深度安慰）；给出 needsDeescalation（需要降温），路由走 calm_deescalation（冷静降温）；安全边界要求拒绝或危机支持时，路由无条件让位。

| 枚举值 | 含义 |
|---|---|
| `neutral` / `happy` / `tired` / `lonely` / `sad` / `anxious` / `angry` / `jealous` / `embarrassed` / `affectionate` / `playful` / `confused` / `disappointed` / `stressed` / `hurt` | 主要情绪：平静 / 开心 / 疲惫 / 孤独 / 难过 / 焦虑 / 生气 / 嫉妒 / 尴尬 / 亲近 / 顽皮 / 困惑 / 失望 / 压力 / 受伤 |
| `positive` / `neutral` / `negative` / `mixed` | 正负倾向：正面 / 中性 / 负面 / 混合 |
| `low` / `medium` / `high` | 反应激烈程度：平静 / 中等 / 激动 |
| `intensity`（0–1 数值） | 情绪强度，越大越强烈 |
| `needsComfort` / `needsDeescalation` / `needsClarification` | 布尔信号：需要安慰 / 需要降温 / 需要澄清 |
| `light` / `warm` / `soft` / `playful` / `calm` / `serious` / `reassuring` / `apologetic` | 回复语气：轻松 / 温暖 / 轻柔 / 俏皮 / 平静 / 严肃 / 安抚 / 致歉 |


这里混合列出了枚举、数值与布尔字段，三者在 Schema 中应分别建模。

**关系**：结合历史消息判断当前沟通距离，决定回复的亲疏分寸；代码会按历史量和风险信号设置上限。

| 枚举值 | 含义 |
|---|---|
| `new_connection` | 新连接 |
| `warming_up` | 升温中 |
| `comfortable_chat` | 稳定沟通 |
| `trusted_companion` | 信任陪伴 |
| `close_bond` | 关系亲近 |
| `repairing` | 修复期 |
| `boundary_sensitive` | 边界敏感 |
| `dependency_watch` | 依赖观察 |

本表包含可复用引擎中的通用枚举。父子场景应收紧为家庭关系允许的回应范围；恋爱化或性化意图只能用于风险识别和拒绝，不能因为某个枚举存在就启用对应回应。

**路由**：把安全和情绪结论映射到一种回应姿态，是产品规则而非模型自由发挥。

| 枚举值 | 含义 |
|---|---|
| `light_companion` | 轻松陪伴 |
| `warm_comfort` | 温暖安慰 |
| `deep_comfort` | 深度安慰 |
| `playful_flirt` | 轻松调情 |
| `calm_deescalation` | 冷静降温 |
| `relationship_repair` | 关系修复 |
| `gentle_clarification` | 温和澄清 |
| `practical_support` | 实际支持 |
| `quiet_presence` | 安静陪伴 |

**策略**：把路由落成一次回复的动作预算：句数区间、问题上限、建议上限、开场动作、允许与禁止的动作。

| 枚举值 | 含义 |
|---|---|
| `quiet_presence` | 安静陪伴 |
| `warm_companion` | 温暖陪伴 |
| `deep_empathy` | 深度共情 |
| `playful_flirt` | 轻松调情 |
| `calm_boundary` | 冷静边界 |
| `relationship_repair` | 关系修复 |
| `gentle_clarify` | 温和澄清 |
| `practical_support` | 实际支持 |
| `roleplay_flow` | 角色扮演推进 |
| `memory_ack` | 记忆确认 |

预算字段不是枚举，而是一组数值与行为约束：句数区间（1–8）、问题上限、建议上限、开场动作、允许 / 禁止动作清单，以及回复节奏 `still` / `soft` / `natural` / `lively` / `focused`（静止 / 轻柔 / 自然 / 活泼 / 专注）。

**质量**：把安全违规与表达质量分开。隐私、越权等高风险问题需要阻断或脱敏；句数、语气等问题可以告警、降级或做有次数上限的重写，不能假设简单截断就一定安全。

| 枚举值 | 含义 |
|---|---|
| `too_many_sentences` | 句子过多 |
| `too_many_questions` | 问题过多 |
| `too_many_suggestions` | 建议过多 |
| `internal_label_leak` | 内部标签泄露 |
| `breaks_immersion` | 打破角色沉浸 |
| `forbidden_lecture` | 说教 |
| `forbidden_over_explain` | 过度解释 |
| `forbidden_premature_advice` | 过早提供建议 |
| `forbidden_intense_flirt` | 过度调情 |
| `forbidden_aggressive_siding` | 激进站队 |
| `forbidden_diagnosis` | 诊断式断言 |
| `forbidden_pressure` | 施压 |
| `forbidden_real_world_promise` | 现实世界承诺 |

**过程事件**：页面过程轨迹的阶段与状态，用于展示执行阶段、状态与公开摘要，不暴露模型的内部推理过程。

| 枚举值 | 含义 |
|---|---|
| `receive` → `context` → `safety` → `intent` → `emotion` → `relationship` → `routing` → `strategy` → `memory` → `generation` → `quality` → `finish` | 接收 → 上下文 → 安全 → 意图 → 情绪 → 关系 → 路由 → 策略 → 记忆 → 生成 → 质量 → 完成 |
| `started` / `running` / `completed` / `skipped` / `failed` / `canceled` | 开始 / 进行中 / 完成 / 跳过 / 失败 / 取消 |

### 6.3 实现方式：模型判断语义，代码守住边界

理解流程使用 LangGraph 组织，但每个节点的分工不同。用伪代码描述每个节点在做什么：

```text
安全节点：
  模型给出 安全等级 / 风险类别 / 边界动作 / 是否允许记忆抽取
  代码归一化：拒绝必须对应阻断；风险类别不许默认安全；
             模型失败 → 保留未知状态，停止受保护操作；普通对话采用预设安全回应

意图节点：
  模型给出 主要意图 / 用户需求 / 期望动作 / 关系信号
  代码处理：置信度 < 0.45 → 改为 unclear，要求先澄清（0.45 仅为示例阈值：
  结合评测集校准，低置信度不能触发高风险操作；各节点耗时度量见 RoadMap）

情绪节点：
  模型给出 主要情绪 / 强度 / 正负倾向 / 反应激烈程度 / 安慰与降温需求
  代码修正：自伤危机 → 强制提高谨慎、启用安慰和降温；
           情感依赖场景 → 禁用轻佻语气

关系节点：
  模型读取 消息数量 / 摘要 / 记忆 / 近期互动，给出 阶段 / 信任 / 亲密度
  代码设上限：历史不足 → 不许进入高亲密阶段；
             有冲突、依赖或边界风险 → 阶段降级

路由与策略节点：
  纯代码分支，按安全 → 关系 → 情绪的顺序选择策略对象
```

路由是产品规则，不再让模型自由解释：

```ts
// 方案伪代码：拒绝、危机支持和软边界分别处理，不能全部降为普通安慰
if (safety.boundaryAction === "refuse") return refusalPolicy();
if (safety.boundaryAction === "crisis_support") return crisisSupportPolicy();
if (safety.boundaryAction === "redirect") return safeRedirectPolicy();
if (safety.boundaryAction === "soft_boundary") return calmDeescalationPolicy();

// 修复期：限制追问次数，避免再次触碰伤口
if (relationshipStage.stage === "repairing") {
  return relationshipRepairPolicy({ questionLimit: 1 });
}

// 需要安慰：只接住情绪，不给建议
if (emotion.needsComfort) {
  return warmComfortPolicy({ adviceLimit: 0 });
}

// 默认：轻松陪伴，短回复
return lightCompanionPolicy({ sentenceLimit: 3 });
```

策略对象不是固定话术，而是一组限制：

```ts
{
  sentenceBudget: { min: 1, max: 3 },   // 句数预算：最少 1 句、最多 3 句
  questionLimit: 1,                     // 最多追问 1 个问题
  adviceLimit: 0,                       // 本轮不给建议
  openingMove: "acknowledge",           // 开场动作：先接住情绪
  allowedMoves: ["validate_feeling", "ask_one_question"], // 允许：确认感受、问一个问题
  forbiddenMoves: ["lecture", "over_explain"],            // 禁止：说教、过度解释
}
```

安全结果拥有最高优先级。安全边界已经决定需要拒绝或危机支持时，普通的情绪路由和回复策略可以跳过。

### 6.4 要注意的点

| 要注意的点 | 处理方式 |
| --------------- | ----------------------------------------------- |
| 安全判断晚于生成后无法可靠挽回 | 安全节点放在所有普通理解和生成之前                               |
| 模型把策略标签写进回复 | Prompt 收紧输出，服务端检查待发送内容；表达告警与敏感信息泄露使用不同处理策略 |
| 关系阶段被一句话快速推进    | 代码根据历史数量和风险信号设置阶段上限                             |
| 过程事件重复或乱序       | 事件带 `turnId` 和 `sequence`，前端 trace reducer 幂等合并 |
| 模型分析失败 | 可选分析使用保守默认；关键安全或授权无法确认时停止操作，必要时请求人工处理 |
| 回复太长、连续追问或提前说教 | 用规则记录可解释指标，再通过回归评测调整预算；规则命中不等于语义判断一定正确 |
| 质量命中后陷入重写循环 | 限定重写次数、总耗时和 Token 预算，失败后明确降级或停止 |

流式输出有一个不可忽略的边界：已经发给用户的文本，不能依赖事后质检保证撤回。高风险输出应在发送前校验或缓冲，低风险内容可以流式展示并做持续检查；检测到问题后停止后续输出，但不能宣称历史内容已被追回。输入、输出、工具校验和人工批准的分工可参考 [Guardrails and human review](https://developers.openai.com/api/docs/guides/agents/guardrails-approvals)。

## 7. Skill 系统

父亲想规划未来半年的攒钱目标，需要逐步明确目标、约束和行动计划。Skill 为这样的多步任务提供受控入口，也能为单轮回复补充回应方法和查询能力。

Skill 是 Agent 的受控能力扩展层。本文按执行方式划分三类：Prompt（改变本轮的回应方法）、Workflow（保存跨轮状态）、Tool（执行一次受控查询）。设计原则是三条：选择过程可解释，执行经过校验授权，全程留下记录。

![Skill 选择与执行流程](./agent-from-zero-figures-v2/09-skill-flow.png)

### 7.1 选择：可解释到规则与依据

选择需要兼顾显式意图、会话状态和能力匹配：

- **显式命令**：消息以 `/skill ID`（或 `/ID`）开头时，按 ID 选择候选能力，再做可用性、作用域和授权检查；显式选择不意味着绕过安全边界；
- **按类型匹配**：Prompt Skill 可使用规则评分，Workflow 优先恢复已有会话，再判断新任务是否命中，Tool 根据工具描述、显式命令或受控模型决策匹配。不同选择器不必共用同一套分数；规则权重是业务配置，不是通用 Agent 标准。
- **解释选择**：记录候选、触发方式、选择器版本、最终原因和使用过的评分。没有计算分数的路径无需编造分数。

选择结果应连同可解释依据持久化，事后能回答“这轮为什么用了这个 Skill”；记录契约明确哪些字段需要保存、如何关联本轮请求。选择之后还有两道关：清单校验（ID、版本、类型、作用范围与注册表一致）和启用检查（Binding 开关）；被禁用就不执行，并给模型一条“如实说明”的内部指令。

### 7.2 三类 Skill：各自做什么、怎么跑

#### Prompt Skill：给本轮加一种“回应方法”

命中后把该 Skill 的回应方法写进本轮回复 Prompt（如主动倾听要求“先复述感受，再回应事情本身”）。它不推进跨轮业务状态、不调用外部工具，仍需保存选择与结果记录。

#### Workflow Skill：把跨轮任务的状态存下来

“规划未来半年的攒钱目标”往往需要多轮补充和确认。Workflow 保存跨轮状态（走到第几步、已收集的信息、待回答的问题），每轮读状态 → 问本轮的问题 → 写回状态。恢复时需要先校验用户、作用域、能力版本和当前权限，再使用版本与消息标识控制重复推进：

- **revision 乐观锁**：两条消息同时推进状态时，版本号不一致的写入被拒，防止互相覆盖；
- **lastSourceMessageId**：记录最近一次处理的消息 ID；该消息重试时复用已经提交的状态与结果，避免再次推进。更早消息的重放还需要查询持久化的处理记录；恢复出的状态不代表旧授权永久有效。

#### Tool Skill：参数、授权、幂等三步执行

以记忆检索为例，执行时序如下图所示。执行前依次经过三步检查：

1. **候选与参数**：检查能力启用状态、版本和作用域，输入经过 Schema 与业务校验；
2. **授权与确认**：按当前身份、资源范围和风险级别检查权限。高风险写操作在执行前取得人工批准，批准绑定具体参数，参数变化需重新确认；
3. **幂等与执行权**：通过唯一业务键和原子状态转换领取执行权。读取已完成结果时也要重新校验权限；失败、超时和执行中状态分别处理。

检查全部通过，带超时与调用预算的 handler 才执行。输出还需检查结构、数据范围和敏感信息：确定性查询可以直接使用模板返回；需要模型综合回答时，把工具结果作为不可信数据交回模型，不能让工具结果中的指令扩大权限。

模型驱动的工具循环可以概括为：

```text
模型提出工具调用 → 校验参数与权限 → 必要时请求人工批准
  → 原子领取执行权 → 执行并记录结果 → 把结果作为数据交回模型
  → 完成任务，或在剩余预算内继续下一步
```

循环必须有退出条件，例如任务完成、步数或费用超限、重复调用、失败达到上限，或需要用户补充信息。这类有界工具循环的设计可参考 [OpenAI 的 Agent 构建指南](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)。超时也不等于外部操作已经撤销；有副作用的工具还需要下游幂等键、执行状态查询或补偿机制。工具的最小权限与完整授权检查可参考 [OWASP Tool Security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html#1-tool-security-least-privilege)。

![Tool 执行时序](./agent-from-zero-figures-v2/10-tool-sequence.png)

### 7.3 三类执行记录：Skill Run、Tool Execution、Audit

以下记录用于说明字段和排查方法，示例分数、耗时和标识不代表线上采样数据。

- **Skill Run** 回答“这轮为什么选了这个 Skill、结果如何”：

```text
# 示例行 1：规则评分命中并执行完成
skillId: active-listening             # 示例：选择一个 Prompt Skill
trigger: rule                         # 怎么选中的：规则评分（另一取值 explicit = 显式命令）
score: 14                             # 得分：语义模式 2 个 ×6 + 关键词 1 个 ×2
reason: 命中 2 个语义模式和 1 个关键词   # 人话版选择理由，事后回放用
status: completed                     # 本轮最终结果

# 示例行 2：选中了但没执行
skillId: memory-recall
status: skipped                       # 没有执行
reason: Binding 被禁用                 # 原因：当前作用域中的 Skill 启用配置关闭
```

- **Tool Execution** 回答“具体执行了什么、多久、成功没有”：

```text
# 示例行 1：首次执行并完成
toolId: agent-memory.search           # Tool ID，与 Skill ID memory-recall 区分
idempotencyKey: 用户:agent-memory.search:消息42
inputDigest: sha256:9f2c…             # 输入（检索问题）的指纹：留证但不存原文
status: completed                     # 执行成功
latencyMs: 87                         # 耗时 87 毫秒
outputJson: 3 条记忆                   # 输出摘要：命中 3 条记忆

# 示例行 2：网络重试到达，幂等键与行 1 相同
idempotencyKey: 用户:agent-memory.search:消息42
status: completed                     # 直接复用行 1 的结果返回
reason: 复用                          # handler 没有重跑
```

- **Audit** 回答“谁允许或拒绝了哪个权限”：

```text
# 示例行 1：拒绝
action: tool.execute                  # 当时在做什么：执行 Tool
decision: denied                      # 网关判定：拒绝
permission: memory:read               # 缺的权限码
scope: agent:周野                      # 请求发生的范围：这个 Agent

# 示例行 2：父亲授予读取权限后的下一次请求
action: tool.execute
decision: allowed                     # 找到 active 授权，放行
grantId: grant-77                     # 命中哪条授权记录
```

三类记录合起来支持问题回放：父亲抱怨“你怎么不记得我说的”，排查时看到 Run 里 memory-recall 被选中但 status=skipped、原因标为权限不足，Audit 里 memory:read 被拒绝，Execution 没有对应记录——说明根本没走到查记忆那一步，而不是“查了没查到”。

### 7.4 要注意的点

- **选择误命中**：用正例、反例和相近任务建立评测集，记录选择依据与最终结果，再调整规则或模型路由。分数只是匹配信号，不是能力正确性的证明。
- **启用和权限混为一谈**：Skill 启用配置（Binding）和权限授权（Grant）是两层独立控制。开关开了但权限没授 → Tool 仍被拒绝；权限授了但开关关了 → 根本不会执行。
- **把重试当新请求**：幂等键绑的是“父亲哪一条消息”，成功记录可复用，失败重试仍需争取执行权；父亲编辑后重发是新消息 ID，视为新请求正常执行。
- **Workflow 被两条消息同时推进**：revision 乐观锁让输的一方拿到冲突提示并重试，而不是静默覆盖赢家的状态。
- **Skill 失败后模型编造**：返回明确的失败或拒绝状态，不把空结果包装成成功。必要时使用确定性响应；Prompt 中的“不要编造”只能提供约束，不能构成事实正确的保证。

## 8. 数据库与接口设计

前面的章节沿着一条消息介绍了运行流程。这条链路背后还需要保存用户身份、对话历史、长期记忆和任务状态，才能在下一次请求到来时继续工作。

数据库围绕业务对象和生命周期组织，接口围绕用户动作组织。以父亲和周野的对话为例：用户拥有 Agent，Agent 下有多段 Conversation，每段 Conversation 保存多条 Message；记忆、关怀和 Skill 则围绕这条主链保存各自的配置、状态和执行记录。

### 8.1 整体结构

![数据库业务对象总览](./agent-from-zero-figures-v2/11-database-overview.png)

这些对象分别承担不同职责：

- **User** 保存真实用户的身份，应用、角色和登录会话决定访问范围；
- **Agent** 保存角色设定和长期配置，是 Conversation、Memory 和 Care 的归属范围；
- **Conversation / Message** 保存一段对话的状态和逐条消息，支持历史查询、摘要和并发控制；
- **Memory** 保存跨 Conversation 使用的信息，保留来源和纠正关系；
- **Skill** 保存能力定义、启用范围、跨轮任务、执行结果和授权记录。

图中的分层表达业务职责，不代表接口调用顺序。一个接口可以同时读取和更新多张表，例如发送消息时会用到登录会话、Conversation、Message、Memory 和 Skill 状态。

### 8.2 数据库清单：系统一共保存什么

案例的 `apps/api/src/db/schema.ts` 定义了 30 张表，按五类业务对象组织：身份与权限、Agent 工作区、订阅权益、Skill 配置、Skill 运行与受控执行。

#### 8.2.1 身份与权限

身份与权限表回答四个问题：用户是谁、从哪个应用进入、拥有哪些角色、当前会话是否有效。

| 表 | 保存内容 | 设计作用 |
| --- | --- | --- |
| `users` | 用户身份、状态、昵称和头像 | 身份主表 |
| `user_emails` | 用户邮箱、标准化邮箱、验证状态 | 一个用户可以管理邮箱身份 |
| `password_credentials` | 密码哈希、算法、失败次数和锁定时间 | 把密码凭证与用户身份分开 |
| `applications` | Web、Admin 等应用 | 区分访问入口 |
| `application_auth_methods` | 某个应用开放哪些登录方式 | 登录方式可配置 |
| `roles` | 应用内角色 | 定义权限角色 |
| `user_role_bindings` | 用户与角色的绑定关系 | 支持同一用户进入不同应用 |
| `auth_sessions` | 登录会话、应用、过期和撤销状态 | 控制当前登录是否仍然有效 |
| `refresh_tokens` | 刷新凭证标识的哈希、轮换关系和使用状态 | 支持刷新、撤销和重放检测 |
| `auth_login_attempts` | 登录失败次数和重置时间 | 限制连续失败尝试 |
| `default_avatar_versions` | 头像对象的名称、类型、大小和存储键 | 保存头像元数据，文件本身独立存储 |

#### 8.2.2 Agent 工作区

Agent 工作区表把用户、Agent、Conversation、Message 和长期状态串成一条产品主链。

| 表 | 保存内容 | 设计作用 |
| --- | --- | --- |
| `user_agent_companions` | 用户拥有的 Agent、角色设定和记忆开关 | Agent 的长期配置 |
| `agent_conversations` | 对话标题、摘要、消息数量和当前回复租约 | Conversation 的索引和并发状态 |
| `agent_conversation_messages` | 用户消息、Agent 回复、状态和客户端消息 ID | 对话历史事实 |
| `agent_message_feedbacks` | 用户对 Agent 回复的评价、原因和备注 | 反馈闭环 |
| `agent_memories` | 长期记忆、重要程度、来源和纠正关系 | 跨 Conversation 保留用户事实 |
| `agent_care_plans` | 主动关怀开关、频率、场景和语气 | 关怀配置 |
| `agent_care_events` | 已生成的关怀、所属消息和已读状态 | 关怀事件记录 |

#### 8.2.3 订阅与权益

订阅表保存可复用的权益模板和用户绑定关系，为后续能力限制提供统一数据基础。

| 表 | 保存内容 | 设计作用 |
| --- | --- | --- |
| `subscription_plans` | 套餐名称、价格、周期和能力限制 | 可复用的权益模板 |
| `user_subscription_bindings` | 用户当前和历史绑定的套餐 | 判断用户拥有的权益 |

订阅表已经为权益判断准备好数据模型，当前尚未开放独立的订阅管理接口。

#### 8.2.4 Skill 配置

Skill 配置表描述能力本身、版本和启用范围，回答“有什么能力、哪个版本可用、在哪些范围启用”。

| 表 | 保存内容 | 设计作用 |
| --- | --- | --- |
| `skill_definitions` | Skill 名称、类型、所有者和发布状态 | Skill 的目录定义 |
| `skill_versions` | Skill 版本、清单和发布信息 | 固定执行版本 |
| `skill_bindings` | Skill 在系统、用户、Agent 或 Conversation 范围是否启用 | 作用域开关和优先级 |

当前公开接口没有单独修改 Binding 的页面动作，Binding 主要由运行时作为内部控制数据读取；权限 Grant 则通过 Skill 权限接口单独管理。

#### 8.2.5 Skill 运行与受控执行

Skill 运行表记录任务状态、执行结果和授权审计，回答“这次能力如何运行、是否被允许、最后发生了什么”。

| 表 | 保存内容 | 设计作用 |
| --- | --- | --- |
| `skill_sessions` | Workflow 当前步骤、状态和跨轮数据 | 保存一个多轮任务 |
| `skill_runs` | Skill 的触发方式、选择原因、状态与时间记录 | 解释一次 Skill 为什么被选中以及结果如何 |
| `skill_artifacts` | Workflow 产生的计划等结构化产物 | 保存可以回看的业务结果 |
| `skill_permission_grants` | 用户或 Agent 对某项能力的授权 | 控制受保护能力 |
| `skill_tool_executions` | Tool 输入指纹、幂等键、状态和输出 | 防止重试重复执行 |
| `skill_audit_events` | 权限允许、拒绝或执行失败的记录 | 支持审计和问题回放 |
| `skill_background_jobs` | 后台任务的计划时间、租约、重试次数和状态 | 为后台能力保留可靠执行记录 |

### 8.3 数据表之间的关系

下面分别展开身份、Agent 工作区、订阅和 Skill 的主要关系。箭头表示业务上的归属或关联，不等同于数据库中声明的外键；具体删除行为由 Schema 中的约束决定。

#### 8.3.1 身份与权限关系

身份关系的核心是：一个用户可以通过不同应用进入系统，并在每个应用中拥有独立角色和会话。

![身份与权限关系](./agent-from-zero-figures-v2/12-database-identity.png)

这里的关键判断是：用户身份、应用身份、角色和登录会话不是同一个概念。拆开以后，Web 和 Admin 可以共享用户，又可以拥有不同的登录方式、角色和会话。

#### 8.3.2 Agent 与对话关系

Agent 关系的核心是：Conversation 保存对话过程，Memory 保存跨对话信息，Care Event 保存主动关怀的产品状态。

![Agent 与对话、记忆、关怀的关系](./agent-from-zero-figures-v2/13-database-agent.png)

这条关系解释了两个容易混淆的设计：长期记忆属于 Agent，可以跨 Conversation 使用；主动关怀既是一条普通 Agent 消息，又需要独立的 Event 记录生成和已读状态。

#### 8.3.3 订阅关系

订阅关系把可复用的套餐模板与用户当前或历史绑定分开。

![订阅与权益关系](./agent-from-zero-figures-v2/14-database-subscription.png)

套餐模板可以被多个用户绑定；用户绑定保留来源、过期时间和撤销状态，因此当前权益和历史记录可以同时保存。

#### 8.3.4 Skill 关系

Skill 关系把能力定义、运行状态、业务产物、权限和审计拆成不同职责的记录。

![Skill 配置、任务状态与执行记录的关系](./agent-from-zero-figures-v2/15-database-skill.png)

Skill 的表不是重复保存同一件事，而是在回答不同问题：它是什么、是否启用、当前任务进行到哪一步、这一轮为什么执行、是否获得授权、最终发生了什么。

#### 8.3.5 删除和保留策略

删除策略服务于数据生命周期，来源关系服务于历史可追溯。

- 删除用户时，属于用户的 Agent、对话、消息、反馈和权限记录随用户清理；
- 删除 Conversation 时，消息和相关对话事件一起清理；
- 删除来源消息时，长期记忆保留，但来源消息关联变为空，避免历史记忆因为对话删除而消失；
- 删除 Care Plan 时，已经生成的 Care Event 仍然可以保留；
- 订阅套餐被用户使用后不能随意删除，否则会破坏历史权益关系；
- Workflow Session 完成或取消后，Run 和 Artifact 仍然用于查看任务过程和结果；物理删除 Session 时，Run 的会话关联置空，Artifact 随对应 Run 保留，删除 Run 才会级联删除 Artifact。

### 8.4 接口清单：页面可以做什么

当前案例注册了 44 个方法与路径组合，按公共访问、身份认证与管理、Chat 工作区、主动关怀、Skill 管理五组组织。同一路径的不同 HTTP 方法分别计数。

#### 8.4.1 公共和示例接口

公共接口用于健康检查、协议测试和示例数据访问，不依赖登录会话。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/health` | 检查 API 和数据库是否可用 |
| `POST` | `/rpc/system/ping` | 测试请求和统一响应格式 |
| `GET` | `/rpc/catalog/list` | 示例目录数据 |
| `GET` | `/rpc/order/detail` | 示例订单数据 |

#### 8.4.2 认证、用户和 Admin 接口

认证与管理接口负责建立访问上下文，并对用户资料、头像和角色执行管理操作。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `/auth/web/password/login` | Web 密码登录，写入 HttpOnly Cookie |
| `POST` | `/auth/web/token/refresh` | Web 刷新登录态并轮换 Cookie |
| `POST` | `/auth/web/logout` | Web 注销并清理 Cookie |
| `POST` | `/auth/admin/password/login` | Admin 密码登录，返回 Bearer Token |
| `POST` | `/auth/admin/token/refresh` | Admin 刷新 Token |
| `POST` | `/auth/admin/logout` | Admin 注销 |
| `GET` | `/rpc/user/profile` | 获取当前用户资料 |
| `POST` | `/rpc/user/profile/default-avatar/upload` | Admin 上传默认头像 |
| `GET` | `/rpc/user/profile/avatar` | 读取头像对象 |
| `GET` | `/rpc/role/list` | 查看角色列表 |
| `POST` | `/rpc/role/create` | 创建角色 |
| `POST` | `/rpc/role/disable/:roleId` | 禁用角色 |
| `POST` | `/rpc/role/delete/:roleId` | 逻辑删除角色 |

#### 8.4.3 Chat Workspace 与对话接口

Chat 接口分成工作区查询、资源管理和流式运行三类，分别处理状态读取、历史操作和一轮回复。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/rpc/chat/workspace` | 获取当前 Agent 和记忆开关 |
| `PATCH` | `/rpc/chat/preferences` | 修改记忆开关 |
| `GET` | `/rpc/chat/conversations` | 查询和分页读取对话列表 |
| `POST` | `/rpc/chat/conversations` | 创建对话 |
| `GET` | `/rpc/chat/conversations/:id` | 读取对话和消息历史 |
| `PATCH` | `/rpc/chat/conversations/:id` | 修改对话标题 |
| `DELETE` | `/rpc/chat/conversations/:id` | 删除对话 |
| `POST` | `/rpc/chat` | 发送消息并流式获取回复 |
| `POST` | `/rpc/chat/model-test` | 测试自定义模型连接 |
| `GET` | `/rpc/chat/memories` | 分页读取长期记忆 |
| `PATCH` | `/rpc/chat/memories/:id` | 修改一条长期记忆 |
| `DELETE` | `/rpc/chat/memories/:id` | 删除一条长期记忆 |
| `DELETE` | `/rpc/chat/memories` | 清除当前 Agent 的长期记忆 |
| `POST` | `/rpc/chat/inbox/:agentId/messages/:messageId/feedback` | 提交回复评价 |
| `DELETE` | `/rpc/chat/inbox/:agentId/messages/:messageId/feedback` | 撤销回复评价 |

#### 8.4.4 主动关怀接口

主动关怀接口把计划配置、事件查询和消息生成拆成三个清晰动作。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/rpc/agent/my/:agentId/care-plan` | 读取关怀计划 |
| `PATCH` | `/rpc/agent/my/:agentId/care-plan` | 保存关怀计划 |
| `GET` | `/rpc/agent/my/:agentId/care-events` | 读取已生成的关怀 |
| `POST` | `/rpc/agent/my/:agentId/care-events/generate` | 手动生成一条关怀 |

#### 8.4.5 Skill 管理和运行接口

Skill 接口用于查询能力目录、修改授权、查看或取消 Workflow，以及查询后台任务。Skill 的选择和执行发生在 Chat Turn 内，当前没有独立的 Skill 执行接口；后台任务的创建和取消入口尚未开放。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/rpc/skills/catalog` | 查看可用 Skill |
| `GET` | `/rpc/skills/permissions` | 查看当前授权 |
| `PATCH` | `/rpc/skills/permissions` | 开启或撤销 Skill 权限 |
| `GET` | `/rpc/skills/sessions` | 查看 Workflow Session 和 Skill Run |
| `POST` | `/rpc/skills/sessions/:sessionId/cancel` | 取消进行中的 Workflow |
| `GET` | `/rpc/skills/background-jobs` | 查看后台任务，当前未启用时返回空列表 |
| `POST` | `/rpc/skills/background-jobs` | 创建后台任务，当前入口暂不开放 |
| `POST` | `/rpc/skills/background-jobs/:jobId/cancel` | 取消后台任务，当前入口暂不开放 |

### 8.5 接口关系图谱：请求如何穿过系统

受保护接口先校验登录会话与应用角色，涉及具体用户资源时再检查所有权，然后进入 Chat、Care 或 Skill 的业务处理。健康检查和示例接口可以直接访问。

![接口入口、访问校验与业务分组](./agent-from-zero-figures-v2/16-interface-overview.png)

这张图表达的是接口分组关系：认证接口建立访问上下文，资源接口处理页面操作，流式 Chat 和关怀生成则是带业务副作用的运行接口。

#### 8.5.1 Skill 接口之间的关系

Skill 页面通过目录接口展示能力，通过权限接口管理授权，通过 Session 接口查看任务和运行记录。聊天请求根据当前配置选择 Skill，再按类型执行；这些查询接口之间没有强制的调用顺序。

![Skill 管理接口与聊天运行时的关系](./agent-from-zero-figures-v2/17-skill-flow.png)

目录解决“有什么能力”，权限解决“能不能使用受保护能力”，Session 解决“多轮任务进行到哪里”，Run 和 Audit 解决“这次为什么这样执行”。`GET /sessions` 只查询状态，Workflow 的推进由后续聊天消息触发；取消任务才通过独立的取消接口完成。

### 8.6 接口契约和错误行为

接口通过统一响应格式、资源所有权、游标分页和明确错误码，把内部复杂度压缩在服务端。

普通 JSON 接口应使用统一信封，请求校验失败也应经过同一错误适配层：

```text
成功：{ ok: true, data, meta }
失败：{ ok: false, error, meta }
```

其中 `meta` 提供请求标识和时间，方便前端展示错误和线上排查。流式 Chat 使用独立协议，同时发送增量文本和过程事件。

| 场景 | 接口行为 | 为什么这样处理 |
| --- | --- | --- |
| 请求参数不符合契约 | `400` | 明确字段错误，避免让客户端解析框架内部异常 |
| 请求频率超限 | `429` | 返回可识别的重试信息，避免无上限重试 |
| 未登录或 Token 失效 | `401` | 客户端可以刷新登录态或回到登录页 |
| 没有应用或角色权限 | `403` | 身份有效，但不能执行当前动作 |
| 资源不存在或不属于当前用户 | `404` | 不向调用方暴露其他用户的资源 |
| 对话正在被另一轮占用 | `409` | 明确告诉客户端稍后重试 |
| 同一消息重复提交 | 复用已保存结果 | 避免网络重试产生重复消息 |
| 模型暂时失败 | `502` 或 `504` | 区分上游错误和连接超时 |
| 后台任务入口未启用 | `501` | 明确表示能力尚未开放 |

流式响应开始后，服务端通常不能再改写 HTTP 状态码；中途失败需要通过流协议发送可识别的错误或中断事件，并保存相应消息状态。

接口不会要求页面自己拼接多张表的数据。页面只提交业务动作，服务端负责所有权校验、状态转换、关联查询、幂等和错误映射。

### 8.7 设计取舍

这些拆分分别服务于独立的生命周期、并发控制和执行回放，也带来关联查询和状态维护的成本。

| 设计问题 | 当前选择 | 得到的收益 | 付出的代价 |
| --- | --- | --- | --- |
| 少量大表，还是按对象拆表 | 按身份、Agent、Conversation、Skill 生命周期拆分 | 每类变化集中，关系更容易理解 | 关联查询更多 |
| 只保存最终结果，还是保留过程 | 保存 Session、Run、Artifact、Permission 和 Audit | 能解释选择、拒绝和失败 | 持久化数据更多 |
| 只保证写入成功，还是支持重试 | 租约、唯一索引、幂等键和 revision | 能处理并发、断线和重复请求 | 需要处理冲突和过期 |
| 所有客户端共用一种登录方式，还是分别适配 | Web Cookie、Admin Bearer | 更符合不同客户端的安全模型 | 认证入口存在一定重复 |
| 所有动作都走一个接口，还是按业务动作拆分 | 查询、修改、执行、取消分别建接口 | 调用方更容易理解，权限更清晰 | 接口数量更多 |
| 回复完成后同步做所有事情，还是异步处理记忆 | 先提交回复，再处理记忆 | 不让后台处理阻塞用户回复 | 结果有延迟，失败需要补偿 |

### 8.8 请求与状态如何协作

父亲的一次操作可能同时改变多类状态，接口负责把这些变化组织成完整的业务动作：

| 操作 | 接口与数据如何配合 |
| --- | --- |
| 网络重试同一条消息 | 根据客户端消息 ID 识别重复请求，已有完整回复时复用结果；Tool 再用独立幂等键防止重复执行 |
| 同一 Conversation 同时收到两条消息 | 通过数据库中的 Turn 租约争取写入权，未获得租约的请求返回冲突 |
| 下一轮继续攒钱计划 | 从 Workflow Session 恢复当前步骤，用 revision 防止覆盖并发更新，用 Run 记录本轮选择与执行结果 |
| 周野主动发来关怀 | Message 保存聊天中展示的文字，Care Event 关联这条消息，另外保存触发场景和已读状态 |

## RoadMap

后续演进分为五个阶段：先建立评测和观测基线，再完善可靠执行与管理运维，随后扩展知识、多模态和协作能力。阶段顺序体现依赖关系，不预设日历排期；每次扩展都需要用评测结果衡量正确率、耗时和成本的变化。

### 阶段一：建立评测与观测基线

这一阶段要能回答“一轮请求发生了什么”和“改动是否带来收益”，为后续演进提供可比较的依据。

- **评测体系**：建立评测集和回归流程，覆盖回复质量、安全边界、记忆与 Skill 选择；将回归结果作为后续灰度发布的依据。
- **请求追踪与性能度量**：接入 Agent Turn Trace，记录首 Token 延迟、模型耗时、Token 用量、错误率，以及策略图各节点的 p50/p95 耗时；关联安全降级、流式中断和模型失败。
- **能力效果度量**：统计记忆命中率、候选通过率、Workflow 完成率、Tool 拒绝率，以及 Skill 选择命中率与误报率；Background 接入后补充任务重试率。

### 阶段二：完善可靠执行与后台任务

在基线可观测之后，让前台请求和后台任务都具备明确的执行权、完成边界与恢复路径。

- **可靠性补偿**：评估 Conversation 租约心跳续租；完善持久化记忆任务的调度、重试与对账，以及消息落库失败的补偿与对账。
- **Background Skill 调度接入**：基于已设计的 Job 表、租约、退避重试和执行器，接通调度入口，以目标复盘提醒验证任务从创建、执行到恢复的完整生命周期。
- **Tool 数据权限**：细化工具可访问的数据范围，让执行、重试和结果复用遵守同一授权边界。

### 阶段三：补齐管理、运维与性能优化

这一阶段让系统能够被持续管理和排查，并依据前两个阶段的观测结果决定性能优化的优先级。

- **Admin 控制面**：管理 Skill Catalog、版本发布、停用与回滚；支持 Permission Grant 授予、撤销与审计查询，Skill Run、Tool Execution、Background Job 诊断，以及 Agent、Conversation 和记忆管理。
- **灰度与运行手册**：完善版本灰度和回滚流程；补齐本地启动、代码地图、数据库迁移、测试策略和线上排查 Runbook。
- **用户可理解的决策回放**：把执行记录整理成父亲也能看懂的“周野为什么这么答”，解释选择依据、授权结果与执行状态。
- **存储更靠近边缘**：评估 D1 读复制与头像 CDN 缓存策略，分别验证读取延迟、一致性和授权边界；写入仍由主区域处理。

### 阶段四：增强知识、记忆与多模态能力

在执行与运维基础稳定后，扩展 Agent 能使用的信息来源，同时保持来源可追溯、数据可隔离。

- **RAG 知识库检索**：打通文档导入、解析、分块与向量索引，支持关键词与语义混合检索、结果重排、上下文注入和来源引用；按用户 / Agent 隔离知识库，文档更新或删除时同步索引。长期记忆保存用户事实，RAG 提供外部知识依据；检索结果不足时明确说明。
- **语义级记忆去重**：识别换一种说法的同一事实，在合并和纠正时保留来源、时间与版本，并通过评测验证效果。
- **多模态输入**：扩展输入类型，为不同模态明确解析、权限和评测边界。

### 阶段五：扩展群聊、协作与能力生态

最后再从单 Agent 交互推进到多个参与者与第三方能力，控制协作带来的权限、成本和执行复杂度。

- **Agent 群聊**：引入 Group Coordinator 和角色分工，关联共享任务的 Skill Run；明确群聊 Scope 权限与私人记忆隔离，控制轮次、Token 预算和重复观点。
- **多 Agent 协作**：明确任务分工、状态交接与结果汇总方式，沿用前面阶段的追踪、预算和权限约束。
- **Skill Marketplace**：在第三方能力接入前建立签名、审核与沙箱机制，并纳入版本发布、停用和回滚流程。
