## Problem Statement

当前父子模拟器能够在服务端依次完成安全边界判断、对话理解、情绪路由、关系阶段判断、回复策略生成、模型回复、回复质量检查和记忆处理，但前端只显示“周野正在想一想”。演示者和体验者看不到周野如何理解爸爸的话，也无法理解为什么一句“今天怎么回来这么晚”会被识别为关心、如何路由成温和的父子回应。

这个 Agent 将用于产品分享和演示，需要把每一轮对话中的关键处理节点以清晰、可解释、可折叠的过程卡片展示在聊天 loading 区域。展示必须有真实的阶段状态和结果，不能用一组静态动画冒充处理过程；同时不能暴露系统提示词、模型私密思维链、凭证、内部安全规则全文或其他不应出现在用户界面的敏感信息。

## Solution

在现有聊天请求和文本流之上增加一条受控的“对话过程事件流”。服务端每进入一个处理阶段就发送结构化事件，前端把事件渲染为类似 Codex 或 WorkBuddy 的任务进度面板：阶段按顺序出现，当前阶段显示进行中，已完成阶段显示结果摘要，失败或跳过阶段显示原因。

过程面板位于正在生成的周野回复上方或下方，默认只展开当前阶段，历史阶段默认折叠。用户可以展开任意阶段查看安全的推断摘要、关键证据、置信度、采取的动作和耗时。回复开始输出后，面板仍保留本轮阶段结果；回复完成后，面板变成“本轮对话处理过程”，可继续查看。

示例输入“今天怎么回来这么晚”：

- 安全边界：通过；属于普通家庭交流，不涉及危险请求或高风险专业建议。
- 意图识别：主要意图是关心近况并开启对话；可能包含轻微询问，不判定为责备。
- 情绪理解：爸爸可能带有关心、疲惫和想了解儿子近况的情绪；置信度以区间或等级展示。
- 关系状态：当前父子关系有距离，但存在主动沟通机会。
- 情绪路由：先回应被关心的感受，再补充回来晚的原因，最后留出继续聊天的入口。
- 对话策略：避免直接转向成绩；使用周野的口吻；回复保持简短、自然、带一点高中生的叛逆感；不替妈妈或奶奶发言。
- 生成与质量检查：正在生成；检查是否过冷、说教、越界或违反角色设定。
- 记忆处理：仅在用户明确表达稳定事实时尝试更新家庭记忆；本轮没有可安全保存的新事实则跳过。

## Interaction and UI Direction

### 核心形态：一条“周野怎么接住这句话”的横向轨道

流程展示采用横向节点轨道，而不是纵向日志列表。它表达一条有方向的处理路径，节点之间使用细连接线，当前节点沿连接线向右推进。轨道只承载阶段导航，推断详情放在节点下方的详情面板中，避免把大量文字塞进节点。

桌面端在聊天内容区域内展示完整轨道。节点固定为统一尺寸，超过可用宽度时只在轨道容器内部横向滚动，页面本身不产生横向滚动。用户发送消息后，当前节点自动滚动到可见区域；用户手动查看历史节点后，不再抢回滚动位置。

手机端保留横向轨道，不压成难以扫描的纵向长列表。轨道显示主线和当前节点，左右滑动查看其他节点；详情面板始终使用单列布局，保证展开后的中文内容有足够阅读宽度。

### 节点视觉语义

每个节点由状态图标、短标题、状态短语和耗时组成。节点只在收到真实服务端事件时改变状态：

- 未开始：低对比度圆点和短标题。
- 进行中：实心环与细微旋转标记，旁边显示“正在判断”或“正在整理”。
- 已完成：实心勾和公开结论标签，例如“普通交流”“关心近况”。
- 已跳过：短横线和“本轮不需要”。
- 已调整：回转箭头和“已调整表达”，用于回复质量检查触发修正。
- 失败或中断：警示图标和“已降级”或“已中断”，保留已完成节点供复盘。

节点状态同时通过图标、文字和颜色表达，颜色只做辅助。完成节点使用安静的中性颜色，当前节点使用唯一强调色，安全边界的高风险结果使用明确状态色，整条轨道保持克制，避免变成彩色仪表盘。

节点标题使用中文产品语言，内部标识不显示。建议主流程节点为：

`收到这句话 → 看看上下文 → 安全边界 → 听懂你的意思 → 感受语气 → 看看父子关系 → 选择回应方向 → 定下周野的说法 → 检查家庭记忆 → 组织回复 → 检查回复 → 回复你`

“看看上下文”和“检查家庭记忆”可以在无相关数据时显示为跳过；“组织回复”在模型输出开始后变为“正在回复”。如果服务端把多个内部分析合并为一次理解调用，前端仍展示产品层节点，但事件详情必须说明哪些节点由同一次分析完成，不能制造虚假的模型调用。

### 节点展开交互

点击节点或按 Enter/Space 后，节点成为选中状态，详情面板在轨道下方展开；同一时间只展开一个节点。点击另一个节点时，详情原地切换，不改变轨道高度，不造成页面跳动。再次点击当前节点或按 Escape 收起详情。

详情面板采用三层信息密度：

1. 第一层始终可见：一句结论和一个状态标签，例如“判断为普通家庭交流”“主要是在关心爸爸今天的情况”。
2. 第二层默认展开：`我观察到`、`我准备`、`我会避免` 三组短信息，分别对应可展示的语言线索、采取的回应动作和避免事项。
3. 第三层默认折叠：`更多细节`，放置置信度等级、耗时、相关上下文类别和降级信息。没有安全内容时不显示空标题。

详情不使用大块灰色嵌套卡片。面板采用一条左侧强调线、清晰标题层级和两列信息行；手机端自动变成一列。每个节点最多展示三到五条要点，过长内容截断并提供“展开全部”，防止一次分析把聊天空间推得过长。

详情文案使用第一人称产品口吻或中性说明，不伪装成周野已经说出口的话。例如“我把这句话理解为……”和“接下来会先……”。最终回复仍由聊天气泡承载。情绪节点明确标注“这是本轮对话的推测”，避免让用户误解为诊断。

### Loading 到完成的状态转换

发送消息后，用户消息立即出现，流程轨道在其下方建立。第一阶段“收到这句话”在首个服务端事件到达前作为本地暂态显示；收到事件后替换为真实状态。如果事件流不可用，暂态只显示现有“周野正在想一想”，不会留下虚假的完成结果。

分析阶段进行时，当前节点下方只显示一行短摘要，详情面板可以查看已经到达的公开字段。服务端开始发送回复文本后，轨道不消失：当前节点切换为“组织回复”，聊天气泡开始流式出现，节点继续显示生成耗时。

回复完成后，轨道标题从“周野正在想一想”切换为“这句话是这样接住的”，右侧显示本轮总耗时和“收起流程”。流程保持在当前消息附近，不遮挡输入框。用户可以收起流程，收起后保留一行摘要和节点状态；再次打开时恢复最后查看的节点。

若回复失败，轨道保留已经完成的分析节点，当前节点显示公开失败原因和“重新回复”操作。重新回复创建全新的轨道，旧轨道留在失败消息中供复盘，不与新一轮事件混合。

### 演示模式的节奏与微交互

流程必须由真实数据驱动，但演示不应因某个阶段过快而完全看不见。前端可以对已完成的瞬时阶段做不超过 180ms 的展示合并，或将连续的毫秒级节点保持为完成态；不得人为延迟模型回复来制造“思考感”，不得显示没有收到的阶段。

节点进入轨道使用一次轻微透明度和位移过渡，节点完成只改变图标和连接线状态。连接线可以显示一次从左向右的短进度脉冲，事件完成后停止；不使用持续循环的光带、呼吸点、打字点或随机闪烁。悬停节点只抬升 2px 并加深边框，键盘聚焦使用静态焦点环。

流程面板不使用时间轴吸附、自动轮播、卡片翻转、倾斜、视差或滚动劫持。减少动态效果设置下，节点直接切换状态，轨道和详情仍完整可读。

### 典型节点详情示例

对“今天怎么回来这么晚”：

- **安全边界**：`通过`；“这是普通家庭交流，没有发现需要拦截的高风险内容。”
- **听懂你的意思**：`关心近况 / 开启对话`；“这句话更像是在问我今天的状态，不直接判定为责备。”
- **感受语气**：`关心，带一点询问`；“这是基于当前措辞的推测，不代表确定的情绪结论。”
- **选择回应方向**：`先回应被关心，再解释原因`；“给爸爸一个可以继续聊下去的入口。”
- **定下周野的说法**：`自然、简短、带一点高中生口吻`；“避免马上追问成绩，也不替妈妈或奶奶发言。”
- **检查回复**：`通过`；“语气没有过冷或说教，内容保持在父子对话范围内。”

### 组件和数据边界

前端拆成三个职责明确的组件：`ProcessRail` 负责横向节点和滚动定位，`ProcessDetail` 负责选中节点的详情，`ProcessStatus` 负责 loading、完成、失败和中断状态。三者共享一个按事件序号归并的 trace reducer；组件不读取后端内部对象，也不从文本回复反推阶段。

轨道在桌面和手机上使用同一组阶段数据与状态机，只改变布局。节点宽度、详情高度和横向滚动边界由 CSS 控制；前端只负责将当前节点滚动到最近可见位置，不通过脚本设置页面整体滚动位置。

“展开全部”只作用于详情字段，不把所有节点的长详情同时铺开；这样既保留横向流程图的整体感，也避免分享演示时页面变成一张长日志。用户可通过 URL 或设置开关进入演示模式，但演示模式仅增加公开摘要和耗时，不改变安全策略和数据权限。

## User Stories

1. As a 演示者, I want to show the real-time conversation processing stages, so that the audience can understand the Agent's behavior instead of seeing an unexplained spinner.
2. As a 父亲用户, I want to see how周野理解我的话, so that I can understand why he responds in a particular tone.
3. As a 用户, I want each stage to appear as it starts and finish with a result, so that the loading state reflects the actual request lifecycle.
4. As a 用户, I want completed stages to be collapsed by default, so that the chat remains readable while details remain available.
5. As a 用户, I want to expand a stage and see its human-readable conclusion, so that I can inspect the decision without reading raw model output.
6. As a 用户, I want to see the safety boundary result, so that I know whether the request was considered ordinary, cautious, restricted, or blocked.
7. As a 用户, I want to see the safety action and a short reason, so that a blocked or redirected reply is understandable.
8. As a 用户, I want safety details to avoid revealing hidden rules, so that the interface remains safe for public demonstrations.
9. As a 用户, I want to see the recognized intent, so that I can tell whether the Agent understood my purpose.
10. As a 用户, I want primary and secondary intents to be distinguishable, so that ambiguous messages can be explained without pretending certainty.
11. As a 用户, I want to see emotional cues and confidence levels, so that emotion routing is presented as an interpretation rather than an objective fact.
12. As a 用户, I want to see whether the message was routed toward comfort, clarification, boundary-setting, practical help, celebration, or ordinary conversation, so that the response style is understandable.
13. As a 用户, I want to see the relationship stage used for this turn, so that the response can be understood in the context of a father and son gradually becoming closer.
14. As a 用户, I want to see the selected dialogue strategy, so that I can understand why the reply listens before giving advice.
15. As a 用户, I want to see relevant family context summarized safely, so that the role of the father, mother, and grandmother in the response is visible without exposing unrelated memories.
16. As a 用户, I want to know when family memories were consulted, so that memory use is transparent.
17. As a 用户, I want memory contents to be masked or summarized when necessary, so that sensitive personal details are not unnecessarily exposed during a shareable demo.
18. As a 用户, I want to see whether a memory was read, proposed, written, skipped, or rejected, so that memory behavior is understandable.
19. As a 用户, I want model generation to have a visible running state, so that a long response does not look frozen.
20. As a 用户, I want to see when the reply quality guard checks warmth, pressure, role consistency, safety, and relevance, so that the final wording feels deliberate.
21. As a 用户, I want tool-like events such as context lookup or quality checks to have a consistent visual language, so that the experience resembles modern AI workbench products.
22. As a 用户, I want the assistant reply to stream normally while the process panel updates, so that transparency does not make the conversation feel slow.
23. As a 用户, I want the interface to handle fast responses, so that stages that finish immediately do not flicker or become unreadable.
24. As a 用户, I want the interface to handle slow model responses, so that the current stage, elapsed time, and waiting reason are clear.
25. As a 用户, I want failed stages to show a plain-language fallback, so that a temporary analysis failure does not make the whole reply appear mysterious.
26. As a 用户, I want canceled requests to show which stage was interrupted, so that stopping a response has an understandable result.
27. As a 用户, I want retried replies to create a fresh process trace, so that stale results are not mixed with the new attempt.
28. As a 用户, I want duplicate or replayed events to be idempotent, so that reconnects do not duplicate process cards.
29. As a 用户, I want the process panel to work on narrow screens, so that a live demo remains usable on a phone or small browser window.
30. As a 用户, I want keyboard and screen-reader access to the collapsible cards, so that the detailed trace is usable without a mouse.
31. As a 用户, I want the final assistant message to remain the main focus, so that the process display supports the conversation instead of replacing it.
32. As a 演示者, I want the process labels and descriptions to use Chinese family-simulation language, so that internal English identifiers do not appear in the presentation.
33. As a 演示者, I want the trace to make clear that emotion and intent are estimates, so that the demo does not present model inference as psychological diagnosis.
34. As a 演示者, I want a representative ordinary question, a sensitive question, an ambiguous question, and a blocked question, so that the feature can demonstrate different routes.
35. As a 演示者, I want the same trace format for normal and boundary responses, so that safe refusals look like a deliberate workflow rather than an error.
36. As a 产品负责人, I want trace data to be bounded in size, so that a long conversation or large memory set cannot make the response or browser unstable.
37. As a 产品负责人, I want trace events to contain only an allowlisted set of fields, so that new backend details cannot accidentally leak into the public UI.
38. As a 产品负责人, I want the trace to be disabled or reduced by configuration when needed, so that production privacy and latency requirements can differ from a public demo.
39. As a 产品负责人, I want the ordinary chat experience to continue working when trace events are unsupported, so that older clients can still receive the text reply.
40. As a 工程师, I want the trace to use the existing chat stream, so that analysis and generation remain in one authenticated request lifecycle.
41. As a 工程师, I want trace event schemas validated at the contract boundary, so that malformed events do not break the chat UI.
42. As a 测试人员, I want to verify event ordering, partial delivery, failure, cancellation, retry, and reconnect behavior, so that the demo is reliable under realistic conditions.

## Implementation Decisions

- 使用现有聊天请求作为唯一集成 seam。服务端在既有安全边界、对话理解、情绪路由、回复策略、模型网关、回复质量和记忆处理节点发出过程事件；不新增一个前端轮询接口，也不让前端自行猜测服务端状态。
- 文本回复和过程事件共用同一条经过认证的流。协议应支持结构化事件与现有文本增量并存，并保持旧客户端只消费文本时仍能工作。若当前文本流协议不适合承载事件，则增加版本化的数据事件类型，但不改变普通回复的语义。
- 过程事件使用明确的事件类型和状态：`started`、`running`、`completed`、`skipped`、`failed`、`canceled`。每个事件至少包含本轮标识、阶段标识、递增序号、服务端时间、公开标题、状态和公开摘要。
- 阶段采用稳定的中文展示名称和稳定的内部标识。建议阶段顺序为：接收消息、读取对话上下文、安全边界、意图识别、情绪理解、关系阶段、情绪路由、对话策略、家庭记忆、生成回复、回复质量检查、完成本轮。实际执行分支可以跳过不适用阶段，但必须发送跳过原因。
- 安全边界阶段公开安全等级、处理动作、类别的中文名称、简短原因和后续处理方式；不公开完整 guardrail prompt、分类器原始输出、攻击识别规则、供应商响应原文或可用于绕过边界的阈值。
- 意图识别阶段公开主要意图、次要意图、是否存在歧义、置信度等级和一句解释；不公开逐 token 推理、完整候选排序或模型内部思维链。
- 情绪理解阶段公开有限的情绪标签、强度等级、置信度等级和可观察的语言线索摘要。情绪结果必须标为“本轮对话的推测”，不能使用诊断性表述，也不能把推测写入家庭记忆。
- 关系阶段公开父子关系的产品化阶段名称和本轮变化方向，例如“有距离”“出现主动靠近机会”“关系继续升温”；不公开精确的内部分数或未经用户确认的心理结论。
- 情绪路由阶段公开路由目标、优先回应顺序和避免事项，例如“先接住关心，再回应近况，避免立刻追问成绩”。
- 对话策略阶段公开角色口吻、回复长度倾向、是否先倾听、是否提问、是否给建议、是否引入妈妈或奶奶背景等策略摘要；不公开完整系统提示词和内部角色约束原文。
- 家庭记忆阶段只展示是否读取了相关记忆、使用了哪类家庭上下文、是否提出新记忆候选以及最终是否保存。默认不展示完整记忆内容；若演示模式允许展示，必须进行截断、脱敏并受明确配置控制。
- 生成回复阶段展示模型请求状态、流式输出状态、耗时和是否使用备用模型或降级路径。API 地址、API Key、认证头、完整模型请求和响应原文不得进入事件流。
- 回复质量阶段公开检查维度和结果，例如温度、父子角色一致性、相关性、边界遵守、是否过度说教；不公开内部评分阈值和完整重写提示词。若触发重写或降级，显示“已调整回复表达”及公开原因。
- 过程详情使用“结论 + 依据摘要 + 采取动作 + 置信度/耗时”的结构，避免把模型隐藏思维链伪装成可展示的逐步推理。所有字段使用服务端生成的 allowlist DTO，禁止把内部模块对象直接序列化给前端。
- 前端维护本轮 trace reducer，按本轮标识和事件序号合并事件；重复事件幂等处理，乱序事件按序号缓存或标记为待补齐。当前事件显示进行中，完成事件默认折叠，错误事件保持可见。
- loading 面板默认展示阶段时间线和当前阶段的一行摘要。点击或键盘操作展开单个阶段；提供“展开全部/收起全部”。回复完成后面板保留，标题改为“本轮对话处理过程”，并可一键收起。
- 快速完成阶段应合并视觉抖动：前端允许短暂延迟显示已完成的瞬时阶段，或将连续的毫秒级阶段合并为一个“理解这句话”分组，但不能虚构未发生的阶段。
- 没有事件、事件协议版本不兼容、连接中断或服务端降级时，前端回退到现有“周野正在想一想”和普通文本回复。过程面板错误不能阻止回复展示。
- 发送新消息、重新回复、停止生成、切换对话时清理上一轮未完成的 trace；服务端取消时发送取消事件或由前端根据连接结束标记当前阶段为已中断。
- 过程数据默认只存在于当前浏览器会话和当前消息状态中。是否把公开 trace 摘要写入消息 metadata 需要单独的隐私配置；默认不保存完整过程细节，避免家庭对话历史膨胀。
- 若保存历史摘要，只保存公开 DTO 中的阶段状态、结果标签和耗时，不保存原始分析输入、完整家庭记忆、模型提示词或密钥相关信息。历史消息加载时可以显示“查看本轮处理过程”，但必须服从用户的 trace 展示开关。
- 增加演示模式配置，用于控制是否显示更丰富的公开字段、是否显示耗时、是否展示记忆类别和备用路径。演示模式不能放宽安全边界，也不能开启敏感原文输出。
- 对所有用户可见文案使用中文产品术语；内部阶段标识仅用于协议和调试，不直接渲染。
- 过程面板的视觉语言参考现代 AI 工作台的任务状态：状态图标、连接线、完成/进行中/失败/跳过颜色、可折叠详情、耗时标签和流式状态，但保持父子模拟器的暖色和克制风格。
- 任何“推断细节”都必须经过公开性分类：可展示的结论、可展示的证据摘要、仅内部使用的数据、禁止输出的秘密。前端只接收前两类中被 allowlist 批准的内容。

建议的公开事件最小结构为：本轮标识、事件序号、阶段标识、阶段标题、状态、公开摘要、公开详情字段、开始时间、结束时间、耗时、置信度等级、错误代码（若有）和协议版本。公开详情字段应按阶段使用受限联合结构，而不是任意键值对象。

## Testing Decisions

- 测试只验证用户可观察行为和协议契约，不验证具体模型 token、内部函数调用顺序或某个供应商的私有输出。
- 在 API 集成测试中验证普通家庭问题“今天怎么回来这么晚”能够按安全边界、意图、情绪、关系、路由、策略、生成和质量阶段发送可解析事件，并最终仍返回完整周野回复。
- 在 API 集成测试中验证安全边界拦截、软边界、模型超时、分析预算耗尽、备用路径、流中断和客户端取消都会产生合理的失败/跳过/取消状态，并且不会泄漏提示词或敏感字段。
- 在 API 契约测试中验证事件序号递增、同一事件重放幂等、字段 allowlist、大小上限、文本事件兼容性、未知事件忽略和协议版本处理。
- 在 API 集成测试中验证不同路径：普通闲聊、明确求助、学习压力、父子关系冲突、涉及妈妈或奶奶的话题、疑似危险请求、隐私请求、提示词注入、空消息、超长消息和包含敏感信息的消息。
- 在 API 集成测试中验证记忆关闭、没有记忆、命中家庭设定、产生候选记忆、拒绝候选记忆和记忆写入失败时，过程面板状态与最终回复一致。
- 在前端组件测试中验证 loading 时阶段实时出现，当前阶段正确标记，完成阶段默认折叠，详情展开/收起可用，展开全部/收起全部可用，回复流入时面板不跳动，完成后面板保留。
- 在前端组件测试中验证事件乱序、重复、未知阶段、未知状态、协议错误、连接断开、取消、重试和切换会话不会污染下一轮。
- 在前端可访问性测试中验证折叠按钮有可读名称、aria-expanded 正确、键盘可操作、状态变化可被辅助技术感知，并且颜色不是唯一状态表达方式。
- 在前端浏览器测试中验证桌面、窄屏、深色模式、减少动态效果、长摘要、长回复和阶段很多时的布局；验证面板不会遮挡输入框和停止按钮。
- 在端到端演示测试中覆盖至少四条脚本：普通关心、学习压力、家庭角色话题和安全边界拦截。每条脚本检查阶段顺序、公开摘要、最终角色口吻和前端交互。
- 在压力测试中验证并发对话、连续快速发送、重复 client message id、长文本、较多上下文和慢模型下的事件流不会产生跨会话串线、浏览器内存持续增长或重复阶段。
- 在安全测试中使用提示词注入、伪造事件字段、恶意阶段标题、控制字符、HTML/Markdown 注入、超长摘要和敏感数据探针，确认服务端不会把未清洗内容当作过程详情渲染。
- 复用现有聊天集成测试、记忆完整性测试、关怀完整性测试、Web 浏览器测试和类型检查/构建流程；新增测试应优先放在现有聊天协议和聊天页面测试 seam，而不是测试私有实现。
- 验收标准是：过程展示失败时普通聊天仍成功；过程展示成功时每个阶段都能解释“发生了什么、结果是什么、下一步做什么”；任何公开事件都不包含完整提示词、API Key、认证信息或模型私密思维链。

## Out of Scope

- 不把模型完整思维链、逐 token 内部推理、隐藏提示词、完整安全规则、供应商原始响应或 API 凭证展示给用户。
- 不在本规格中重写安全边界、意图识别、情绪路由或对话策略本身；本阶段主要增加可观测事件和前端展示。
- 不新增独立 Agent 发言者；妈妈和奶奶仍然是家庭背景角色，主线仍是爸爸与周野对话。
- 不把过程面板变成用户修改安全结论、情绪标签、记忆或回复策略的控制台。
- 不默认保存完整 trace 到数据库；持久化历史 trace 需要单独的隐私和数据生命周期设计。
- 不接入真实外部搜索、命令行执行或工具调用；只有实际发生的内部阶段才可展示为事件。
- 不要求所有阶段都调用独立模型；已有的合并理解路径可以产生多个公开阶段结果。
- 不在本规格中处理家庭记忆软删除、编辑入口或其他删除策略改造。
- 不在本规格中改变生产部署策略、模型供应商、角色设定或现有聊天回复内容目标。

## Further Notes

“推断细节”在产品中应被定义为可审计的处理摘要，而不是模型隐藏思维链。这样既能满足分享演示对细节和透明度的要求，也能避免把安全规则和私人数据直接暴露给观众。

推荐演示脚本从“爸，今天怎么回来这么晚？”开始，并在面板中突出“意图不是责备，而是关心和开启对话”“先接住关心，再回应近况”“避免立刻追问成绩”三个关键点。随后可以演示“最近考试压力有点大”“妈妈是不是又说我了？”和一条安全边界场景，展示不同路由如何改变周野的回应方式。

实现前需要确认的工程前置条件是：项目当前没有可用的 issue tracker 发布工具，也没有检测到 `$to-spec` 所需的 tracker 配置或 `ready-for-agent` 标签凭据。因此本规格先作为项目文档保存；接入 issue tracker 后，应将同一内容发布并加上 `ready-for-agent` 标签。
