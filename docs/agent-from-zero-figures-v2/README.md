# agent-from-zero-figures-v2

《从 0 到 1 实现陪伴型 Agent》([正文](../agent-from-zero-share-v2.md)) 的配图，按正文首次出现的顺序编号（图 01–17）。下表仅列当前引用的 PNG。
统一 warm 风格：中文职责描述为主，关键技术术语和枚举保留英文并配中文说明；时序图文字限制在生命线之间、激活条连续、条件分支用 opt 子框。

| 文件 | 内容 | 对应章节 |
|---|---|---|
| 01-chat-sequence | Chat 请求、模型流、持久化与后台记忆时序 | 1 |
| 02-architecture | 分层架构（含 R2 对象存储） | 2.1 |
| 03-auth-sequence | 登录与请求鉴权时序（含 opt 刷新子时序） | 3.1 |
| 04-refresh-rotation | Refresh Token 轮换与重放检测 | 3.3 |
| 05-model-flow | 模型接入流程（含 Prompt 组装） | 4.1 |
| 06-memory-sequence | 记忆读写总览（回复前读、回复后写） | 5.2 |
| 07-memory-admission | 记忆准入四道关卡 | 5.3 |
| 08-strategy-flow | 对话策略流程（四阶段：理解/决策/生成/质检） | 6.1 |
| 09-skill-flow | Skill 选择与执行流程（三类执行分支） | 7.1 |
| 10-tool-sequence | Tool 执行时序（三道关 + opt 拒绝子时序） | 7.2 |
| 11-database-overview | 数据库业务对象总览 | 8.1 |
| 12-database-identity | 用户、应用、角色与登录会话的关系 | 8.3.1 |
| 13-database-agent | Agent、对话、消息、记忆与关怀的关系 | 8.3.2 |
| 14-database-subscription | 用户、套餐绑定与权益模板的关系 | 8.3.3 |
| 15-database-skill | Skill 配置、任务状态与执行记录的关系 | 8.3.4 |
| 16-interface-overview | 公共入口、访问校验与业务接口分组 | 8.5 |
| 17-skill-flow | Skill 管理接口与聊天运行时的关系 | 8.5.1 |

每个 PNG 旁保留同名 HTML 源文件；重新生成使用 text2png 技能：

```bash
bun <text2png>/scripts/screenshot.ts --html <name>.html --out <name>.png --width 860 --padding 32 --dpr 4 --format png
```
