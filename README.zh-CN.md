# KeepMemo

![KeepMemo logo](./app/public/logo.svg)

<h1 align="center">KeepMemo · 先记着</h1>

<p align="center">Capture first. Let it flow.</p>

KeepMemo 是一个开源、自部署的随手记笔记软件。文字、语音、图片、链接和文件都可以先放进来，之后由 Agent 帮你搜索、整理、关联和回顾。

“先记着”表达的是产品的使用习惯。想到什么先保存下来，结构化整理交给后续的 Agent。

## 用 Agent 整理一组记录

在单列记录流中打开「… → 交给 Agent」，或多选最多 8 条记录。可以用内置模型，或让已连接的外部 Agent 主动领取任务。回复进入收件箱，可追问、编辑、另存为带来源的笔记或待办。首次使用可按[连接与审阅步骤](./docs/agent-actions.md)配置。

## 我们要做什么

- 支持文字、语音、图片、链接和文件的快速记录
- 支持语音转录，并保留分段时间戳
- 由 Agent 执行搜索、读取、新建、追加、打标签、关联、总结和导出
- AI 摘要、待办和结论都能回溯到原始笔记或语音片段
- 修改用户数据的 Agent 操作有确认、历史和撤销能力
- 支持自部署，并允许用户选择 AI 模型和服务商
- 在成熟的 Blinko 笔记基础上，逐步发展为 Agent 原生的个人知识入口

## 开源起点

KeepMemo 以 [Blinko](https://github.com/blinkospace/blinko) 为起点。Blinko 是一个开源、自部署的 AI 笔记项目。本仓库保留上游的许可证、版权说明和来源关系，后续改动会明确标记并记录。

第一阶段保留部分 Blinko 内部标识，避免因为大范围改名破坏兼容性。用户看到的品牌统一使用 KeepMemo，内部代码会随着产品层逐步整理。

## 产品设计

- [产品方向](./docs/keepmemo-notes-product.md)
- [Agent 操作](./docs/agent-actions.md)
- [语音笔记与转录](./docs/voice-notes.md)
- [上游关系](./docs/upstream.md)
- [品牌说明](./docs/brand.md)

## 开发

项目使用 Bun，并要求 Node.js 20 或更高版本。Web 构建命令如下：

```bash
bun install
bun run prisma:generate
bun run build:web
```

服务端和数据库配置沿用上游项目说明。当前架构和本地开发命令见 [AGENTS.md](./AGENTS.md)。

## 许可证

KeepMemo 遵循上游 Blinko 项目的 GNU General Public License v3。完整文本见 [LICENSE](./LICENSE)。

## 当前状态

当前仓库已经具备 Web 笔记、附件、语音记录、语音转录记录、Agent 笔记工具和 MCP 接口。语音转录需要先配置支持音频的模型，转录完成后可以在笔记中编辑、重试或插入文本。Android 和 iOS 工程已经纳入仓库，仍需在实际设备上分别完成录音、上传、同步和权限验收。
