# agent-from-zero-figures-v2

《前端如何从 0-1 实现 Agent》(agent-from-zero-share-v2.md) 的配图，编号与文档出现顺序一致。
统一 warm 风格：中文职责描述为主，英文只保留产品 / 技术专名与枚举值；时序图文字限制在生命线之间、激活条连续、条件分支用 opt 子框。

| 文件 | 内容 | 对应章节 |
|---|---|---|
| 01-architecture | 分层架构（含 R2 对象存储） | 2.1 |
| 02-auth-sequence | 登录与请求鉴权时序（含 opt 刷新子时序） | 3.1 |
| 03-refresh-rotation | Refresh Token 轮换与重放检测 | 3.3 |
| 04-model-flow | 模型接入流程（含 Prompt 组装） | 4.1 |
| 05-memory-sequence | 记忆读写总览（回复前读、回复后写） | 5.2 |
| 06-memory-admission | 记忆准入四道关卡 | 5.3 |
| 07-strategy-flow | 对话策略流程（四阶段：理解/决策/生成/质检） | 6.1 |
| 08-skill-flow | Skill 选择与执行流程（三类执行分支） | 7.1 |
| 09-tool-sequence | Tool 执行时序（三道关 + opt 拒绝子时序） | 7.2 |
| 10-end-to-end | 一条消息的端到端时序 | 8 |

每个 PNG 旁保留同名 HTML 源文件；重新生成使用 text2png 技能：

```bash
bun <text2png>/scripts/screenshot.ts --html <name>.html --out <name>.png --width 860 --padding 32 --dpr 4 --format png
```
