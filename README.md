# KeepMemo

![KeepMemo logo](./app/public/logo.svg)

<h1 align="center">KeepMemo</h1>

<p align="center">先记着 · Capture first. Let it flow.</p>

KeepMemo is an open-source, self-hosted notebook for capturing thoughts, voice, links, images, and files the moment they appear. An agent helps you search, connect, organize, and revisit what you have kept.

The Chinese display name is **先记着**. The product is designed around a simple habit. Put the thought somewhere safe first, then let the agent help with the structure later.

## Organize notes with an agent

Use the menu on a note or select up to eight notes at once. Choose a configured model or assign the task to an external MCP client. That client polls for work. In the inbox, ask a follow-up, edit the reply, or save it as a new note or checklist linked to its sources. [Connection and review guide](./docs/agent-actions.md)

## What we are building

- Quick capture for text, voice, images, links, and files
- Voice transcription with segment timestamps
- Agent actions for search, reading, creating, appending, tagging, linking, summarizing, and exporting notes
- Source references for generated summaries, tasks, and conclusions
- An action history with confirmation and undo for edits that change user data
- Self-hosting and user-selected AI providers
- A gradual path from the existing Blinko note-taking foundation to a more agent-native notebook

## Open-source foundation

KeepMemo starts from [Blinko](https://github.com/blinkospace/blinko), an open-source self-hosted AI note-taking project. The upstream repository, license, and copyright notices remain part of this project. Changes made in this fork will be marked and documented as the product evolves.

The first phase keeps the existing internal Blinko identifiers where changing them would risk compatibility. User-facing branding uses KeepMemo, while the codebase can continue to follow upstream changes safely.

## Product design

- [Product direction](./docs/keepmemo-notes-product.md)
- [Agent actions](./docs/agent-actions.md)
- [Voice notes and transcription](./docs/voice-notes.md)
- [Upstream relationship](./docs/upstream.md)
- [Brand notes](./docs/brand.md)

## Development

This project uses Bun and requires Node.js 20 or newer. The main web build is:

```bash
bun install
bun run prisma:generate
bun run build:web
```

### Self-hosted Docker

KeepMemo ships with a buildable Docker image and a PostgreSQL service. The application data and database are stored in named volumes.

```bash
cp .env.example .env
# Replace POSTGRES_PASSWORD and NEXTAUTH_SECRET in .env
docker compose up -d --build
```

Open `http://localhost:1111` after the health check becomes healthy. For a prebuilt image, build and tag the image once, then start the production compose file:

```bash
docker build -f dockerfile -t keepmemo:latest .
docker compose -f docker-compose.prod.yml up -d
```

Set `NEXTAUTH_URL` and `NEXT_PUBLIC_BASE_URL` to the public HTTPS URL when KeepMemo is placed behind a reverse proxy. AI provider keys remain optional and can be configured from the KeepMemo settings page.

See [Docker self-hosting](./docs/docker-self-hosting.md), [mobile clients](./docs/mobile-clients.md), and [AGENTS.md](./AGENTS.md) for the deployment and development details.

## License

KeepMemo is distributed under the GNU General Public License version 3, in accordance with the upstream Blinko project. See [LICENSE](./LICENSE) for the full text.

## Status

The repository contains a working KeepMemo web application, a self-hosted Docker deployment, Tauri iOS and Android projects, voice recording with asynchronous transcription records, and the first KeepMemo Agent note actions. The iOS and Android source projects are ready to build with local signing. Real-device installation still depends on the connected device and signing account.
