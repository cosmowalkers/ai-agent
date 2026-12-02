# AI Agent

本词汇表记录 AI 电子伴侣中可复用任务方法及其运行边界，帮助产品、代码和后续文档使用同一套语言。

## Skill

**Skill**：
一种可复用的任务方法，具有适用场景和执行过程；它补充当前对话流程，不替代 **Agent Persona**、**Memory**、**Safety Policy** 或底层 **Tool**。

**Skill Manifest**：
运行时快速读取的轻量能力合同。第一阶段包含稳定 ID、版本、名称、描述、类型、Scope、触发示例、优先级和默认启用状态。

**Skill Registry**：
只保存经过代码审核的内置 Skill 定义。第一阶段在模块加载时校验 Manifest、拒绝非 Prompt 类型并检查重复 ID。

**Skill Selection**：
一次聊天请求内的选择结果，包含 Skill ID、版本、Scope、得分、触发来源和选择原因。第一阶段只存在于当前请求，不写入数据库。

**Primary Skill**：
本轮主要任务方法，一轮最多选择一个；它可以向当前回复增加过程指令，但不能改变更高优先级的安全和权限策略。

**Prompt Skill**：
只向当前回复增加过程指令、不调用外部工具、不维护独立状态的 Skill，是当前第一阶段唯一支持的运行类型。

**Workflow Skill / Tool Skill / Background Skill**：
后续阶段的类型预留。它们分别对应多步状态流程、受控外部调用和聊天之外的事件/计划任务，当前只有 `kind` 枚举，没有执行权限。

**Safety Policy**：
对所有 Skill 和回复都生效的全局安全约束，优先级高于 Skill 指令；Skill 不能通过提示词或配置放宽它。
