# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

KeepMemo is an open-source, self-hosted note-taking application derived from Blinko. It is a multi-platform application built with a TypeScript/React frontend and Node.js/Express backend. The product name shown to users is KeepMemo, with the Chinese display name 先记着.

This repository keeps the upstream Blinko implementation identifiers during the first branding phase. Preserve existing API contracts and storage compatibility when adding the KeepMemo product layer.

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, TailwindCSS, Tauri (for desktop apps)
- **Backend**: Node.js, Express, tRPC, Prisma ORM
- **Database**: PostgreSQL
- **Package Manager**: Bun (v1.2.8+)
- **Build Tool**: Turbo (monorepo management)
- **AI**: Multiple AI providers (OpenAI, Anthropic, Google, Azure, Ollama, etc.)

## Project Structure

```
blinko/
├── app/                    # Frontend React application
│   ├── src/               # React source code
│   ├── src-tauri/         # Tauri desktop app configuration
│   └── tauri-plugin-blinko/ # Custom Tauri plugin
├── server/                 # Backend Node.js server
│   ├── aiServer/          # AI integration services
│   ├── routerTrpc/        # tRPC API routes
│   └── routerExpress/     # Express API routes
├── prisma/                # Database schema and migrations
├── shared/                # Shared utilities and types
└── blinko-types/         # Type definitions
```

## Common Development Commands

### Setup & Installation
```bash
bun install                # Install dependencies
bun run prisma:generate    # Generate Prisma client
bun run prisma:migrate:dev # Run database migrations
```

### Development
```bash
bun run dev                # Run Tauri desktop app in development
bun run dev:backend        # Run backend server only
bun run dev:frontend       # Run frontend only
bun run prisma:studio      # Open Prisma Studio for database management
```

### Building
```bash
bun run build:web          # Build web application
bun run tauri:desktop:build # Build desktop application
bun run tauri:android:build # Build Android application
```

### Database
```bash
bun run prisma:migrate:deploy # Deploy migrations to production
bun run seed               # Seed database with initial data
```

### Testing & Linting
```bash
bun run test               # Run tests (if configured)
```

## Architecture & Key Components

### Frontend Architecture
- **State Management**: MobX with custom stores in `/app/src/store/`
- **Routing**: React Router v7
- **UI Components**: Custom components with HeroUI (@heroui/react)
- **Editor**: Vditor for markdown editing
- **Internationalization**: i18next with multiple language support
- **API Communication**: tRPC client for type-safe API calls

### Backend Architecture
- **API Layer**: Hybrid approach using both tRPC (type-safe) and Express routes
- **Authentication**: Multiple providers (local, OAuth via passport)
- **File Storage**: Local filesystem or S3-compatible storage
- **AI Integration**: Factory pattern for multiple AI providers
- **Background Jobs**: Cron-based scheduled tasks in `/server/jobs/`
- **Embeddings**: RAG (Retrieval-Augmented Generation) support with @mastra/rag

### Database Schema
- **Main Entities**: accounts, notes, attachments, tags, comments, conversations
- **ORM**: Prisma with PostgreSQL
- **Migrations**: Managed through Prisma migrate

## Environment Configuration

Create a `.env` file in the root directory with:
```
DATABASE_URL=postgresql://user:password@localhost:5432/blinko
NEXTAUTH_SECRET=your-secret-key
NEXTAUTH_URL=http://localhost:1111

# Optional S3 storage
S3_ENDPOINT=
S3_REGION=
S3_BUCKET=
S3_ACCESS_KEY=
S3_SECRET_KEY=

# AI Providers (optional)
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
# ... other AI provider keys
```

## Important Patterns

1. **File Operations**: Use the filesystem routes in `/server/routerExpress/file/` for file handling
2. **AI Features**: AI providers are configured in `/server/aiServer/providers/`
3. **Type Safety**: Use tRPC routes when possible for type-safe API calls
4. **State Management**: Follow MobX patterns in store files
5. **Component Structure**: React components follow a modular structure with separate index.tsx files

## Deployment

### Docker
```bash
docker-compose -f docker-compose.prod.yml up -d
```

### Manual Deployment
1. Build the application: `bun run build:web`
2. Run migrations: `bun run prisma:migrate:deploy`
3. Start the server: `bun run start`

## Port Configuration
- Frontend/Full App: 1111 (default)
- Backend API: Same port (integrated with Vite Express)

## Mobile Development (Tauri)
- Android development: `bun run tauri:android:dev`
- iOS support through Tauri configuration
- Custom plugin in `/app/tauri-plugin-blinko/`

## Key Dependencies Notes
- Uses Bun as package manager and runtime
- Requires Node.js >= 20.0.0
- PostgreSQL database required
- Tauri requires Rust toolchain for desktop builds

## 项目附件与交付

1. 接手先读 README、适用的目录规则和原交接。核对当前版本、主线、工作区与验收目标。从 `docs/agent-actions.md` 开始。有随仓技能时按任务读 `.agents/skills/<名称>/SKILL.md`，使用相对路径和项目锁文件准备环境。
2. 本人项目在获准的 Google Drive「项目中心 → 01 项目导航 → 仓库对照」按 GitHub 仓库定位，B 列打开专属附件夹。开工即试读任务输入、关联原件并核对结果目录写权限。外部贡献仅用公开样例。
3. 复用已有实现，只改相关文件，保留并行工作。代码、方法和可入库的小素材入 Git。凭据、私图、原始附件和运行数据留在授权环境。
4. 按改动自动运行适用检查，基线为 `bun run test`。Bun 与 Turbo。使用隔离数据库和测试配置，录音和推送另做真机验证。
5. 从实际入口复验，并覆盖一个相关的异常场景。新失败修复后复测。自动测试用合成数据，隔离外部写入。分别记录自动检查、真实使用及仍需设备或人工核验的部分。
6. 受托交付时主动将非代码成果存回对应附件夹。研究结果回原专题，跨项目链接同一原件。更新前比对版本，遇到并发改动先合并。同版同内容复用，异版分开。
7. 回读目标文件，逐项核对数量、大小、SHA-256 和实际可用性。在线文档按原 ID 回读关键内容。临时链接仅供预览，缺权限时保留成果并标明待写回的目标、文件和原因。
8. 更新原交接或任务卡，注明输入版本、提交、成果链接、验收和下一步。付款、权限变更、删除、发布与外发按已有授权处理。

开工先看 [docs/HANDOFF.md](docs/HANDOFF.md)。使用 Python 3.10+ 运行 `python3 -B tools/check.py` 核对接手入口。再执行上述项目自测，提交后按本次提交 ID 核对 CI。
