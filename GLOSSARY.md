# AI Agent

本词汇表记录 AI 电子伴侣中可复用任务方法及其运行边界，帮助产品、代码和后续文档使用同一套语言。

## Skill

**Skill**：
一种可复用的任务方法，具有适用场景、执行过程、权限边界和可追踪版本；它补充当前对话流程，不替代 **Agent Persona**、**Memory**、**Safety Policy** 或底层 **Tool**。

**Skill Definition**：
Skill 在目录中的稳定身份，包含名称、描述、类型、所有者、生命周期状态和当前版本。

**Skill Version**：
Skill 的一次不可变实现。一次运行和进行中的 **Skill Session** 都固定到具体版本，以便复现、灰度和回滚。

**Skill Manifest**：
运行时快速读取的轻量能力合同，描述 Skill 类型、场景、触发示例、优先级、权限和资源入口。

**Skill Binding**：
把 Skill 的启用状态、版本和配置绑定到一个范围的关系。范围按 **Conversation**、**Agent**、**Group**、**User** 到 **System** 逐级变宽。

**Skill Session**：
跨多轮对话保存一个 Skill 任务进度的状态，包含当前步骤、结构化状态、版本和生命周期。

**Skill Run**：
一次 Skill 选择或执行的审计记录，记录固定版本、触发方式、选择原因、状态、耗时和错误码，不默认复制完整对话内容。

**Primary Skill**：
本轮主要任务方法，一轮最多选择一个；它可以向当前回复增加过程指令，但不能改变更高优先级的安全和权限策略。

**Prompt Skill**：
只向当前回复增加过程指令、不调用外部工具的 Skill，是当前第一阶段支持的运行类型。

**Workflow Skill**：
通过多个步骤、条件分支和中间状态完成任务的 Skill，当前只进入类型契约，尚未开放运行。

**Tool Skill**：
需要调用受控外部工具或写入真实数据的 Skill，必须经过工具白名单和权限授权，当前只进入类型契约，尚未开放运行。

**Background Skill**：
由时间、事件或状态变化在聊天请求之外触发的 Skill，必须拥有独立调度和通知生命周期，当前只进入类型契约，尚未开放运行。

**Permission Grant**：
授予某个 Skill 版本在特定范围内使用某项能力的记录，包含授权者和到期时间。

**Safety Policy**：
对所有 Skill 和回复都生效的全局安全约束，优先级高于 Skill 指令；Skill 不能通过提示词或配置放宽它。

**Skill Executor**：
接收统一 **Skill Execution Context** 并调用对应 Runner 的运行模块，集中处理版本校验、超时、取消、错误映射和策略门禁。

**Skill Runner**：
实现某一种 Skill 类型执行方式的适配器。Prompt、Workflow、Tool 和 Background Runner 共享 Executor 的生命周期约束。

**Skill Execution Context**：
一次 Skill 执行所需的最小上下文，包含用户、会话、场景、Agent、当前输入、安全判断、理解结果、记忆和取消信号。

**Risk Level**：
Skill 接触数据或执行动作的风险等级，从 L0 只读 Prompt 指令到 L4 高风险现实世界操作；运行时必须先满足对应授权才能执行。

**Skill Release**：
Skill 新版本从草稿经过 Schema、触发、执行、安全回归和灰度检查，最终发布或回滚的生命周期。
