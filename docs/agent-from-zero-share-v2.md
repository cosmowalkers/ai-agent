# 前端如何从 0-1 实现对话型 Agent

这是一个关于“父亲和儿子周野”的家庭故事，也是一个 Agent 工程问题。

周野是一个 18 岁高中生。父亲关心他的学习和晚归，但父子之间并不总是顺畅：父亲有时是在关心，有时是在追问，有时只是想找个话题；周野也有自己的情绪、语气、边界和记忆。

晚上十一点多，父亲回到家，发现周野也刚好到家。

父亲问：“今天怎么回来这么晚？”

如果把这段关系交给一次简单的模型调用，模型可能能回答“抱歉，回来晚了”，却不一定知道什么时候应该解释、什么时候应该先接住关心、什么时候不应该继续追问。

这条消息会贯穿后面的每个章节：先确认是谁在说话，再理解上下文和关系，然后决定周野怎么回答，最后处理流式输出、质量检查和记忆。

本文以当前 `ai-agent` 项目为例，沿着一条消息的完整路径，介绍前端技术如何落到 Agent 的工程实现上。

> **导读**
> - **给谁看**：没接触过本项目的前端 / 全栈工程师，只需要会 TypeScript 和基本的 HTTP 知识。
> - **读完得到什么**：一条消息从页面到回复落库的完整运行链路，以及每一层为什么这样取舍。
> - **怎么读**：每章先看图再读文字。图里中文是职责描述，英文只保留两类：产品 / 技术专名（如 LangGraph、D1）和枚举值（一律“英文 → 中文”成对出现）。
- **相关文档**：部署与本地启动见 `docs/deployment-20261130.md`；Skill 系统细则见 `docs/skill-system.md`。本文件是当前唯一权威分享稿。

> **术语表（按首次出现顺序）**
> - **Chat Turn**：一轮请求的编排过程，从收到消息到回复落库。
> - **Provider Gateway**：模型接入适配层，负责供应商配置、出站校验和协议适配。
> - **Skill**：受控的能力扩展，当前接入 Prompt / Workflow / Tool 三类（Background 已设计未接入，见附录）。
> - **Workflow 会话**：Workflow 型 Skill 保存的跨轮状态（当前步骤、待回答问题等）。
> - **租约**：对“当前谁在回复”的登记权，保证同一会话单写者。
> - **revision**：记忆与 Workflow 会话的乐观锁版本号；用户操作会递增它，后台任务据此判断自己是否过期。
> - **幂等键**：为一次操作生成的标识；重试时先查键，避免重复副作用。

## 1. 分享目标

本文聚焦一个问题：

> 怎样把“接入大模型”推进到“实现一个有身份、有状态、有记忆、有策略的 Agent”？

一条消息的处理链可以先抽象成：

```text
页面输入
  → RPC 请求
  → Session 与资源归属校验
  → 上下文和记忆读取
  → 安全、意图、情绪和关系分析
  → 回复策略
  → Skill 选择和执行
  → 模型流式输出
  → 回复质量检查
  → 消息和记忆持久化
```

这条链路的完整时序版本见第 8 章的端到端时序图（图 10）。

Agent 的核心不在于调用一次模型，而在于把一次回复拆成一条可以约束、恢复、测试和展示的运行链路。模型负责理解和生成，系统负责身份、状态、边界、持久化和恢复。

## 2. Agent 的分层架构与技术取舍

### 2.1 总体架构

Agent 系统适合按“体验层、协议层、运行时、基础设施”分层。页面交互、Agent 编排、模型供应商和数据存储各自有清晰边界，后续替换某一层时不会牵动全部代码。

![Agent 分层架构](./agent-from-zero-figures-v2/01-architecture.png)

架构图里有几个容易混淆的关系：

- **Vercel AI SDK** 面向聊天交互和流式消息，不负责决定 Agent 的业务策略；
- **LangChain** 负责 Prompt、模型调用和结构化输出；
- **LangGraph** 负责把多个分析节点组织成有状态的图；
- **Chat Turn** 是业务编排入口，把认证、记忆、策略、Skill、模型和持久化串起来；
- **Zod Contracts** 横跨前端和后端，约束请求、响应、枚举和过程事件；
- **R2** 是对象存储，只放头像这类用户上传文件，不放业务数据。

### 2.2 技术栈与工具基础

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
| Cloudflare Pages         | Web 部署             | 托管静态资源并转发同源 `/rpc`                      |
| D1                       | 数据库                | 用户、Session、Conversation、消息、记忆和 Skill 状态 |
| R2                       | 对象存储               | 头像等用户上传文件                              |
| Drizzle ORM              | 数据访问               | 类型安全的查询和迁移边界                            |
| Tailwind CSS             | 样式基础               | 布局、间距、响应式和状态样式                          |
| Radix UI / `packages/ui` | 组件基础               | Radix 提供无头交互原语；packages/ui 自有 Button、Card、Input、Badge 等 |
| pnpm + Turborepo         | Monorepo           | 管理 Web、API、Contracts、UI 和共享配置           |
| TypeScript               | 全链路                | 共享数据结构和接口约束                             |

### 2.3 关键技术决策

当前项目的 Agent 运行时是一条“固定主链路 + 有状态分析图 + 受控能力扩展”的组合：Chat Turn 固定一轮请求的生命周期，LangGraph 把有依赖的分析节点组织成可恢复的状态图，Skill 为特定任务提供受控扩展。其中多轮任务（如长期目标规划）以 Workflow 型 Skill 的形式存在——它是 Agent 能力的一部分，而不是与 Agent 对立的另一种架构。

这种组合保留了代码流程的可测试性，也给多轮任务留下了足够的灵活度。

Workflow 与开放 Agent 都是业界推荐的成熟模式，只是适用场景不同：Workflow 由代码预定义路径，适合步骤明确、质量要求可控的任务；开放 Agent（如 ReAct 式工具探索循环）让模型自行决定下一步，适合路径无法预先枚举的开放问题。Anthropic 在 [《Building Effective Agents》](https://www.anthropic.com/research/building-effective-agents) 里的建议也是：先用能解决问题的最简单结构，只在真正需要灵活性的地方付出复杂度。本项目的单轮目标是一次受控回复，路径清晰（安全 → 理解 → 策略 → 生成 → 质检），因此主链路采用 Workflow 式编排；而路径确实无法预定义的部分（多轮任务、受控查询）以 Skill 层承接，保留模型与配置驱动的灵活度，并用清单、权限和记录约束。

| 方案                                      | 能解决什么问题                                   |
| --------------------------------------- | ----------------------------------------- |
| Vercel AI SDK UI Message Stream         | 回复文字和处理状态共用一次流；文本流、消息状态和取消行为统一，项目只扩展 `data-process` 过程事件 |
| LangChain + Zod Structured Output       | 模型输出进入业务代码前先按 Schema 校验，字段变化能尽早暴露，不再解析自由文本 |
| LangGraph `StateGraph`                  | 多个有依赖的分析阶段拥有显式的节点、状态、边界和 fallback，状态可以保存和恢复 |
| RPC API 封装                              | 页面调用业务动作而不是拼 URL；API 路径、域名、Cookie 和错误映射集中管理 |
| Monorepo + shared Zod Contracts         | 请求、响应和枚举来自同一份定义，前后端协议不漂移                |
| Cloudflare Pages + Workers              | 请求在离用户最近的边缘节点完成鉴权、编排和流式转发，Pages 托管 Web |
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
    "relationship_advice',// 关系建议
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

模型输出会先变成经过校验的对象，再进入业务逻辑，而不是让业务代码解析一段自由文本。

#### LangGraph：当 Agent 开始拥有状态

单次分类使用 LangChain 就足够。出现多个阶段、分支、循环或跨轮状态后，需要显式表示状态。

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

LangGraph 的价值不是把代码改写成节点列表，而是让状态、节点顺序、Session 恢复和失败处理都有明确位置。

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

#### RPC：Hono 的类型级远程调用

项目的 RPC 建立在 Hono 官方 RPC 机制上，思路一句话：**路由定义本身就是接口契约**。服务端照常组装路由，并把整棵路由树的类型导出为 `AppType`；页面侧把这个类型交给 Hono 的客户端工厂 `hc`，得到一个与路由树同形的代理对象——写 `apiClient.rpc.system.ping.$post(...)` 看起来像在调用本地方法，实际发出的是 `POST /rpc/system/ping`，请求体和响应的形状全部由 TypeScript 从路由定义推导：路径写错、参数写错，编译期就报错，不用等到运行时。也就是说，“客户端”不是手写的请求封装层，而是类型系统生成出来的。

```ts
// 服务端（apps/api/src/app.ts）：把业务路由组装成路由树并挂到根路径
app.route("/", routes);
// 导出路由树类型 AppType —— 页面侧类型推断的唯一真源
export type AppType = typeof routes;
```

```ts
// 页面侧客户端（历史 commit 70dc713）：把路由树类型交给 hc，生成与路由同形的代理客户端，全站复用
export const apiClient = hc<AppType>(getWebServerEnv().API_BASE_URL);

// 页面业务函数：调用形态是对象操作，实际发出的是 HTTP 请求
export async function postPing(payload = pingRequest): Promise<ApiResponse<PingResponse>> {
  return (await (
    // .rpc.system.ping.$post 对应 POST /rpc/system/ping 路由；
    // json 参数受路由 validator 约束，写错直接编译报错
    await apiClient.rpc.system.ping.$post({ json: payload })
  ).json()) as ApiResponse<PingResponse>; // 响应复用共享信封 ApiResponse
}
```

这样做让页面层拿到三个保证：

- URL 和请求方法不需要手写；
- 请求与响应类型和路由同一真源；
- 路由变更时页面侧立刻得到编译错误。
：它走 Vercel AI SDK 的 useChat 直连 /rpc/chat，因为消息流需要 SDK 管理状态和取消。

#### 边缘计算：计算、数据、文件都在边缘完成

边缘计算是把代码放到分布全球的边缘节点运行：请求由最近的节点接手、就地响应，不需要回源站一来一回。

选择 Cloudflare 边缘的关键，是把计算、数据、文件放在同一张内网上，但三者的“近”含义不同：

- **计算近**：Workers 跑在离用户最近的边缘节点，鉴权、编排、流式转发就地完成；
- **数据走内网**：D1 是 serverless SQLite，数据存放在主区域，Worker 经 Cloudflare 内网读写；本项目未开启读复制（开启后读可就近命中副本，写仍回主区域）；
- **文件（R2）**：对象存储，专存头像这类用户上传文件。R2 本身不做边缘复制，数据放在存储区域；边缘逻辑在投递路径上：Worker 经内网取对象并带长缓存头返回，热文件由离用户最近的 CDN 边缘直接服务，只有冷启动才回 R2 区域。
- **负载契合**：一轮 Agent 请求是短请求、无常驻连接池、流式转发、客户端断开即可取消上游调用——天然适合边缘函数。

因此当前项目是全边缘部署：一轮对话请求没有任何一步需要回传统源站，也不使用传统服务器。



边缘的约束同样明确：CPU、内存和单次请求执行时间受平台限制，没有常驻进程。所以长任务不塞进一次请求，而是用边缘上的任务表机制（Job、租约、重试）承接。选型参考如下：

| 场景特征                         | 更适合边缘计算                    | 更适合传统服务器                    |
| ---------------------------- | -------------------------- | --------------------------- |
| 请求处理时间                      | 秒级以内，如鉴权、编排、流式转发           | 分钟级长任务，如批量导出、视频处理           |
| 状态形态                        | 无状态或状态在数据库 / 对象存储          | 依赖常驻内存、连接池、本地磁盘             |
| 并发模型                        | 大量短请求，平台自动扩缩容              | 少量长连接，如 WebSocket 服务、定时扫描集群  |
| 延迟敏感点                      | 首字节延迟敏感，如对话流、页面 API        | 吞吐敏感，如大数据批处理                |
| 失败恢复                        | 请求级重试即可                    | 需要任务表、租约、退避重试等任务系统          |

当前项目的答案是“全边缘”：表中右列场景不迁回传统服务器，而是在边缘内用任务表、租约和重试消化（后台提醒、记忆抽取即如此）。

#### Monorepo、组件库和 Tailwind CSS：共享边界，不共享耦合

当前 Monorepo 中适合共享的内容很具体：

| 共享内容                   | 当前落点                                                  | 解决的问题                                   |
| ---------------------- | ----------------------------------------------------- | --------------------------------------- |
| 请求、响应和枚举               | `packages/contracts`                                  | Web 和 API 各写一份类型，最终语义漂移                 |
| 基础 UI                  | `packages/ui`                                         | Button、Card、Input、Label、Separator 等重复实现 |
| 样式合并                   | `tailwind-merge`                                      | 组件组合时出现 class 冲突                        |
| TypeScript / ESLint 配置 | `packages/typescript-config`、`packages/eslint-config` | 每个应用规则不一致                               |
| RPC 调用封装               | Web `src/http.ts`、`src/lib/api-url.ts`                | 页面不重复处理域名、路由、Cookie 和错误                 |

组件库选型是一组四件套：

- **Radix UI**：提供“无头”交互组件——弹窗、提示框等只带交互逻辑和无障碍行为，不带样式，长相完全由我们定；
- **class-variance-authority**：用声明方式管理组件变体——按钮的尺寸、配色组合预先定义成几个有名字的变体，页面不用手写 if/else 拼 class；
- **clsx + tailwind-merge**：负责类名拼接与冲突消解——多组 class 叠加时让“后写的覆盖先写的”，避免样式互相打架；
- **Tailwind CSS**：原子类样式基础，样式直接写在标签上。

packages/ui 把上面四件组合成 Button、Card、Input 等自有组件，业务状态仍留在业务模块。

 共享的两条边界：

- **共享契约**：Zod Schema 前后端共用，重点不是少写类型，而是把运行时输入也纳入同一份契约——服务端构造过程事件，页面按同一结构合并过程轨迹；
- **不共享耦合**：共享包不承载 Chat Turn、记忆准入、Skill 执行等业务流程，它们留在 API 或页面业务模块。



## 3. 认证与用户系统

用户打开页面时，系统需要回答三个问题：

1. 这是谁；
2. 这个用户能不能访问当前周野和 Conversation；
3. 这次请求是否还在有效 Session 内。

### 3.1 认证时序

![认证时序图](./agent-from-zero-figures-v2/02-auth-sequence.png)

这几个对象解决的是不同问题：

| 对象                     | 保存位置                                | 作用                        |
| ---------------------- | ----------------------------------- | ------------------------- |
| Session                | D1 `auth_sessions`                  | 保存用户、应用、过期时间和撤销状态         |
| Access Token           | HttpOnly Cookie；数据库不保存原文            | 短期访问凭证，API 每次请求验证         |
| Refresh Token          | HttpOnly Cookie；D1 保存 `jti` 哈希和轮换关系 | Access Token 过期后换取新 Token |
| Conversation Ownership | D1                                  | 确认用户是否拥有当前 Agent 和会话      |

为什么不只使用一个 Token？这是 OAuth 2.0 安全实践里的经典结论（见 [OAuth 2.0 Security Best Current Practice, RFC 9700](https://www.rfc-editor.org/rfc/rfc9700) 与 [Auth0 · Refresh Tokens](https://auth0.com/docs/secure/tokens/refresh-tokens)）：两种 Token 承担的是两种不同的风险预算。

- **Access Token 每次请求都要出示**，暴露面大，所以必须短命（当前 15 分钟）。JWT 是无状态签名凭证，签发后无法单独撤销，只能等它过期；生命周期越短，泄露后可被冒用的窗口就越小。
- **Refresh Token 只在刷新时出示一次**，暴露面小，所以可以长命（当前 30 天），但它必须可撤销、可轮换：服务端保存其 `jti` 哈希，一旦检测到重放就撤销整个 Session。
- 如果合并成一个长期 Token，就等于让“每次请求都出示的凭证”同时拥有“三十天有效且不可单独撤销”的属性：泄露后影响窗口长、撤销成本高，也无法在不打断用户的情况下轮换凭证。

> 🔒 **两个风险，两个笼子**：Access Token 被盗，可用窗口只有十几分钟；Refresh Token 被盗，重放检测会立刻撤销整个 Session 并要求重新登录。

登录态与刷新机制：

- **判断登录**：页面发起一次“当前用户”请求，成功则正常渲染，401 则跳登录页；Token 本身始终不暴露给页面代码；
- **请求凭证**：登录后的 Web 请求默认走 HttpOnly Cookie，页面读不到、也不需要读；
- **并发刷新合并**：收到 401 时用共享 Promise + Web Locks 把并发刷新合并成一次，刷新后只重试原请求一次；若不合并，两次刷新携带同一个 Refresh Token，后到的一次会被重放检测判为泄露信号，撤销整个 Session。

Refresh Token 不一定必须是 JWT，也可以是随机不透明字符串加数据库哈希。当前项目使用 JWT，是因为它可以携带 `sub`、`sid`、`app` 和 `jti`，服务端能先完成签名和 Claims 校验——签名回答“内容有没有被改过”，Claims 校验回答“内容里的声明现在是否还成立”（exp 未过期、app 匹配当前应用、sub 存在等），这两步都不需要查库；真正是否有效，仍然要查 Session 和 Token 状态。

### 3.2 JWT 生成规则

JWT 由 Header、Payload 和 Signature 组成。签名解决内容是否被改过，不代表这个 Token 仍然有效；过期、Session、角色和撤销状态仍需要服务端检查。

Access Token 使用独立的 `JWT_ACCESS_SECRET` 和 HS256 签名：

```ts
// 签名与验签使用 jose 库（SignJWT 签发、jwtVerify 校验），轻量且原生支持边缘运行时；
// 签发 Access Token：payload 里只放“这次访问是谁、属于哪个 Session、什么角色”
const accessToken = await new SignJWT({
  sid: session.sessionId,   // Session ID：撤销 Session 即让该 Token 失效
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

Access Token 没有单独生成 `jti`，因为当前项目把它作为短期请求凭证；撤销主要通过 `sid` 对应的 Session 完成。每次请求验证签名后，还会查询 `auth_sessions`，所以 Session 撤销会立即让 Access Token 失效。

Refresh Token 使用独立的 `JWT_REFRESH_SECRET`，并使用 `uuidv7()` 生成 `jti`：

```ts
const jti = uuidv7(); // 为每个 Refresh Token 生成全局唯一 ID（uuidv7 带时间序）
// 签发 Refresh Token：payload 里放 jti，服务端用它做轮换和重放检测
const refreshToken = await new SignJWT({
  sid: session.sessionId, // 关联的 Session
  app: session.app,       // 应用身份
  jti,                    // Token 自身 ID；数据库只存它的哈希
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

当前生产配置中，Access Token 有效期为 15 分钟，Refresh Token 有效期为 30 天。实际有效期由 Worker 环境变量控制。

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

![Refresh Token 轮换与重放检测](./agent-from-zero-figures-v2/03-refresh-rotation.png)

Refresh Token 的 `jti` 以哈希形式写入数据库，不保存原始 Token：

```ts
// 一次刷新的完整逻辑：先验凭证，再查库，最后轮换
async function refreshSession(refreshToken: string) {
  // 1. 验签名、过期、应用身份；不通过直接抛错
  const claims = await verifyRefreshToken(refreshToken);
  // 2. 用 jti 的哈希查库（数据库不存 Token 原文，只存哈希）
  const row = await findRefreshToken(hash(claims.jti));

  // 3. 记录不存在、已撤销或已被使用 → 视为重放 / 泄露：
  //    撤销整个 Session，让该 Session 下所有 Token 立即失效
  if (!row || row.revokedAtMs || row.usedAtMs) {
    await revokeSession(claims.sid);
    throw new Error("refresh token invalid");
  }

  // 4. 把旧 Token 标记为已使用（每个 Refresh Token 只用一次）
  await markRefreshTokenUsed(row.id);
  // 5. 签发新的 Access + Refresh Token 对
  const next = await issueTokenPair(row.session);
  // 6. 保存新 Token 的 jti 哈希，并记录它由哪个旧 Token 轮换而来（父子关系）
  await saveRefreshToken(hash(next.refreshJti), row.id);
  return next;
}
```

一次刷新包含：

1. 验证签名、Session、应用和过期时间；
2. 检查 Token 是否已经使用或撤销；
3. 将旧 Token 标记为已使用；
4. 生成新 Token 对；
5. 保存新旧 Token 的父子关系；
6. 检测到 replay 时撤销整个 Session。

数据库不保存 Access Token，也不保存 Refresh Token 原文，只保存 Refresh Token 的 `jti` 哈希。

刷新完成后，API 通过 `Set-Cookie` 把新的 Token 对写回浏览器；刷新失败时清理 Cookie 并返回未授权。正常客户端重试不会触发重放判定：刷新成功后只带新 Cookie 重试原请求一次；“旧 Token 被再次使用”在实践中几乎只出现在被盗或实现 bug 的场景。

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
    OR active_turn_started_at_ms < now - 180000     -- 或上一轮已超过 3 分钟，视为死锁释放
  );
-- 影响行数为 1 表示抢到租约；为 0 表示别人正在回复，本请求返回“这段对话正在回复”
```

只有一条请求能更新成功：成功者继续生成，失败者返回“这段对话正在回复”；租约超过 3 分钟自动视为过期，避免崩溃后永久锁死（当前无心跳续租，属已知取舍，超时时间可由环境变量调整）。

> 💡 **“要么全成功、要么全失败”的保证来自哪里：

> - **单条语句靠数据库**：租约获取只是一条带条件的 `UPDATE`，数据库保证它要么整体生效、要么整体不生效，两个并发请求不可能同时赢，天然互斥，项目无需再加事务；
> - **多条语句靠项目主动开事务**：一个动作要同时写多张表时（保存消息、保存记忆），项目把多条语句打包进一次 D1 批量事务（`batch`）：要么全部成功，要么全部不生效，不会出现“写了一半”的中间状态。

## 4. 模型接入与部署

周野的每一次分析和回复都依赖模型调用。父亲的消息如何安全地到达模型、再流式回来，是本章的工程问题。

模型服务被放在 Provider Gateway 后面。Gateway 不是另一个模型，而是负责供应商配置、请求安全、协议适配和流式边界的适配层。

如果在每个业务模块里直接调用 `fetch(modelUrl)`，模型地址、API Key、请求协议、超时和错误处理会散落在代码中。替换供应商时，记忆、策略和 Skill 都要跟着改。

当前配置分两类：

- 平台默认模型：API Worker 从 Worker Secret 和环境变量读取 API Key、Base URL、模型名；
- 用户自定义模型：API Key 只在当前浏览器保存，通过请求体传到 API Worker，由 Worker 转发到通过校验的模型地址，不写入 D1。

### 4.1 模型接入流程

![模型接入流程图](./agent-from-zero-figures-v2/04-model-flow.png)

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
// 意图分析的 Schema：与 2.3 节同一份定义，全文只保留这一处完整示例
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

这样做的好处是：模型输出进入业务代码前先经过 Schema；低置信度可以归一化为 `unclear`；新增字段会在类型和校验层暴露；Prompt、模型和业务逻辑可以分别测试。

### 4.3 模型参数

| 参数 | 选择原则 |
|---|---|
| `temperature` | 分类、情绪和关系分析使用低温度；最终回复根据角色表现调整 |
| `maxTokens` | 限制分析和回复长度，控制成本和异常输出 |
| `maxRetries` | 由业务层控制降级，不让 SDK 无限重试 |
| `reasoningEffort` | 仅在模型协议支持时透传 |
| `wireApi` | 在 Chat Completions 和 Responses 之间选择协议 |

### 4.4 接入模型的三道防线

模型接入的安全边界按“三道防线”组织，从内到外依次是密钥、出站地址和容量与失败处理：

- **第一道：密钥与配置。** API Key 只经过 Worker；平台密钥放 Worker Secret，不进 Git 和前端 Bundle；用户自定义密钥只随请求体转发，不写入数据库。
- **第二道：出站 URL 校验。** 用户自定义模型地址必须通过 HTTPS 和 Host Allowlist；拒绝 userinfo、query、fragment、未知端口和重定向，防止 Worker 被当成任意出网代理。
- **第三道：容量与失败兜底。** 限制请求体、单条消息、上游流和最终回复的大小；处理超时、客户端断开、空响应、上游错误和解析失败；结构化输出失败时回退到保守结果。

第二道防线里每条校验分别对应具体风险：

| 校验                             | 防止的问题               |
| ------------------------------ | ------------------- |
| 禁止 userinfo                    | 防止把用户名和密码藏在 URL 中   |
| 禁止 query / fragment            | 防止额外参数或敏感数据被带到模型地址  |
| 生产环境限制标准 HTTPS 端口              | 防止请求进入未审核的非标准服务     |
| Host Allowlist                 | 防止把 Worker 变成任意出网代理 |
| 拒绝 IP、localhost、local、internal | 防止请求访问本机或内网地址       |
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

长期记忆按 Agent 隔离，同一个用户的不同 Agent 不共享记忆。记忆设置页里“关闭”和“删除”是两件事：关闭表示不再读写长期记忆，但历史记忆保留、可以随时重新打开；删除则把对应记忆标记为删除，列表不再展示。

### 5.2 记忆读写总览

![记忆读写总览](./agent-from-zero-figures-v2/05-memory-sequence.png)

### 5.3 记忆准入筛选

![记忆准入筛选流程](./agent-from-zero-figures-v2/06-memory-admission.png)

“我最近有点累”通常属于临时状态；“以后不要连续追问我的加班安排”可能是稳定边界；“我的 API Key 是……”直接拒绝保存。

简化后的准入逻辑如下：

```ts
// 后台任务把一条候选事实写入长期记忆前的最后检查
async function commitCandidate(candidate, ticket) {
  // 关卡 1 来源校验：候选内容必须能回到父亲本轮原话，
  // 返回 null 表示对不上原话（模型推测），直接放弃
  const source = groundMemoryAssertion(
    ticket.userText,
    candidate.content,
  );
  if (!source) return;

  // 关卡 2 敏感信息检查：密钥、凭证、隐私内容一律不存
  if (isUnsafeMemoryText(source)) return;

  // 关卡 3 revision 校验：任务排队期间用户可能关闭 / 删除 / 修改过记忆，
  // revision 已变化说明这份候选基于过期前提，放弃写入
  if (ticket.revision !== await currentAgentRevision()) return;

  // 关卡 4 去重检查：规范化 Key 后若已有同一条有效记忆，不再重复插入
  if (await activeMemoryExists(normalizeMemoryKey(source))) return;

  // 全部通过：用一次事务（D1 batch）完成写入，不留半写状态
  await atomicCommit({
    source,
    candidate,
    revision: ticket.revision,
  });
}
```

写入冲突时会发生什么？分两种情况：

- **同一句话说了两次**：“我喜欢晚上跑步”出现两遍。写入前按规范化 Key 去重（关卡 3），第二遍发现已有同一条有效记忆，直接跳过，列表里不会出现两条一样的记忆。
- **纠正自己说过的话**：先说“我喜欢咖啡”，后说“我不喜欢咖啡”。这不是重复而是纠正：一次事务里同时停用旧记忆、写入新记忆，并在两条之间记录“新取代旧”的关系，页面永远只看到一条有效记忆。停用、插入、记关系三步在同一事务里完成（也就是 3.4 节讲的多语句事务），不会出现“新旧同时有效”的半写状态（另见 5.4 第三点）。

去重不做的事：语义级近似重复。例如“我喜欢晚上跑步”和“我每晚都去慢跑”是同一事实的两种说法，规范化 Key 并不相同，当前两条都会保留。这一层语义去重有意留给未来的评测体系（见附录）；现在只保证两件事——同一句话不记两条、纠正不会自相矛盾。

### 5.4 容易遗漏的点

**第一点：模型会把“可能是事实”当成事实。**  
记忆写入分成三层：候选判断（这句话值不值得记）、事实抽取（只从父亲本轮原话里提取）、准入审查（来源、敏感、去重、revision 四道关卡）。模型只在前两层提出候选；最终写不写，由代码在准入审查里逐关决定。

**第二点：后台任务可能晚于用户操作。**  
记忆抽取是回复完成后异步跑的后台任务，它排队时看到的只是“那一刻”的记忆状态。Agent 因此维护一个记忆版本号 revision：用户每次做改变记忆的操作（关闭记忆、删除一条、修改一条），它就加 1。后台任务写入时必须带上自己排队时看到的“预期 revision”：与当前值一致，说明这期间状态没变，允许写入；不一致，说明用户意图已经变了（比如刚关掉记忆、刚删掉这条），这次写入基于过期前提，直接放弃。若不带预期 revision，后台任务会把用户刚删掉的记忆写回去、或往刚关闭记忆的 Agent 里写——用户的显式操作会被异步任务悄悄作废。用“递增”而不是布尔值，是因为递增能区分每一次变更，避免两次变更恰好回到同一值被误判为没变，排查时也能看出任务属于哪一代状态。

**第三点：同一事实可能重复或被纠正。**  
数据库使用 `normalized_key` 做有效记忆唯一约束；“我喜欢咖啡”改成“我不喜欢咖啡”时，事务同时停用旧记忆、插入新记忆，并在两条之间记录“新取代旧”的取代关系，页面永远只看到一条有效记忆。记录取代关系是把“纠正”变成可追溯的历史：能回答“当前这条是取代了哪一条来的”，发现误判时可以沿链回滚；也能区分“被用户主动纠正”和“自然过期”两种失效原因；未来的评测体系还可以从这些纠正对里学习。

**第四点：记忆不能阻塞回复。**  
回复先持久化并结束流式输出，记忆抽取通过 `waitUntil` 后台执行。记忆服务失败不应该让父亲看不到已生成的回复。对应代价：waitUntil 超出边缘平台时限时，这次抽取会静默丢失（不阻塞回复）；用任务表补偿记忆抽取列为未来事项（见附录 RoadMap）。

## 6. 对话策略系统

对话策略决定周野如何接住父亲的话。其中语义判断交给模型：安全边界、意图、情绪和关系阶段由模型给出结论；而约束交给代码：路由分支、回复预算和阶段上限由代码决定。

这里先解释一个贯穿本章的词：**动作预算**。它指策略给一次回复设定的数量上限和动作清单——最多说几句、最多问几个问题、最多给几条建议、允许哪些动作（如先接住情绪）、禁止哪些动作（如说教）。模型在预算内组织语言，代码在预算外做确定性检查。

### 6.1 一次对话的策略流程

![对话策略流程图](./agent-from-zero-figures-v2/07-strategy-flow.png)

以开头那句话为例，各节点的实际结论是：

- 安全：普通家庭交流；
- 意图：关心近况、继续聊天；
- 情绪：关心，可能带询问；
- 关系：结合历史判断沟通距离；
- 路由：轻松陪伴或温和澄清；
- 策略：先回应关心，再解释原因，最多追问一个问题；
- 质量：检查句数、问题数、说教和内部标签。

可能的回复是：

> “今天临时多留了一会儿，回来晚了点。父亲怎么还没睡？”

### 6.2 各阶段的功能与枚举

每个阶段先说功能，再列当前实现的枚举值（英文 → 中文）。现场分享只需看演示用到的三组：安全、路由、质量；完整表供读者查阅。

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
| `neutral` / `happy` / `tired` / `lonely` / `sad` / `anxious` / `angry` / `jealous` / `embarrassed` / `affectionate` / `playful` / `confused` / `disappointed` / `stressed` / `hurt` | 主要情绪：平静 / 开心 / 疲惫 / 孤独 / 难过 / 焦虑 / 生气 / 嫉妒 / 尴尬 / 依恋 / 顽皮 / 困惑 / 失望 / 压力 / 受伤 |
| `positive` / `neutral` / `negative` / `mixed` | 正负倾向：正面 / 中性 / 负面 / 混合 |
| `low` / `medium` / `high` | 反应激烈程度：平静 / 中等 / 激动 |
| intensity（0–1 数值） | 情绪强度，越大越强烈 |
| `needsComfort` / `needsDeescalation` / `needsClarification` | 动作信号：需要安慰 / 需要降温 / 需要澄清 |
| `light` / `warm` / `soft` / `playful` / `calm` / `serious` / `reassuring` / `apologetic` | 回复语气：轻松 / 温暖 / 轻柔 / 俏皮 / 平静 / 严肃 / 安抚 / 致歉 |


**关系**：结合历史消息判断当前沟通距离，决定回复的亲疏分寸；代码会按历史量和风险信号设置上限。

| 枚举值 | 含义 |
|---|---|
| `new_connection` | 新连接 |
| `warming_up` | 升温中 |
| `comfortable_chat` | 稳定沟通 |
| `trusted_companion` | 信任陪伴 |
| `close_bond` | 亲密关系 |
| `repairing` | 修复期 |
| `boundary_sensitive` | 边界敏感 |
| `dependency_watch` | 依赖观察 |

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

**质量**：回复生成后的确定性检查，命中即要求重写或截断。

| 枚举值 | 含义 |
|---|---|
| `too_many_sentences` | 句子过多 |
| `too_many_questions` | 问题过多 |
| `too_many_suggestions` | 建议过多 |
| `internal_label_leak` | 内部标签泄露 |
| `breaks_immersion` | 打破角色沉浸 |
| `forbidden_lecture` | 说教 |
| `forbidden_over_explain` | 过度解释 |
| `forbidden_premature_advice` | 过早教唆建议 |
| `forbidden_diagnosis` | 诊断式断言 |
| `forbidden_pressure` | 施压 |
| `forbidden_real_world_promise` | 现实世界承诺 |

**过程事件**：页面过程轨迹的阶段与状态，用于展示“系统在想什么”。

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
             模型失败 → 回退“谨慎 + 软边界”

意图节点：
  模型给出 主要意图 / 用户需求 / 期望动作 / 关系信号
  代码处理：置信度 < 0.45 → 改为 unclear，要求先澄清（0.45 是经验阈值：
  判错代价是“多问一句澄清”，宁可偏严；各节点耗时指标见附录 RoadMap）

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
// 安全边界优先：只要边界动作不是“继续”，直接进入降温策略
if (safety.boundaryAction !== "continue") {
  return calmDeescalationPolicy();
}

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
| 模型把策略标签写进回复     | 回复 Prompt 明确禁止泄露；质量规则扫描内部标签                     |
| 关系阶段被一句话快速推进    | 代码根据历史数量和风险信号设置阶段上限                             |
| 过程事件重复或乱序       | 事件带 `turnId` 和 `sequence`，前端 trace reducer 幂等合并 |
| 模型分析失败导致整轮失败    | 每个节点提供保守 fallback，继续生成受限回复                      |
| 回复太长、连续追问或提前说教  | 生成后用句数、问题数、建议数和规则模式确定性检查                        |
| 质量命中后陷入重写循环     | 不回送模型无限重写：规则命中后一次确定性调整表达（截断、重组），延迟可控            |

## 7. Skill 系统

父亲想规划未来半年的攒钱目标。这不是一轮回复能完成的事——Skill 就是这类“多步任务”的受控入口。

Skill 是 Agent 的受控能力扩展层。当前接入三类：Prompt（改变本轮的回应方法）、Workflow（保存跨轮状态）、Tool（执行一次受控查询）。整个系统可以用三句话概括：选择要可解释，执行要过关卡，过程要记账。

![Skill 选择与执行流程](./agent-from-zero-figures-v2/08-skill-flow.png)

### 7.1 选择：可解释到分数

选择有两条路径：

- **显式命令**：消息以 `/skill ID`（或 `/ID`）开头，选择器从句首取 ID 直接命中，分数记 100；
- **规则评分**：语义模式每命中 +6 分，关键词每命中 +2 分（封顶 8，防堆词刷分），总分 ≥4 才进候选，按分数 → 清单优先级取第一。整个选择过程是确定性代码：语义模式是每个 Skill 清单里预登记的正则（如主动倾听登记了 /别急着给建议/ 一类模式），关键词是子串包含检查，不调用模型；+6、+2、封顶 8、阈值 4 与显式命令的 100 都是代码里的硬编码常量。

选择结果连同分数和 reason（如“命中 2 个语义模式和 1 个关键词”）一起保存，事后能回答“这轮为什么用了这个 Skill”。选择之后还有两道关：清单校验（ID、版本、类型、作用范围与注册表一致）和启用检查（Binding 开关）；被禁用就不执行，并给模型一条“如实说明”的内部指令。

### 7.2 三类 Skill：各自做什么、怎么跑

#### Prompt Skill：给本轮加一种“回应方法”

- **机制**：命中后把该 Skill 的回应方法写进本轮回复 Prompt；
- **例子**：主动倾听要求“先用一句话复述父亲的感受，再回应事情本身”，决策澄清要求“先确认目标，再给选项”；
- **边界**：不改变任何状态、不调用外部能力，影响范围就是这一次 Prompt。

#### Workflow Skill：把跨轮任务的状态存下来

父亲说“我想规划未来半年的攒钱目标”，这件事一轮做不完：

- **存什么**：当前走到第几步、已收集到什么（目标、周期、约束、成功标准）、正在等父亲回答的问题、revision 版本号、过期时间；
- **每轮怎么跑**：读状态 → 问本轮的问题 → 写回状态；
- **两个锁，各防一种事故**：
  - **防“两条消息互相覆盖”**（字段 revision）：会话状态带版本号。父亲的两条消息几乎同时到达、都要推进状态时，各自带着“自己读到的版本号”去写；数据库只接受版本号与当前一致的写——先到的成功并把版本号加 1，后到的发现版本号变了，拿到“状态已更新、请基于最新状态重试”的冲突提示，而不是把前一个的结果悄悄盖掉；
  - **防“同一个问题问两遍”**（字段 lastSourceMessageId）：会话记录“上一次处理的是父亲哪条消息”。网络重试把同一条消息再送一次时，系统认出它已处理过，直接复用上一轮的回复，父亲不会被追问第二遍；换新消息则正常推进。

#### Tool Skill：过三道关才碰数据

以记忆检索为例，时序见图 09。三道关按顺序是：

1. **启用与 Schema**：Binding 开关开启；输入先过 Zod Schema 校验，校验失败直接降级为“如实说明、不要编造”。
2. **幂等**：幂等键 = 用户 + Tool + 父亲消息 ID，数据库上有唯一索引。网络重试让同一条消息再次到达时：键已有 completed 记录就复用那次结果；还在 running 就回复“处理中”，handler 不会被调用第二次。
3. **权限**：权限网关查授权表里是否存在 active 的 memory:read 授权（授权带范围：整个用户或指定 Agent，也可带过期时间）；**无论允许还是拒绝，都写一条 Audit**。

三关全过，带超时的 handler 才真正查询记忆；输出同样过 Schema，然后以“内部指令”的形式交给模型组织回复。

![Tool 执行时序](./agent-from-zero-figures-v2/09-tool-sequence.png)

### 7.3 三本账：各回答一个问题

- **Skill Run** 回答“这轮为什么选了这个 Skill、结果如何”：

```text
# 示例行 1：规则评分命中并执行完成
skillId: long-term-goal-planning      # 选中了哪个 Skill
trigger: rule                         # 怎么选中的：规则评分（另一取值 explicit = 显式命令）
score: 14                             # 得分：语义模式 2 个 ×6 + 关键词 1 个 ×2
reason: 命中 2 个语义模式和 1 个关键词   # 人话版选择理由，事后回放用
status: completed                     # 本轮最终结果

# 示例行 2：选中了但没执行
skillId: memory-recall
status: skipped                       # 没有执行
reason: Binding 被禁用                 # 原因：用户没在 Skill 页开启这个 Skill
```

- **Tool Execution** 回答“具体执行了什么、多久、成功没有”：

```text
# 示例行 1：真实执行了一次
toolId: memory-recall                 # 执行了哪个 Tool
inputDigest: sha256:9f2c…             # 输入（检索问题）的指纹：留证但不存原文
status: completed                     # 执行成功
latencyMs: 87                         # 耗时 87 毫秒
outputJson: 3 条记忆                   # 输出摘要：命中 3 条记忆

# 示例行 2：网络重试到达，幂等键与行 1 相同
idempotencyKey: 用户:memory-recall:消息42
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

# 示例行 2：父亲在 Skill 页开启开关后的下一次请求
action: tool.execute
decision: allowed                     # 找到 active 授权，放行
grantId: grant-77                     # 命中哪条授权记录
```

三本账合起来就是回放能力：父亲抱怨“你怎么不记得我说的”，排查时看到 Run 里 memory-recall 被选中但 status=denied，Audit 里当时 memory:read 未授权，Execution 里没有这一轮的行——说明根本没走到查记忆那一步，而不是“查了没查到”。

### 7.4 要注意的点

- **选择误命中**：阈值只有 4 分，单个关键词命中（2 分）不足以选中，必须有语义模式或多个关键词支撑；且 reason 会存进 Run，误命中可以事后回放、调整模式。
- **启用和权限混为一谈**：Skill 开关（Binding）和权限授权（Grant）是 Skill 页上两层不同的开关。开关开了但权限没授 → Tool 仍被拒绝；权限授了但开关关了 → 根本不会执行。
- **把重试当新请求**：幂等键绑的是“父亲哪一条消息”，网络重试复用旧结果；父亲编辑后重发是新消息 ID，视为新请求正常执行。
- **Workflow 被两条消息同时推进**：revision 乐观锁让输的一方拿到冲突提示并重试，而不是静默覆盖赢家的状态。
- **Skill 失败后模型编造**：任何一关失败都会给模型返回“如实说明、不要编造”的内部指令，堵住模型自行用上下文补全事实的路。

## 8. 完整演示：从父亲发消息到周野回复

线上演示地址：<https://ai-agent-web-5o6.pages.dev>

现场演示四个点即可：

1. 发送消息，展示周野的流式回复；
2. 打开过程轨迹，展示安全、意图、情绪、关系、策略和质量阶段；
3. 打开记忆设置，演示记忆开关、查看和删除；
4. 进入 Skill 页面，演示 Skill 开关与记忆检索权限的授予 / 拒绝，并顺着三本账看记录。

演示场景：

```text
晚上十一点多，父亲回到家，发现周野也刚好到家。
父亲：今天怎么回来这么晚？
```

| 演示动作 | 对应章节 | 对应图 |
|---|---|---|
| 发消息、看流式回复 | 3、4 | 图 02、图 04 |
| 打开过程轨迹 | 6 | 图 07 |
| 记忆设置开关、查看、删除 | 5 | 图 05、图 06 |
| Skill 开关、权限授予与拒绝 | 7 | 图 08、图 09 |

![端到端时序图](./agent-from-zero-figures-v2/10-end-to-end.png)

## 附录：RoadMap

以下事项不分阶段，按“先可靠、再可观测、后扩展”的顺序推进，每条都可独立交付。

- **Background Skill 调度接入**：Job 表、租约、退避重试与目标复盘提醒示例均已设计（background-executor / background-registry），调度入口尚未开放；
- **可靠性补偿**：Conversation 租约心跳续租评估；记忆抽取从 waitUntil 迁移到任务表补偿；消息落库失败的补偿与对账；
- **可观测与度量**：Agent Turn Trace；首 Token 延迟、模型耗时、Token 用量、错误率与策略图各节点 p50/p95 耗时；安全降级、流式中断、模型失败；记忆命中率、候选通过率；Workflow 完成率；Tool 拒绝率、Background 重试率；Skill 选择命中率与误报率；
- **Admin 控制面**：Skill Catalog、版本发布、停用和回滚；Permission Grant、撤销和审计查询；Skill Run、Tool Execution、Background Job 诊断；Agent、Conversation 和记忆管理；
- **评测体系**：评测集、回归结果与灰度发布；语义级记忆去重（换一种说法的同一事实）；
- **接手指南与 Runbook**：本地启动、代码地图、migration、测试策略、线上排查手册；
- **Agent 群聊**：Group Coordinator；多 Agent 角色分工；共享 Skill Run；群聊 Scope 权限；私人记忆隔离；轮次、Token 预算和重复观点控制；
- **多 Agent 协作与 Skill Marketplace**：签名、审核和沙箱；
- **更深的能力**：Tool 更细粒度的数据权限；多模态输入；版本灰度与回滚；
- **用户可理解的决策回放**：把三本账变成父亲也能看懂的“周野为什么这么答”。
- **存储更靠近边缘**：评估开启 D1 读复制（读就近命中副本、写仍回主区域）与头像 CDN 的更细缓存策略。

## 拓展阅读一：数据库设计

项目使用 D1 保存业务数据，通过 Drizzle 访问。下面介绍对话与 Skill 相关表的作用和字段，认证相关表见第 3 章。

字段采用数据库中的下划线名称，接口使用驼峰名称，例如 `agent_id` 对应 `agentId`。`TEXT` 为字符串，`INTEGER` 为整数，布尔值以 0 / 1 保存，时间戳单位为毫秒；“可空”表示允许 NULL。

### 1. 用户 Agent 表：`user_agent_companions`

**作用**：保存用户拥有的 Agent，包括人设、关系、记忆设置和最近活跃信息。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `name` | TEXT | Agent 名称 |
| `handle` | TEXT | 当前用户范围内的 Agent 标识 |
| `headline` | TEXT | Agent 简介 |
| `last_active_at_ms` | INTEGER，可空 | 最近活跃时间 |
| `status` | TEXT | Agent 状态，默认 active（有效） |
| `relationship` | TEXT | 与用户的关系 |
| `topic` | TEXT | 交流主题 |
| `chemistry` | TEXT | 关系展示信息 |
| `chemistry_label` | TEXT | 关系展示标签 |
| `rhythm` | TEXT | 相处节奏描述 |
| `profile_note` | TEXT | 人设补充说明 |
| `default_prompt` | TEXT，可空 | 默认风格参考 |
| `guardrails_prompt` | TEXT，可空 | 自定义边界说明 |
| `image_key` | TEXT，可空 | 头像在对象存储中的标识 |
| `last_assistant_message` | TEXT，可空 | 最近一次 Agent 回复 |
| `memory_enabled` | INTEGER | 长期记忆总开关，0 为关闭、1 为开启 |
| `memory_revision` | INTEGER | 记忆版本号，用于校验后台写入是否过期 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 2. 会话表：`agent_conversations`

**作用**：保存一段对话的标题、摘要、消息数量和当前回复状态。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `agent_id` | TEXT | 所属 Agent ID |
| `title` | TEXT，可空 | 会话标题 |
| `summary` | TEXT，可空 | 此前对话摘要 |
| `message_count` | INTEGER | 已保存的消息数量 |
| `last_message_at_ms` | INTEGER，可空 | 最近消息时间 |
| `active_turn_id` | TEXT，可空 | 当前占用会话的执行轮次 ID |
| `active_turn_started_at_ms` | INTEGER，可空 | 当前执行轮次开始时间 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 3. 消息表：`agent_conversation_messages`

**作用**：保存父亲的输入、周野的回复及其最终状态。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `conversation_id` | TEXT | 所属 Conversation ID |
| `user_id` | TEXT | 所属用户 ID |
| `agent_id` | TEXT | 所属 Agent ID |
| `role` | TEXT | 消息角色：user（用户）或 assistant（Agent） |
| `content` | TEXT | 消息正文 |
| `status` | TEXT | 历史消息状态：completed（完成）或 failed（未完成、失败） |
| `client_message_id` | TEXT，可空 | 客户端消息标识，用于重试和前端同步 |
| `metadata_json` | TEXT，可空 | 分析、质量与后台记忆结果等 JSON 元数据 |
| `created_at_ms` | INTEGER | 创建时间 |

### 4. 长期记忆表：`agent_memories`

**作用**：保存用户与 Agent 之间的长期事实及其来源，可跨 Conversation 使用。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `agent_id` | TEXT | 所属 Agent ID |
| `type` | TEXT | 记忆类型 |
| `content` | TEXT | 记忆内容 |
| `normalized_key` | TEXT，可空 | 规范化内容，用于精确去重 |
| `correction_key` | TEXT，可空 | 同一可纠正事实的标识 |
| `correction_polarity` | INTEGER，可空 | 纠正事实的肯定或否定方向 |
| `importance` | INTEGER | 重要度，接口允许 1–5，默认 3 |
| `status` | TEXT | 有效状态：active（有效）或 disabled（停用） |
| `source_message_id` | TEXT，可空 | 来源消息 ID |
| `source_excerpt` | TEXT，可空 | 来源原话摘录快照 |
| `source_created_at_ms` | INTEGER，可空 | 来源消息的创建时间快照 |
| `supersedes_memory_id` | TEXT，可空 | 当前记忆取代的旧记忆 ID |
| `superseded_by_memory_id` | TEXT，可空 | 取代当前记忆的新记忆 ID |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 5. 消息反馈表：`agent_message_feedbacks`

**作用**：保存用户对具体回复的评价、原因与补充说明。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `agent_id` | TEXT | 所属 Agent ID |
| `conversation_id` | TEXT | 所属 Conversation ID |
| `message_id` | TEXT | 被评价的 Agent 消息 ID |
| `rating` | TEXT | 评价：positive（正向）或 negative（负向） |
| `reason` | TEXT，可空 | 结构化评价原因 |
| `note` | TEXT，可空 | 用户补充说明 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 6. 能力定义表：`skill_definitions`

**作用**：保存 Skill 的名称、类型、发布状态和当前版本。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `name` | TEXT | 能力名称 |
| `description` | TEXT | 用途说明 |
| `kind` | TEXT | 能力类型：prompt、workflow、tool 或 background |
| `owner` | TEXT | 定义归属：系统、用户或组织 |
| `status` | TEXT | 发布状态：草稿、已发布、已弃用或已停用 |
| `current_version` | TEXT | 当前发布版本号 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 7. 能力版本表：`skill_versions`

**作用**：保存某一版本的能力清单、摘要和实现入口。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `skill_id` | TEXT | Skill 定义 ID |
| `version` | TEXT | 版本号，与 Skill ID 共同标识一个版本 |
| `manifest_json` | TEXT | 该版本的能力清单，JSON 字符串 |
| `content_digest` | TEXT | 内容摘要，用于识别版本内容 |
| `runtime_entry` | TEXT | 实现入口标识；当前内置执行代码来自注册表 |
| `released_at_ms` | INTEGER | 发布时间 |

### 8. 范围配置表：`skill_bindings`

**作用**：保存 Skill 在系统、用户、Agent 或会话等范围内的启用状态与配置。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 版本选择，默认 latest-compatible（最新兼容版本） |
| `scope_type` | TEXT | 作用范围类型 |
| `scope_id` | TEXT，可空 | 作用范围的目标 ID |
| `enabled` | INTEGER | 是否启用：0 为关闭、1 为开启 |
| `priority_override` | INTEGER，可空 | 当前范围的优先级覆盖值 |
| `config_json` | TEXT，可空 | 当前范围的自定义配置，JSON 字符串 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 9. 多轮任务表：`skill_sessions`

**作用**：保存 Workflow 进度。当前实现绑定创建任务的 Conversation，支持在原对话中跨轮恢复。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 本次使用的 Skill 版本 |
| `conversation_id` | TEXT | 所属 Conversation ID |
| `chat_scope` | TEXT | 聊天场景，当前为 single_chat（单聊） |
| `binding_source` | TEXT | 配置来源，默认 system（系统） |
| `scope_type` | TEXT | 作用范围类型 |
| `scope_id` | TEXT，可空 | 作用范围的目标 ID |
| `status` | TEXT | 任务状态：进行中、等待回答、完成、取消、过期或失败 |
| `current_step` | TEXT | 当前任务步骤 |
| `state_json` | TEXT | 已收集的目标、周期、约束等信息，JSON 字符串 |
| `pending_question` | TEXT，可空 | 正在等待用户回答的问题 |
| `last_source_message_id` | TEXT，可空 | 最近一次处理的用户消息 ID |
| `last_system_instruction` | TEXT，可空 | 最近一次生成的任务指令，供同一消息重试复用 |
| `revision` | INTEGER | 任务状态版本号，用于并发更新校验 |
| `expires_at_ms` | INTEGER，可空 | 过期时间 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |
| `completed_at_ms` | INTEGER，可空 | 完成时间 |
| `cancelled_at_ms` | INTEGER，可空 | 取消时间 |

### 10. 运行记录表：`skill_runs`

**作用**：保存每轮选择了哪个 Skill、选择原因和执行结果。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 本次使用的 Skill 版本 |
| `skill_kind` | TEXT | 本次能力类型 |
| `session_id` | TEXT，可空 | 关联的 Workflow 会话 ID；单轮能力可以为空 |
| `user_id` | TEXT | 所属用户 ID |
| `conversation_id` | TEXT | 所属 Conversation ID |
| `trigger` | TEXT | 触发方式，例如显式命令、规则或继续任务 |
| `selection_reason` | TEXT | 选择该能力的原因 |
| `candidate_count` | INTEGER | 候选数量 |
| `selection_source` | TEXT | 选择来源 |
| `status` | TEXT | 本次运行状态 |
| `latency_ms` | INTEGER，可空 | 本次运行耗时；是否填写取决于执行器采集 |
| `token_usage` | INTEGER，可空 | Token 用量；是否填写取决于执行器采集 |
| `tool_call_count` | INTEGER | 工具调用次数，默认 0 |
| `error_code` | TEXT，可空 | 失败时的错误码 |
| `metadata_json` | TEXT，可空 | 扩展元数据，JSON 字符串 |
| `created_at_ms` | INTEGER | 创建时间 |
| `completed_at_ms` | INTEGER，可空 | 完成时间 |

### 11. 工具执行表：`skill_tool_executions`

**作用**：保存具体工具调用及结果，用于执行追踪、幂等和重试复用。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 本次使用的 Skill 版本 |
| `tool_id` | TEXT | 底层工具标识 |
| `user_id` | TEXT | 所属用户 ID |
| `agent_id` | TEXT | 所属 Agent ID |
| `conversation_id` | TEXT | 所属 Conversation ID |
| `source_message_id` | TEXT，可空 | 来源消息 ID |
| `idempotency_key` | TEXT | 幂等键，用于识别同一次调用 |
| `input_digest` | TEXT | 工具输入的指纹 |
| `output_json` | TEXT，可空 | 工具执行结果，JSON 字符串 |
| `status` | TEXT | 工具执行状态 |
| `error_code` | TEXT，可空 | 失败时的错误码 |
| `latency_ms` | INTEGER，可空 | 执行耗时，单位毫秒 |
| `created_at_ms` | INTEGER | 创建时间 |
| `completed_at_ms` | INTEGER，可空 | 完成时间 |

### 12. 权限授权表：`skill_permission_grants`

**作用**：保存用户向 Skill 授予的权限、作用范围与有效状态。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT，可空 | 所属用户 ID |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 本次使用的 Skill 版本 |
| `permission` | TEXT | 权限码，例如 memory:read（读取长期记忆） |
| `scope_type` | TEXT | 作用范围类型 |
| `scope_id` | TEXT，可空 | 作用范围的目标 ID |
| `granted_by_user_id` | TEXT，可空 | 授权者用户 ID |
| `status` | TEXT | 授权状态：active（有效）或 revoked（已撤销） |
| `granted_at_ms` | INTEGER，可空 | 授予时间 |
| `revoked_at_ms` | INTEGER，可空 | 撤销时间 |
| `expires_at_ms` | INTEGER，可空 | 过期时间 |
| `created_at_ms` | INTEGER | 创建时间 |
| `updated_at_ms` | INTEGER | 更新时间 |

### 13. 审计事件表：`skill_audit_events`

**作用**：保存授权变更和工具权限检查的操作与结果。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT，主键 | 主键，当前记录的唯一标识 |
| `user_id` | TEXT | 所属用户 ID |
| `skill_id` | TEXT | Skill 定义 ID |
| `skill_version` | TEXT | 本次使用的 Skill 版本 |
| `action` | TEXT | 发生的操作，例如授权或执行工具 |
| `decision` | TEXT | 检查或执行结果，例如允许、拒绝或成功 |
| `scope_type` | TEXT，可空 | 作用范围类型 |
| `scope_id` | TEXT，可空 | 作用范围的目标 ID |
| `target_id` | TEXT，可空 | 操作目标标识 |
| `metadata_json` | TEXT，可空 | 扩展元数据，JSON 字符串 |
| `created_at_ms` | INTEGER | 创建时间 |
## 拓展阅读二：接口设计

以下介绍前端使用的会话、聊天、记忆、反馈和 Skill 接口。路径为 API 路径，生产浏览器请求由同源 `/api` 代理转发。身份从登录 Cookie 取得，服务端校验资源归属。

### 一、通用出入参约定

- `Path` 表示路径参数，`Query` 表示查询参数，`Body` 表示 JSON 请求体；字段后的 `?` 表示可选。
- 普通成功响应为 `{ ok: true, data, meta: { requestId, timestamp } }`；下表“出参”指 `data`。
- 业务异常由统一错误处理器返回 `{ ok: false, error: { code, message, details? }, meta }`。
- 分页返回 `nextCursor: string | null`，为 `null` 表示没有下一页；会话、消息和记忆每页最多 40 条。

### 二、会话接口

| 方法与路径 | 作用 | 入参 | 出参 |
|---|---|---|---|
| `GET /rpc/chat/workspace` | 读取当前 Agent 与记忆偏好 | 无 | `{ agentId: string, memoryEnabled: boolean }` |
| `PATCH /rpc/chat/preferences` | 切换长期记忆总开关 | Body：`memoryEnabled: boolean` | `{ agentId, memoryEnabled }` |
| `GET /rpc/chat/conversations` | 查询、搜索会话 | Query：`q?: string`（最长 200 字符）、`cursor?: string` | `{ conversations: Conversation[], nextCursor }` |
| `POST /rpc/chat/conversations` | 创建新对话 | 无 | `Conversation`，HTTP 201 |
| `GET /rpc/chat/conversations/:id` | 读取历史并标记关怀事件已读 | Path：`id: string`；Query：`cursor?: string` | `{ conversation: Conversation, messages: Message[], nextCursor }` |
| `PATCH /rpc/chat/conversations/:id` | 修改会话标题 | Path：`id: string`；Body：`title: string`（1–120 字符） | 更新后的 `Conversation` |
| `DELETE /rpc/chat/conversations/:id` | 删除会话与消息，保留长期记忆 | Path：`id: string` | `{ deleted: true }` |

会话与消息对象：

| 对象 | 字段 | 含义 |
|---|---|---|
| `Conversation` | `id: string`、`agentId: string` | 会话与 Agent ID |
| 同上 | `title: string`、`relationship: string` | 标题与关系展示信息 |
| 同上 | `messageCount: number`、`updatedAtMs: number` | 消息数量与更新时间 |
| 同上 | `lastMessage: string \| null`、`hasUnreadCareEvent: boolean` | 最近消息与是否有未读关怀事件 |
| `Message` | `id: string`、`conversationId: string`、`agentId: string` | 数据库消息 ID 与归属 |
| 同上 | `role: "user" \| "assistant"`、`content: string` | 角色与正文 |
| 同上 | `clientMessageId: string \| null` | 客户端关联标识 |
| 同上 | `status: "completed" \| "failed"`、`createdAtMs: number` | 最终状态与创建时间 |
| 同上 | `feedback: Feedback \| null` | 当前评价，结构见反馈接口 |
| 同上 | `memoryWrite?: MemoryWrite \| null` | 后台记忆结果 |
| `MemoryWrite` | `status`、`writtenCount: number`、`summary: string`、`updatedAtMs: number` | 处理状态、新增数量、说明与更新时间；状态为 queued / rejected / skipped / written / failed（后台处理中 / 未通过 / 跳过 / 已写入 / 失败） |

### 三、聊天接口

**地址**：`POST /rpc/chat`。向指定会话发送消息，返回 UI Message Stream，包含回复文字和公开处理状态。

| 入参字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `conversationId` | string | 是 | 会话 ID，最长 160 字符 |
| `messages` | array | 是 | 1–20 条消息，服务端处理最后一条用户消息，从数据库读取历史 |
| `messages[].id` | string | 是 | 消息标识，最长 160 字符，用于重试与同步 |
| `messages[].role` | string | 是 | user / assistant（用户 / Agent），最后一条必须为用户消息 |
| `messages[].parts` | array | 是 | 最多 50 个内容块；文本使用 `{ type: "text", text: string }`，本轮文本最长 16000 字符 |
| `llmConfig` | object | 否 | 自定义模型配置，未提供时使用平台模型 |
| `llmConfig.baseURL`、`llmConfig.apiKey`、`llmConfig.model` | string | 提供配置时必填 | 模型地址、密钥和模型名，分别最长 300、400、120 字符 |
| `llmConfig.providerName` | string | 否 | 供应商名称，最长 80 字符 |
| `llmConfig.wireApi` | string | 否 | chat_completions / responses（两种上游协议） |
| `llmConfig.reasoningEffort` | string | 否 | none / minimal / low / medium / high / xhigh（无 / 极少 / 低 / 中 / 高 / 极高） |

流式出参是消息块序列，以下为前端解码后使用的主要字段：

| 消息块 | 出参字段 | 作用 |
|---|---|---|
| `start` | `messageId: string` | 当前 Agent 回复的标识 |
| `text-start`、`text-end` | `id: string` | 文本开始、结束 |
| `text-delta` | `id: string`、`delta: string` | 追加一段文字 |
| `data-process` | `data: ProcessEvent` | 公开处理阶段 |
| `finish` | `finishReason` | 流正常结束 |
| `error` | `errorText: string` | 流内处理失败 |

`ProcessEvent` 包含 `version: 1`、`turnId: string`、`sequence: number`、`stage`、`title: string`、`status`、`summary: string`；可选字段为 `assistantClientId`、`details`、`startedAtMs`、`completedAtMs`、`durationMs`。`details` 可包含公开结论、观察、计划、避免事项、置信程度、降级标记和字段列表；字段结构为 `{ key, label, value, displayValue?, description? }`，阶段与状态枚举见 6.2。

### 四、记忆接口

| 方法与路径 | 作用 | 入参 | 出参 |
|---|---|---|---|
| `GET /rpc/chat/memories` | 查询有效长期记忆 | Query：`cursor?: string` | `{ memories: Memory[], nextCursor }` |
| `PATCH /rpc/chat/memories/:id` | 修改一条记忆 | Path：`id: string`；Body：`type?: string`、`content?: string`、`importance?: number`、`status?: string`，至少一项 | `{ updated: true }` |
| `DELETE /rpc/chat/memories/:id` | 删除一条记忆 | Path：`id: string` | `{ deleted: true }` |
| `DELETE /rpc/chat/memories` | 清空当前 Agent 的记忆 | 无 | `{ deleted: true }` |

修改约束：`type` 为 1–80 字符，`content` 为 1–2000 字符，`importance` 为 1–5；`status` 允许 active / disabled（有效 / 停用）。`Memory` 包含长期记忆表的字段（转为驼峰名称），以及 `sourceMessage: { id, role, content, createdAtMs } | null`，用于展示仍存在的来源消息。

### 五、消息反馈接口

| 方法与路径 | 作用 | 入参 | 出参 |
|---|---|---|---|
| `POST /rpc/chat/inbox/:agentId/messages/:messageId/feedback` | 提交或更新评价 | Path：`agentId`、`messageId`；Body：`rating: string`、`reason?: string \| null`、`note?: string \| null` | `{ feedback: Feedback }` |
| `DELETE /rpc/chat/inbox/:agentId/messages/:messageId/feedback` | 撤销评价 | Path：`agentId`、`messageId` | `{ deleted: true }` |

`rating` 为 positive / negative（正向 / 负向）；`reason` 为共享枚举，包含 good_tone / helpful / warm / remembered_context（语气合适 / 有帮助 / 温暖 / 记住上下文）、bad_tone / too_long / too_cold / too_pushy / wrong_memory / unsafe / other（语气不合适 / 太长 / 太冷淡 / 催促过多 / 记错 / 不安全 / 其他）。`note` 最长 500 字符。`Feedback` 返回 `rating`、`reason`、`note`、`updatedAtMs`。

### 六、Skill 与权限接口

| 方法与路径 | 作用 | 入参 | 出参 |
|---|---|---|---|
| `GET /rpc/skills/catalog` | 获取内置能力目录 | 无 | `{ skills: Skill[] }` |
| `GET /rpc/skills/sessions` | 查询任务与运行记录 | Query：`activeOnly?: boolean`（以字符串传递，默认 true）、`conversationId?: string`、`limit?: number`（默认 20，最大 50） | `{ sessions: Session[], runs: Run[] }` |
| `POST /rpc/skills/sessions/:sessionId/cancel` | 取消活动任务 | Path：`sessionId: string` | `{ session: Session }` |
| `GET /rpc/skills/permissions` | 查询授权记录 | 无 | `{ grants: Grant[] }` |
| `PATCH /rpc/skills/permissions` | 授予或撤销权限 | Body：`skillId: string`、`permission: string`、`scopeType?: string`、`scopeId?: string`、`enabled: boolean` | `{ grant: Grant \| null }` |

权限入参：`scopeType` 默认为 user（用户），也可为 agent（指定 Agent），后者必须提供 Agent ID。`permission` 必须由该 Skill 声明，当前记忆检索使用 memory:read（读取长期记忆）；`enabled` 表示授予或撤销。Background 授权与调度暂未开放。

| 出参对象 | 字段与说明 |
|---|---|
| `Skill` | `id`、`version`、`name`、`description`、`kind`、`scopes`、`triggerExamples`、`enabled`、`available`、`permissionCodes`；分别表示能力标识、版本、名称、用途、类型、场景、示例、默认启用状态、可用标记和权限码 |
| `Session` | `id`、`conversationId`、`skillId`、`skillVersion`、`skillName`、`status`、`chatScope`、`scopeType`、`currentStep`、`pendingQuestion`、`revision`，以及 `createdAtMs`、`updatedAtMs`、`expiresAtMs`、`completedAtMs`、`cancelledAtMs`；内部状态 JSON 与指令不返回 |
| `Run` | `id`、`skillId`、`skillVersion`、`skillKind`、`status`、`trigger`、`selectionReason`、`sessionId`、`createdAtMs`、`completedAtMs`；记录本次能力选择及执行结果 |
| `Grant` | `id`、`skillId`、`skillVersion`、`permission`、`scopeType`、`scopeId`、`status`、`grantedAtMs`、`revokedAtMs`、`updatedAtMs`；表示授权范围与当前状态 |
