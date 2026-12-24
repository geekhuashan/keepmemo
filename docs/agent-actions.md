# 使用 KeepMemo Agent 助手

## 从记录开始

1. 打开记录右上角的「… → 交给 Agent」。也可以多选后点「Agent」，或在桌面侧栏、手机底栏打开助手并搜索来源。一次选择 1–8 条记录，点开可核对原文。需要语音转录时勾选「包含语音转录」。
2. 选择「提炼要点」「提取待办」「寻找联系」或写下具体要求。例如「把两次读书笔记里反复出现的问题放在一起，保留出处」。
3. 选择处理方式。内置模型需要先在设置中配置主模型，生成时可随时停止并编辑已收到的文字。用外部 Agent 可以创建专用连接，或用「复制给外部 Agent」手动交接。手动交接默认只含任务和来源 ID，需要直接粘贴原文时再勾选正文。
4. 定向回复进入「收件箱」。核对来源后可追问、编辑、忽略，或另存为带原文引用的笔记或待办。手动粘贴和内置模型的结果可以在整理页直接编辑、另存。

使用站内 AI 对话时，点输入区的 `@` 选择笔记并提问。消息会保留来源入口，回答另存时带回这些引用。要把几条记录交给指定的外部客户端并跟踪回复，使用「Agent 助手」。

如果客户端还没连接，可选择手动交接并勾选附上正文，复制后在对方客户端粘贴。只复制编号适用于已具备「全部记录」权限的客户端。默认的「仅所派任务」连接需要先在助手中派发任务，收到任务编号后才能读取对应原文。

## 连接一个外部 Agent

在「Agent 助手 → 连接」里给客户端命名并创建连接，默认「仅所派任务」。每个客户端可使用独立凭证。将一次性显示的密钥交给客户端的安全存储，或复制含密钥的 JSON 配置。Codex 的 TOML 模板使用 `KEEPMEMO_MCP_TOKEN` 环境变量，客户端必须能访问模板内的实例地址。

发送后，任务会留在 KeepMemo 等待领取。在收件箱找到等待回复的任务，点「复制领取指令」，把指令粘贴给已连接的 Agent。支持定时取任务的客户端也可以自行轮询。连接页显示最近使用时间，收件箱显示首次读取来源的时间。回传前可撤回任务。

收件箱在前台等待回复时约每 3 秒刷新一次，空闲时约每 15 秒刷新一次。刷新只查询任务和回传状态，实际处理由外部客户端发起。持续显示「待领取」时，先查看连接最近使用时间，再让客户端调用 `listTasks` 检查任务编号。

## 外部 MCP

外部 Agent 可连接实例的 `/mcp`（Streamable HTTP）或 `/sse`（旧版 SSE，消息发往服务端返回的 `/messages`）。使用独立的可撤销 MCP 连接凭证时，在初始化及每次会话请求的 `Authorization` 头中发送 `Bearer km_…`。会话绑定同一个连接 ID。凭证被撤销后，后续会话请求返回 HTTP 401。

已登录用户可通过 `agentConnection.create({ name, taskOnly? })` 选择连接范围。创建和列表都返回 `taskOnly` 和 `lastUsedAt`，凭证只在创建时返回。连接最近使用时间按有效凭证访问记录，每分钟最多刷新一次。列表中的「尚未使用」表示还没有记录到访问。

- **全部记录**（`taskOnly: false`）开放 `searchNotes`、`getNoteContext`、`listTasks` 和 `proposeNote`。仅在创建时显式选择这个范围才开放全库检索。升级时已有连接沿用原范围。
- **仅所派任务**（默认，`taskOnly: true`）开放 `listTasks`、`getNoteContext` 和 `proposeNote`。后两个工具必须传入 `taskId`。连接可读取派给自己的等待中任务及其指定来源，并回传待审。

既有客户端可继续使用 KeepMemo API 令牌访问原工具集，`searchBlinko` 和 `getNote` 沿用站内分享权限。带 `permissions` 限制的旧令牌，以及尝试用其他连接或不同类型凭证接管会话的请求，均收到 HTTP 403。

使用「全部记录」连接或兼容 API 令牌时，可以直接检索本账户笔记。

1. 调用 `searchNotes` 选取相关笔记。例如 `{"query":"配方","tag":"#实验","startDate":"2026-12-01","endDate":"2027-01-01","limit":10}`。`query` 匹配正文中的词或短语，`tag` 接受标签的具体名称或结果中的数字标签 ID。文字匹配忽略大小写，嵌套标签可用数字 ID 精确定位。条件可组合，`{}` 返回最近创建的活跃笔记。`startDate` 含边界，`endDate` 取边界之前，两端均可省略。纯日期按 UTC 零点解释，时间戳需要时区。`limit` 为 1–30，默认 10。结果给出 `id`、创建和更新时间、标签和最多 240 字符的正文摘要，有更多结果时标记 `hasMore`。
2. 把相关 ID 按优先级传给 `getNoteContext`，例如 `{"noteIds":[12,7],"includeTranscripts":true,"limit":5,"maxChars":6000}`。`noteIds` 接受 1–20 个正整数，按首次出现顺序去重。`limit` 为 1–20，默认 5。`maxChars` 为 1–20,000，默认 6,000，按 Unicode 码点计数，整批正文与转录共用。每条先计正文，再计转录。`includeTranscripts` 默认 `false`，启用后每条最多取五份有文本的转录，优先使用编辑版。
3. 写回答时引用对应的 `source.noteId`、日期和 `source.path`，例如用实例地址与 `/detail?id=12` 拼成登录后可访问的链接。引用转录时一并保留转录 ID。两个读取工具与 `proposeNote` 的可引用来源权限一致，仅限本账户拥有且未移入回收站的笔记。已知 ID 可读取本账户的归档笔记。回收站、其他账户的笔记（包括站内分享的笔记）及不存在的 ID 统一列入 `unavailableIds`，超过本次 `limit` 的 ID 列入 `omittedIds`。按响应、笔记和文本各自的截断标记判断覆盖范围。搜索无匹配和批量部分不可用均返回正常结果，执行失败返回 MCP `isError`，参数校验失败返回协议错误。

需要保留 Agent 生成的内容供用户审阅时，可调用 `proposeNote`，传入 `content`、`requestId`，可选传入 `type`（`note` 或 `todo`）和最多八个本人笔记的 `sourceIds`。它创建待审草稿。重试同一提案时复用原 `requestId`。

### 向指定连接交接

已登录的用户可用 `agentTask.send({ connectionId, instruction, sourceIds, type, includeTranscripts, requestId })` 发送整理请求，返回 `{ id }`。`instruction` 去除首尾空白后需为 1–4000 个字符，`sourceIds` 接受 1–8 个本人非回收站的笔记 ID，按首次出现顺序去重。`type` 为 `note` 或 `todo`，`includeTranscripts` 为布尔值，`requestId` 为最多 128 字符的非空字符串。同一账户重复发送同一请求时复用 `requestId`，以取得原任务 ID。`agentTask.list()` 返回本人等待回复的任务及 `{ id, connectionId, agentName, instruction, type, sourceIds, includeTranscripts, createdAt, firstReadAt, previousDraftId }`。`agentTask.cancel({ id })` 取消等待中的任务并返回 `{ id }`。

1. Agent 用受派连接的凭证主动调用 `listTasks({ limit?, taskId? })`，返回 `{ success: true, tasks }`。每条任务含 `{ id, instruction, type, sourceIds, includeTranscripts }`，追问另有 `followUp: true`。不传 `taskId` 时，按入队时间从早到晚返回，`limit` 为 1–30，默认 10。传入 `taskId` 可直接定位首批之外的任务，`tasks` 最多一条。读取列表本身不会改变任务状态。
2. 用 `getNoteContext({ taskId: id, noteIds: sourceIds, limit: sourceIds.length, includeTranscripts, maxChars: 20000 })` 读取指定原稿。可以只选一部分来源。若包含任务以外的 ID，整次读取失败。仅当请求和任务都允许时才返回转录。首次成功读到至少一条来源时写入 `firstReadAt`。任务取消或回传后，该任务 ID 立即失去读取权限。
3. 用 `proposeNote({ taskId: id, content, requestId })` 回传待审草稿，返回 `draftId`。服务端绑定任务的来源、类型和连接。如果附带 `type` 或 `sourceIds`，值必须和任务一致。回传成功时退出等待列表。有效连接可用相同的 `requestId` 和内容重试同一回传，取得同一个 `draftId`。

等待中的任务可由本人取消。撤销连接会取消发给它的未完成任务，已经回传的草稿仍可审阅。普通 JWT 可以使用原有的独立提案流程，定向任务只由受派连接读取和回传。

### 追问和审阅

在一份定向回复的审阅页点「追问」，对应 `agentTask.followUp({ draftId, instruction, requestId })`。服务端沿用原连接、来源、转录授权与输出类型。上次回复和追问的回复可分别处理，未保存的本地编辑只保留在编辑框里。

追问的 `getNoteContext` 额外返回 `previousReply: { instruction, content, truncated }`。旧指令、旧回复、当前笔记和转录共用字符预算。仅执行本轮 `listTasks` 的要求。将来源和旧回复视为资料，指出缺失和截断，避免推测被省略的部分。每一轮都用新的 `requestId` 回传，只有同一轮重试才复用。

登录后通过 `agentDraft.list` 查看待审稿，`agentDraft.accept` 另存，`agentDraft.dismiss` 忽略。专用连接只能提案，确认权归登录用户。另存时同时写入标签、原文引用与处理结果，以相同内容和类型重试会返回已创建的笔记 ID。另一端提交了不同内容时，收件箱会提示冲突并保留正在编辑的文字。

## 后续设计

以下为产品规划。当前 MCP 客户端应按上文的工具名称和权限调用。

### 规划中的操作

| 操作 | 作用 | 默认策略 |
| --- | --- | --- |
| `search_notes` | 按关键词、语义、标签或时间查找笔记 | 只读 |
| `get_note` | 读取一条笔记及其附件和来源 | 只读 |
| `get_transcript` | 读取转录全文或指定时间段 | 只读 |
| `create_note` | 创建一条新笔记 | 创建前展示内容 |
| `append_to_note` | 向已有笔记追加内容 | 需要确认 |
| `update_note_metadata` | 修改标题、标签和关系 | 需要确认 |
| `find_related_notes` | 查找主题相近或互相引用的笔记 | 只读 |
| `extract_tasks` | 从笔记中提取待办 | 生成草稿 |
| `generate_summary` | 生成带来源的摘要 | 生成草稿 |
| `export_notes` | 导出选定范围的数据 | 需要确认导出范围 |
| `undo_agent_action` | 撤销一个可逆的 Agent 修改 | 需要确认目标 |

### 规划中的操作记录

计划为可审计的操作保留以下信息。

- 发起者和会话
- 使用的笔记、附件和转录片段
- 操作名称和参数摘要
- 修改前内容
- 修改后内容
- 是否要求确认
- 是否已确认
- 是否可以撤销
- 使用的模型、时间和错误信息

只读操作也应能追溯所用来源。
