# Milo

Self-hosted **unified agentic platform** (Next.js UI + long-running gateway) merging:

1. **OpenClaw-style** Gateway + channel adapters + workspace files + `SKILL.md` skills  
2. **Hermes-style** self-improving skill loop, persistent memory, sub-agents, and cron scheduler  

## Target stack

| Layer | Choice |
|-------|--------|
| UI | **Next.js 15** (App Router) + React 19 |
| Runtime | TypeScript / Node.js 22+ (custom server) |
| Gateway | WebSocket `/ws` on the same process (loopback by default) |
| Config | YAML |
| Persistence | SQLite via Node `node:sqlite` |
| Models | OpenAI-compatible + Ollama + mock |
| Sandbox | Docker (fail-closed) |

## Quick start

```bash
npm install
cp config.example.yaml config.yaml   # port defaults to 3000
npm run demo:self-improve            # self-improve loop (mock model)
npm run dev                          # Next.js UI + gateway + scheduler
```

Open **http://127.0.0.1:3000** — Chat, Skills, Proposals, Memory, Audit.

### Vercel

APIs boot Milo lazily (SQLite under `/tmp`). Set Node **22.x**. WebSocket gateway is not available on Vercel — chat uses `/api/chat` automatically.

Full gateway + cron + sandbox still need self-hosting (`npm run dev` / your own Node host).

Mock model without a live LLM:

```bash
npm run dev:mock
```

## Architecture note

`npm run dev` runs `server.ts`: one Node process that starts Milo (agent, SQLite, cron, channels) and Next.js, sharing a single HTTP server. The gateway WebSocket is at `/ws`; Next serves the Control UI and `/api/*` routes against the in-process runtime.

Standalone gateway (no UI): `npm run start:gateway`

## CLI

```bash
npx tsx src/index.ts skill list
npx tsx src/index.ts skill approve <slug>
npx tsx src/index.ts memory --user local
npx tsx src/index.ts audit
```

## Docs

- [Architecture & design](docs/ARCHITECTURE.md)
- [Threat model](docs/THREAT_MODEL.md)

## License

MIT
