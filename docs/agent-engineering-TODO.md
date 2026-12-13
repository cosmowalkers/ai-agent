# Agent 工程修复 TODO

核对日期：2026-12-13。代码基线：`96ff8cf`，结合当前工作区的文章与配图进行核查。

本文记录业务实现与可靠工程方案之间的差距，不作为博客内容发布。本次仅修改文档和配图，没有修复业务代码，也未访问生产数据。P1 表示优先处理的安全或一致性问题；P2 表示随后补齐的恢复、契约与可观测性能力。

证据分为三类：**隔离复现**、**代码确认**、**待专项验证**。代码阅读发现的风险不等于已经证明可被外部利用。

## P1：安全与一致性

### AG-01：刷新令牌的消费权不能用毫秒时间戳判定

- [ ] 修复原子轮换的条件写入，确保失败请求没有后续写入副作用。

**证据：隔离复现。** [原子轮换](../apps/api/src/modules/auth/repository.ts)中的 `rotateRefreshTokenAtomically` 先条件更新 `used_at_ms`，再用相同时间戳判断是否允许插入新 Token 和更新替代关系。两个请求使用同一个毫秒值时，第二个请求虽然没有消费成功，后续语句仍可能通过判断。最后返回 `false` 不会回滚已经提交的批量事务。

在内存 SQLite 中按现有 SQL 顺序执行两次：首次前三条写入影响行数为 `[1, 1, 1]`；第二次为 `[0, 1, 1]`，旧 Token 出现两个子记录。该实验只验证 SQL 状态转换，不代表已完成线上并发利用验证。

**修复方向：** 用不可重复的轮换操作标识绑定消费权，并让新凭证、替代关系和 Session 更新全部依赖本次消费成功。不能把“SQL 没抛错”当作“业务条件成立”。

**验收：** 固定相同时间戳，并发提交同一刷新凭证；最多一次成功，失败者不得新增 Token、修改替代关系或延长 Session。任意一条写入失败时，整组状态保持一致。

### AG-02：统一刷新重放、并发竞争与响应丢失的处理策略

- [ ] 明确哪些情形撤销 Session，哪些情形返回冲突或受限重试。

**证据：代码确认。** [Web 刷新入口](../apps/api/src/modules/auth/web-token-refresh.ts)和 [Admin 刷新入口](../apps/api/src/modules/auth/admin-token-refresh.ts)在读取到已使用 Token 时撤销 Session；原子轮换返回失败后的处理分支需要与前者统一。前端锁只能降低正常客户端并发，不能代替服务端判定。

**修复方向：** 在 AG-01 后确定轮换操作的唯一身份和恢复策略，区分确认的旧凭证重放、并发请求和提交成功但响应丢失。不应因竞争失败继续修改会话，也不能默认所有刷新错误都是攻击。

**验收：** 覆盖已使用凭证重放、两个标签页同时刷新、轮换提交后连接断开、旧响应延迟到达、已撤销 Session；分别断言状态码、Cookie 和会话状态。

### AG-03：Tool 失败重试需要重新原子领取执行权

- [ ] 为已有失败记录增加带条件的状态转换与尝试标识。

**证据：代码确认，待并发回归。** [Tool 执行器](../apps/api/src/modules/skill/tool-executor.ts)只在不存在记录时通过唯一索引争取执行权；已有 `failed` 记录的重试没有先做 `failed → running` 的原子领取，多请求可能同时进入 handler。

**修复方向：** 每次重试用 CAS 领取新的 attempt，完成和失败写回时校验 attempt。存在外部副作用的工具同时使用下游幂等键，不能宣称本地唯一索引提供端到端 exactly-once。

**验收：** 同一失败记录并发重试时，单个 attempt 的 handler 只运行一次；不同输入不能复用同一幂等结果。当前记忆查询为只读工具，启用写工具前必须完成此项。

### AG-04：Tool 的遗留 running 记录需要恢复机制

- [ ] 增加执行租约、过期判定与人工或自动恢复规则。

**证据：代码确认。** [Tool 执行器](../apps/api/src/modules/skill/tool-executor.ts)发现已有 `running` 记录时直接返回处理中，执行记录缺少领取者与租约到期信息。Worker 崩溃可能留下无法自行恢复的记录。

**修复方向：** 记录 lease owner、过期时间和重试次数；接管后防止旧 attempt 回写。涉及外部操作时，先查询下游结果，再决定重试或补偿。

**验收：** 在 handler 执行期间终止实例，下一次请求能按策略恢复；旧实例迟到的完成结果不得覆盖新 attempt。

### AG-05：补齐自定义模型地址的出站安全边界

- [ ] 验证并实现适配当前平台的 SSRF 防护方案。

**证据：待专项验证。** [Provider Gateway](../apps/api/src/modules/agent/provider-gateway.ts)主要校验 URL 协议、格式、数字 IP 和部分域名后缀，未在应用层形成对解析后地址的完整策略。公开域名格式不能证明 DNS 目标始终公开；是否可利用还取决于平台网络限制，不能仅靠静态代码定论。

**修复方向：** 明确固定供应商与自定义供应商的不同策略；评估服务器控制的允许名单、受控出站代理或平台网络策略。覆盖私有、环回、链路本地和 IPv6 地址，防范 DNS 变化与重定向绕过。平台默认模型和测试替身使用独立配置，不由用户输入放宽权限。

**验收：** 对允许域名、私有地址解析、IPv6、元数据目标、DNS 重绑定、标准与非标准端口、重定向逐项验证；同时确认 API Key 不进入日志、错误正文和数据库。

### AG-06：输出安全检查与表达质量告警需要分层

- [ ] 制定流式输出风险策略与发送前校验边界。

**证据：代码确认，方案待落地。** [Chat Turn](../apps/api/src/modules/agent/chat-turn.ts)在文本已经流出后调用 `evaluateReplyQuality`，明确保留原始回复并记录提示；[质量规则](../apps/api/src/modules/agent/reply-quality.ts)本身不保证自动阻断或改写。此行为适合部分表达质量告警，不能承担完整的发送前隐私或敏感内容拦截。

**修复方向：** 区分告警、脱敏、拒绝与有界重写。按风险选择缓冲、分段检查或直接流出；高风险工具输出在发送前验证。已经流出的文本不能承诺可撤回。避免把所有风格告警升级成必须重写。

**验收：** 注入敏感信息、内部标签、越权工具结果和超长文本；断言敏感内容不会因“先流出后告警”泄露，同时普通风格提示不会导致无限重写或显著额外延迟。

### AG-07：后台记忆状态写入失败不能改变已完成回复的结果

- [ ] 将记忆状态记录与前台回复收尾的失败域分开。

**证据：代码确认，待故障注入。** [Chat Turn](../apps/api/src/modules/agent/chat-turn.ts)的 `persist` 在保存回复后仍 `await saveOutcome(queuedOutcome)`；该写入异常可传播到流收尾，使已持久化的回复表现为中断。短暂等待后台结果的逻辑也应纳入延迟预算。

**修复方向：** 明确回复提交的完成边界；后台状态写入失败进入独立日志、失败记录与补偿，不把已成功提交的回复反向标为生成失败。

**验收：** 故意让记忆状态保存失败或超时；回复仍正确完成，租约释放，后台失败可被追踪，且不会重复生成或写入消息。

### AG-12：明确安全分析不可用时的响应边界

- [ ] 区分未知风险与已判断的低风险，统一分类失败和预算耗尽后的处理契约。

**证据：代码确认，待故障注入。** [安全分析](../apps/api/src/modules/agent/conversation-safety.ts)在重试失败后回退到 `caution + soft_boundary`；[Chat Turn](../apps/api/src/modules/agent/chat-turn.ts)的分析预算耗尽分支采用同样结果。当前 `boundaryActive` 会跳过 Skill，但后续仍可能调用模型生成，并通过边界前缀与失败模板约束回复，需要进一步验证未知风险下的输出边界。

**修复方向：** 明确记录安全分析不可用的状态，不把它当作一次有效的低风险分类。停止受保护操作，普通对话返回预设安全回应；已识别的拒绝或危机信号保持优先，恢复后再进入普通对话。发送前检查与 AG-06 共同约束实际输出。

**验收：** 注入分类超时、无效结构化输出、重试耗尽和分析预算耗尽；断言不执行受保护工具、不启动自由生成或记忆抽取，返回符合契约的安全回应，并能从过程记录区分真实分类与降级。已有危机信号不得被降为普通软边界。

## P2：恢复、契约与可观测性

### AG-08：需要可靠完成的记忆任务应持久化

- [ ] 评估任务表或队列，补齐失败重试与对账。

**证据：代码确认。** 记忆抽取当前依赖 [Chat Turn](../apps/api/src/modules/agent/chat-turn.ts) 中的 `waitUntil` 与独立超时；这不是持久化任务队列。已有 Skill Background Job 也不等于记忆任务已经接入可靠调度。

**修复方向：** 将任务记录与回复提交关联，使用任务表或队列领取、重试与对账；按来源消息和版本实现幂等，并在写回时重验开关与权限。

**验收：** 回复提交后终止执行实例、模拟模型不可用和重复投递；任务可恢复，重复执行不重复写入，关闭或删除记忆后旧任务不得写回。

### AG-09：统一 Skill 选择解释、Run 与 Audit 的记录契约

- [ ] 持久化实际存在的选择依据，并对齐运行状态和审计字段。

**证据：代码确认。** [Prompt 选择器](../apps/api/src/modules/skill/selector.ts)、[Workflow 选择器](../apps/api/src/modules/skill/workflow-registry.ts)和 [Tool 选择器](../apps/api/src/modules/skill/tool-registry.ts)不共用同一种评分规则。[Run 写入](../apps/api/src/modules/skill/run-repository.ts)及 [Workflow/Prompt Run 写入](../apps/api/src/modules/skill/workflow-repository.ts)没有完整保存选择分数；Prompt 被 Binding 禁用时会提前返回，缺少对应 Run。[权限网关](../apps/api/src/modules/skill/policy-gate.ts)返回 `grantId`，但审计行没有完整保存该关联。

**修复方向：** 将 score 设为可选，记录 selector/version、trigger、reason、候选摘要和实际决策；区分执行器返回的 `denied` 与 Run 的 `skipped`，用明确错误码关联。无需为了统一而强迫所有选择器计算虚构分数。

**验收：** 覆盖显式命令、规则匹配、会话恢复、Binding 禁用、授权拒绝、重放复用和执行失败；仅凭已保存记录即可解释本次选择与权限依据。无分数的路径保持为空。

### AG-10：请求校验失败也要遵守统一 API 响应契约

- [ ] 为 RPC 校验失败补齐统一错误适配。

**证据：代码确认。** 部分 RPC 直接使用未传自定义 hook 的 `zValidator`，例如 [Chat 路由](../apps/api/src/routes/chat/chat.route.ts)。当前安装版本默认校验失败返回 Zod 结果 `{ success: false, error }`，与项目 `{ ok: false, error, meta }` 信封不一致；认证路由已经有单独处理，需统一。

**修复方向：** 复用统一校验与错误映射，明确客户端可见的错误码、字段错误和请求标识，保留 Chat 流协议独立的错误通道。

**验收：** 对 JSON、查询参数、路径参数和错误 Content-Type 提交非法输入；客户端均收到约定的错误码与 meta，不依赖框架错误结构。流开始前使用 HTTP 错误，流开始后使用协议内错误事件。

### AG-11：头像缓存与授权边界需要单独验证

- [ ] 明确公开默认头像和需要授权资源的缓存策略。

**证据：待专项验证。** [头像接口](../apps/api/src/routes/user/avatar.route.ts)保存并返回长缓存元数据，但 [Pages API 代理](../apps/web/public/_worker.js)将代理响应设置为 `no-store`。仅凭 R2 元数据不能证明实际 CDN 缓存命中，也不应为提高命中率而缓存所有受保护 API。

**修复方向：** 先明确资源的公开性与授权模型，再分别配置浏览器、代理和 CDN 缓存；通过实际响应头、缓存键和命中证据验证行为。

**验收：** 分别验证公开默认头像、授权头像、不同用户与登出场景；检查实际 Cache-Control 和缓存命中证据，确认不会跨用户泄露。是否增加 CDN 缓存，应由业务权限模型决定。

## 后续修复约束

- 按任务分别修改与验证，不把整份 TODO 视为已经批准的一次性业务代码改造。
- 优先修复已复现或代码确认的问题，再对需要专项验证的风险设计实验。
- 验证使用隔离数据库、模型替身和受控网络目标，不使用生产账号或生产 D1。
- 完成后记录测试命令、失败注入场景和结果，再勾选任务；不因文章描述了目标方案就标记代码已经完成。

## 核查依据

- [Anthropic：Building effective agents](https://www.anthropic.com/research/building-effective-agents)
- [OpenAI：Guardrails and human review](https://developers.openai.com/api/docs/guides/agents/guardrails-approvals)
- [OWASP：AI Agent Security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)
- [Cloudflare：D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)
- [Cloudflare：Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare：Workers Cache](https://developers.cloudflare.com/workers/cache/)
- [LangGraph：Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence)
