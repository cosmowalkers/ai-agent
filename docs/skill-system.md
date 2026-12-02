# Skill 系统第一阶段

Skill 是一套可复用的任务方法。它补充当前聊天回复的处理过程，不替代 Agent 人设、记忆、意图理解、安全策略或底层工具。

当前实现位于 `apps/api/src/modules/skill`，运行顺序是：

1. 聊天安全判断先确定本轮的最高边界。
2. 只有显式 `/skill ...`、决策选择类关键词，或已识别为建议/规划的意图，才解析 Skill 候选。
3. 候选解析只允许代码注册的内置 Skill，数据库只提供发布索引、绑定状态、版本和配置。
4. 选择器优先处理显式选择，再处理确定性规则；第一阶段最多选择一个 Primary Skill。
5. 策略门禁检查 Skill 类型、单聊场景、权限和安全状态。
6. 选中后才加载过程指令，并将它追加到回复 Prompt 的低优先级任务方法区域。
7. 用户消息元数据和 `skill_runs` 记录 Skill ID、固定版本、触发方式、选择原因和 Session ID。

当前统一 Executor 的执行结果包含系统指令、状态补丁、产物、建议消息和完成状态。Prompt Runner 已支持 L0 执行、固定版本校验、取消、超时和错误码映射；Workflow、Tool、Background Runner 会返回明确的未支持错误，不会被当作普通 Prompt 执行。

支持 Session 的 Skill 会保存 `input`、`slots`、`currentStep`、`pendingQuestion`、`artifacts` 和 `checkpoint`。后续消息会优先检查当前对话的打开 Session，再决定是否继续该 Skill；Session 使用固定版本、TTL 和 revision 乐观锁，过期或版本替换会被取消。

当前运行时仅允许自动执行风险等级 L0。L1 到 L4 已进入 Manifest 风险契约，但需要后续的数据范围、用户授权、工具审批、幂等键和二次确认实现后才能开放。

第一阶段内置：

- `decision-clarification@1.0.0`：帮助梳理选项、目标、约束、不可接受项、可逆性和下一步验证动作，把最终决定留给用户。

四种 Skill 类型都已经进入领域契约：

- `prompt`：当前支持，不能调用外部工具。
- `workflow`：已建模，运行时暂不执行。
- `tool`：已建模，必须等工具白名单和授权实现后才能执行。
- `background`：已建模，必须等调度、取消、重试和通知实现后才能执行。

数据库迁移 `0012_skills.sql` 保存 Skill 定义、不可变版本、分层绑定、跨轮 Session、运行记录、产物和权限授权。内置 Skill 的详细实现仍来自代码仓库，未经审核的数据库字段不会变成可执行代码。

当前没有开放 Skill 管理 API。后续接入控制面时，应沿用以下绑定优先级：

`conversation > group / agent > user > system`

运行测试：

```bash
pnpm --filter @repo/api check-types
pnpm --filter @repo/api test:skills
pnpm --filter @repo/api test:migrations
pnpm --filter @repo/api build
```
