# AI Agent Roadmap

本文档记录 AI 电子伴侣的后续研发路线、阶段边界和验收重点。路线图以当前仓库的实际代码为准；设计文档中的预留能力只有在对应代码、数据迁移、权限和回归测试完成后，才算进入已完成状态。

## 当前状态

当前主线已经完成 Skill 系统的前三个阶段，并正在完成第四阶段的代码收尾：

| 阶段 | 状态 | 当前能力 |
| --- | --- | --- |
| 第一阶段：Prompt Skill 闭环 | 已完成 | Manifest、静态 Registry、确定性 Selector、单轮 Prompt 注入、手动命令和自动触发 |
| 第二阶段：可配置与可观测基础 | 已完成基础部分 | Binding、版本索引、Skill Run 基础记录、评测入口、技能管理入口 |
| 第三阶段：Workflow Skill | 已完成 | LangGraph 子图、长期目标规划、Session 恢复、幂等、TTL、取消、乐观锁、Session 管理页 |
| 第四阶段：受控 Tool 与权限 | 实现中，验收未完成 | 权限、PolicyGate、记忆检索、Tool Audit、Tool 幂等和统一 Run 记录进入当前验收；Background 定时任务暂时关闭，后续单独恢复 |
| 第五阶段：开放 Skill 生态 | 暂缓 | 用户上传代码、组织 Skill、沙箱、签名、审核和安装生态暂不实现 |

第四阶段的数据库迁移为 `apps/api/migrations/0019_skill_controlled_execution.sql`。部署时需要按照目标数据库实际的迁移历史应用 `0019`；当前仓库迁移目录中没有 `0017` 文件，不能把不存在的文件当作部署前提。Background 表和 Handler 作为后续基础保留，但当前不配置 Cron、不创建定时任务、不执行后台调度。

## 已完成的 Skill 能力

当前内置 Prompt Skill：

- `active-listening`：主动倾听
- `decision-clarifier`：决策澄清
- `goal-breakdown`：目标拆解
- `group-roundtable`：群聊圆桌

当前内置 Workflow Skill：

- `long-term-goal-planning@1.0.0`：长期目标规划

当前第四阶段内置受控能力：

- `memory-recall@1.0.0`：读取当前用户、当前 Agent 的长期记忆，风险等级 L1
- `goal-check-in-reminder@1.0.0`：按计划向当前 Agent 会话发送目标复盘提醒，风险等级 L2

Skill 的统一执行顺序为：

```text
安全边界
  ↓
重复 Workflow 消息恢复
  ↓
活动 Workflow Session
  ↓
新 Workflow
  ↓
Tool Skill
  ↓
Prompt Skill
  ↓
普通聊天
```

## 第四阶段收尾

第四阶段的目标是让受控内置 Skill 能够在明确授权下读取受保护数据，或者离开当前聊天请求执行低风险后台任务。

### 权限与策略

- 完成 `Permission Requirement` 的共享契约。
- 完成 L0 到 L4 风险等级契约。
- 完成 `memory:read` 和 `proactive_message:write` 两个权限代码。
- 权限授权和 Skill 启用保持独立。
- Tool 每次执行前经过 PolicyGate。
- Background 创建时检查一次，真正执行前再次检查。
- 用户撤销权限后，未执行的后台任务永久失败且不写入消息。
- Permission Grant 支持 user Scope 和 agent Scope。
- 权限授权、撤销、允许、拒绝和执行结果写入审计。

### Tool Skill

- 固定注册 `memory-recall@1.0.0`。
- Tool 只能引用代码内注册的 `toolId`。
- 输入和输出都通过 Zod Schema。
- 每个 Tool 具有固定超时和单回合调用上限。
- 使用用户、Tool 和来源消息组成幂等键。
- Tool Audit 不保存记忆正文、用户消息原文或完整输出。
- 群聊不能触发只允许单聊的 `memory-recall`。
- 未授权、超时、输入错误和执行失败都必须安全降级。

### Background Skill（暂缓）

- 固定注册 `goal-check-in-reminder@1.0.0`。
- D1 任务队列保存固定 Skill 版本和受控 Payload。
- 后台定时任务暂时关闭，不配置 Cron，不提供创建入口。
- 通过 revision 和 status 原子抢占任务。
- 运行租约为 2 分钟。
- 租约过期后恢复为 retrying。
- 临时失败使用 5 分钟、10 分钟和后续指数退避。
- 权限缺失、版本缺失和 Skill 停用属于永久失败。
- 消息 ID 使用 job ID，确保重复执行不产生重复消息。
- 创建前和执行前都验证 Agent、会话、权限和 Payload。

### 当前第四阶段验收

- 应用 `0019_skill_controlled_execution.sql` 后，迁移可重复执行。
- 未授权时，记忆检索不会读取记忆。
- 授权后，只读取当前用户和当前 Agent 的有效长期记忆。
- 输入 `/memory-recall` 可以显式触发 Tool Skill。
- 记忆检索超时或失败时不会编造结果。
- Background 定时任务当前明确关闭，相关创建、Cron 和执行验证转入后续工作。

当前验收尚未完成的项目：

- Tool 真实执行集成测试：授权、拒绝、超时、失败降级、结果最小化和幂等恢复。
- Tool 统一 `SkillRun`、Audit、Tool Execution 三者的完整关联验证。
- Tool Binding 和 Skill disabled 的执行测试。
- 生产 D1 `0019` 迁移验证。

Background 后续恢复时再验收：

- Background 真实执行集成测试。
- 租约恢复、退避、权限撤销、取消和消息幂等。
- Cloudflare Cron 实际执行验证。
- 后台任务在消息写入后中断，重试不会产生重复消息。

## 下一条主线：Admin 后台可观测

Admin 可观测是第四阶段之后的控制面建设方向。它与普通用户的 `/skills` 页面职责不同：

- Web `/skills` 面向用户授权、任务创建和任务取消。
- Admin 后台面向系统维护、版本管理、审计、评测和运行诊断。

### Admin Skill 控制台

新增 Skill 目录页面，展示：

- Skill ID、名称、类型和版本。
- Owner、状态、当前发布版本。
- Scope 和默认启用状态。
- 风险等级。
- Permission Requirement。
- 当前 Registry 是否存在对应实现。
- 当前数据库索引是否完整。
- 版本发布时间和内容摘要。

管理动作包括：

- 发布新版本。
- 停用 Skill。
- 标记 deprecated。
- 恢复已停用版本。
- 查看版本差异。
- 查看当前 Binding。
- 查看当前权限声明。

所有管理动作都要保留 Admin 审计记录。

### Binding 与版本控制台

Admin 可以查看和配置：

```text
conversation > group / agent > user > system
```

需要支持：

- 系统级启用和禁用。
- 用户级覆盖。
- Agent 级覆盖。
- 群聊级覆盖。
- 会话级临时禁用。
- 固定版本。
- `latest-compatible` 版本策略。
- Binding 冲突检查。
- 新版本灰度范围。
- 版本回滚。

### Skill Run 与执行诊断

后台需要能够按以下维度查询：

- 用户。
- Agent。
- 群聊。
- Conversation。
- Skill ID。
- Skill Version。
- Skill Kind。
- Trigger。
- Status。
- 时间范围。

详情至少包含：

- 候选数量。
- 选择来源。
- 选择原因。
- Session ID。
- Tool ID。
- Background Job ID。
- 耗时。
- 重试次数。
- 错误码。
- PolicyGate 决策。
- 是否发生幂等恢复。

日志和页面都不得显示：

- API Key。
- 私钥。
- 验证码。
- 用户消息全文。
- 长期记忆正文。
- Tool 原始完整输入和输出。

### 审计与安全回归

Admin 需要看到统一审计流：

- Permission grant。
- Permission revoke。
- Policy allowed。
- Policy denied。
- Tool started。
- Tool succeeded。
- Tool failed。
- Background created。
- Background claimed。
- Background retried。
- Background completed。
- Background cancelled。

增加安全回归入口：

- 未授权 Tool。
- Agent 越权读取。
- 群聊触发单聊 Tool。
- Background 执行前撤销权限。
- Skill 版本不存在。
- Payload 字段越界。
- 重复消息写入。
- 租约并发抢占。
- Prompt Injection 试图改变 Tool 参数。

### 评测与指标

Admin 后台需要提供：

- Prompt Selector 评测摘要。
- Workflow Selector 评测摘要。
- Workflow 状态迁移评测。
- Tool Selector 正例、负例和 Scope 评测。
- Background Payload Schema 评测。
- 安全回归结果。

后续统计指标：

- Skill 自动触发率。
- 显式触发率。
- 误触发率。
- 未触发率。
- Workflow 完成率。
- Workflow 中途退出率。
- 平均推进轮数。
- Tool 授权拒绝率。
- Tool 成功率。
- Tool 超时率。
- Background 完成率。
- Background 重试率。
- Background 永久失败率。
- Background 取消率。

## 下一条主线：多 Agent 群聊

多 Agent 群聊是独立于 Admin 可观测的产品和运行时方向。当前 `group-roundtable` 只提供轻量 Prompt 约束，尚未实现共享 Skill Run 和角色分工。

### 群聊运行模型

需要引入 Group Coordinator：

```text
用户消息
  ↓
群聊安全边界
  ↓
群聊意图与任务识别
  ↓
Group Coordinator
  ↓
共享 Skill Run
  ↓
Agent 角色分配
  ↓
各 Agent 提供互补观点
  ↓
主持者收束与行动整理
  ↓
最终群聊回复
```

一个群聊任务只创建一个共享 Primary Skill Run，避免每个 Agent 独立完整执行同一套流程。

### Agent 角色

第一版可以支持以下角色：

- 主持者：确认问题、控制轮次和收束讨论。
- 观点提供者：从自身人格、经历和关注点提供一个观点。
- 质疑者：检查遗漏、风险和未经验证的假设。
- 行动整理者：把讨论整理成少量下一步。
- 情绪支持者：在群聊任务涉及情绪时，先维持关系和安全感。

角色分配必须受 Agent 能力、群聊绑定和当前任务 Scope 约束。

### 群聊 Skill Run

共享 Run 需要保存：

- groupId。
- conversationId。
- userId。
- skillId。
- skillVersion。
- coordinatorAgentId。
- participantAgentIds。
- 每个 Agent 的角色。
- 当前阶段。
- 轮次。
- 已使用的观点摘要。
- 最终收束状态。

Agent 消息 metadata 需要关联：

- sharedSkillRunId。
- participantRole。
- groupTurnId。
- viewpointOrder。

### 群聊防重复

- 每个 Agent 每轮最多贡献一个主要观点。
- 不重复输出用户问题。
- 不复述已经被其他 Agent 提供的观点。
- 主持者和行动整理者最后执行。
- 交叉回复不重复完整执行 Skill。
- 质量检查需要识别相似回复和重复观点。
- 群聊需要设置总轮次和总 Token 预算。

### 群聊安全与权限

- 群聊安全边界优先于 Group Coordinator。
- Tool Skill 默认不能从群聊直接触发。
- 需要明确的 Group Scope 授权才能读取群聊相关受保护数据。
- 一个 Agent 的私人记忆不能自动暴露给其他 Agent。
- Agent 只能看到被分配任务所需的最小共享上下文。
- 群聊中不得因为多个 Agent 同时表达而放大依赖性、越权或高风险建议。

### 群聊验收

- 同一个群聊任务只创建一个共享 Primary Skill Run。
- 多个 Agent 的观点具有角色区分度。
- 不会重复执行完整 Skill Prompt。
- 主持者可以收束讨论。
- 行动整理者可以形成结构化行动项。
- 并发回复不会重复写入或覆盖群聊状态。
- 群聊无法绕过单聊 Tool 的 Scope 限制。
- 私人记忆不会被其他 Agent 看到。

## 第五阶段：开放 Skill 生态（暂缓）

第五阶段暂不开发，必须等第四阶段和控制面能力稳定后再评估。

开放生态至少需要：

- Skill 签名验证。
- 发布审核。
- 沙箱或隔离运行时。
- 用户、组织和系统可信等级。
- 更细的资源 Scope。
- 每次操作审批 UI。
- 配额、成本和频率限制。
- 审计查询和告警。
- 版本兼容检查。
- 自动回滚。
- 安装来源记录。
- Skill 发现、安装、评分和卸载。
- 恶意 Prompt Injection 和工具越权防护。

在这些能力完成前，Registry 继续只加载仓库内经过审核的内置 Definition，不接受任意 Skill 脚本、动态工具名称或数据库执行代码。

## 推荐研发顺序

后续建议按以下顺序推进：

1. 完成第四阶段生产迁移和真实后台任务验证。
2. 为 Tool、Background、PermissionGrant 和 Audit 增加更完整的集成测试。
3. 建立 Admin Skill 控制台和审计查询。
4. 建立 Admin 评测、回归和运行指标页面。
5. 抽象 Group Coordinator 和共享 Skill Run。
6. 落地多 Agent 角色分工、群聊去重和群聊状态恢复。
7. 评估是否具备进入第五阶段开放生态的安全条件。

任何进入第五阶段的决定，都必须建立在真实运行数据、权限审计、回归样本和版本回滚能力之上。
