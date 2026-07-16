# Milo — Unified Agentic Platform

**Architecture & Design Document**

Milo merges OpenClaw’s **Gateway + channel + skills** control plane with Hermes Agent’s **self-improvement loop, persistent memory, sub-agents, and scheduler** into one self-hostable product — not two bolted-together clones.

---

## Target stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Runtime | TypeScript / Node.js 22+ | Built-in `node:sqlite`; strong WS ecosystem |
| Gateway API | WebSocket (`ws`), default `127.0.0.1:3000` (Next.js custom server) | Single source of truth for sessions, routing, channels |
| Config | YAML (`config.yaml`) | Human-editable; mirrors OpenClaw workspace ethos |
| Persistence | SQLite (`node:sqlite`) | Sessions, memory, audit, skill proposals — zero external DB / no native addon |
| Models | OpenAI-compatible HTTP | Hosted (OpenAI/Anthropic-proxy) + local (Ollama) via one client |
| Sandbox | Docker (default) | Skills & sub-agents never touch the host by default |
| Scheduler | `node-cron` | Recurring jobs deliver back through any channel |
| Channels (v1) | Local Web Chat UI + Telegram adapter | Depth over breadth |

**Non-goals (v1):** Not a LangChain-style framework/SDK. Not full channel/model parity with OpenClaw or Hermes. Depth on 1–2 channels and 1–2 providers first.

---

## System overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         HOST (loopback by default)                       │
│                                                                          │
│  ┌──────────────┐   normalize    ┌─────────────────────────────────────┐│
│  │ Channel      │───────────────▶│            GATEWAY                   ││
│  │ Adapters     │◀───────────────│  sessions · routing · auth · audit  ││
│  │ • Web Chat   │   outbound     │  WebSocket :18789                    ││
│  │ • Telegram   │                └──────────┬──────────────────────────┘│
│  └──────────────┘                           │                            │
│                                             ▼                            │
│                                  ┌──────────────────────┐                │
│                                  │   AGENT RUNTIME      │                │
│                                  │  workspace inject    │                │
│                                  │  AGENTS/SOUL/TOOLS   │                │
│                                  │  tool policy         │                │
│                                  └──────────┬───────────┘                │
│                     ┌───────────────────────┼───────────────────────┐    │
│                     ▼                       ▼                       ▼    │
│            ┌────────────┐          ┌────────────┐          ┌──────────┐ │
│            │ Skill      │          │ Memory     │          │ Sub-Agent│ │
│            │ Registry   │          │ Store      │          │ Orchestr.│ │
│            │ + perms    │          │ (SQLite)   │          │          │ │
│            └─────┬──────┘          └────────────┘          └────┬─────┘ │
│                  │                                              │        │
│                  ▼                                              ▼        │
│            ┌─────────────────────────────────────────────────────────┐  │
│            │              DOCKER SANDBOX BACKEND                      │  │
│            │   skill exec · sub-agent tools · default-deny host       │  │
│            └─────────────────────────────────────────────────────────┘  │
│                                                                          │
│  Scheduler ──▶ Gateway jobs ──▶ Channel delivery                         │
│  Self-Improve ──▶ Skill Proposal (diff) ──▶ User review ──▶ Registry     │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 1. Gateway / control plane

The **Gateway** is a long-running Node process and the single source of truth for:

- Active **sessions** (id, channel, user, parent/child links, allowlists)
- **Routing** inbound normalized messages → agent runtime
- Connected **channel adapters** (register / unregister / health)
- **Auth** when remote bind is explicitly enabled
- **Audit log** append for every tool/skill call

### Protocol (WebSocket)

Clients (Control UI, adapters, CLI) connect to `ws://127.0.0.1:18789` and exchange JSON envelopes:

```json
{
  "type": "message.inbound" | "message.outbound" | "session.*" | "skill.*" | "job.*" | "audit.*" | "system.hello",
  "id": "uuid",
  "sessionId": "optional",
  "payload": {}
}
```

### Binding & security defaults

| Setting | Default | Notes |
|---------|---------|-------|
| `gateway.bind` | `127.0.0.1` | Loopback only |
| `gateway.port` | `18789` | OpenClaw-compatible default |
| `gateway.remote.enabled` | `false` | Opt-in |
| `gateway.remote.token` | required if remote | Bearer-style WS auth |

Adapters **only** normalize inbound/outbound messages. No agent logic lives in an adapter.

---

## 2. Agent runtime & workspace files

Per session, the runtime loads (fresh, from disk):

| File | Role |
|------|------|
| `AGENTS.md` | Role scope, collaboration rules, what the agent may/may not do |
| `SOUL.md` | Persona, tone, values |
| `TOOLS.md` | Tool/permission policy narrative (mirrors code allowlists) |

These are injected into the system prompt. Model calls go through a **provider layer**:

- `openai` — hosted OpenAI-compatible API
- `ollama` — local OpenAI-compatible endpoint (`http://127.0.0.1:11434/v1`)

Both share the same chat-completions interface. Switching providers is config-only.

---

## 3. Skills system

### Layout (OpenClaw convention)

```
workspace/skills/<skill-name>/
  SKILL.md          # manifest + instructions
  run.ts | run.js   # optional executable entry
  assets/           # optional
```

### Manifest (`SKILL.md` frontmatter)

```yaml
---
name: inbox-triage
description: Triage unread messages into priority buckets
triggers:
  - "triage my inbox"
  - "sort unread"
permissions:
  filesystem: read
  network: none
  shell: none
  browser: none
enabled: true
---
# Skill body (instructions the agent follows)
```

### Permission model (supply-chain defense)

Before any skill runs:

1. Parse declared permissions from frontmatter.
2. Intersect with **session allowlist** (primary vs sub-agent vs channel guest).
3. Intersect with **global policy** (`TOOLS.md` + config `security.defaults`).
4. Deny if any required permission is not granted — log to audit.

### Self-improvement loop (Hermes-style)

After a novel multi-step task completes successfully:

1. Runtime asks the model to distill steps + guardrails + references into a skill draft.
2. Draft is written to `workspace/skills/_proposals/<slug>/` as a **visible diff** (proposal record in SQLite + files on disk).
3. Status = `pending_review`. Nothing is auto-enabled.
4. User reviews via Control UI / CLI (`milo skill approve|reject <id>`).
5. On approve → move to `workspace/skills/<name>/`, register, enable.

This proves learning without silent background writes.

---

## 4. Sub-agents & orchestration

`SubAgentOrchestrator.spawn({ parentSessionId, goal, tools, permissions })`:

- Creates a **child session** with scoped context (goal + relevant memory snippets only — not full parent transcript).
- Tool subset is an explicit allowlist; default-deny for shell/browser/credentials.
- Runs in sandbox; max wall-clock and token budget enforced.
- Parent receives structured result; child session is marked `completed`/`failed` and eligible for GC.

Session/task list exposes `parent → children` with status for the Control UI.

---

## 5. Memory

Separate from the raw conversation log:

| Store | Contents |
|-------|----------|
| `messages` | Full session transcript (operational) |
| `memories` | Selective long-term facts (user/project scoped) |

**Write boundary:** The agent (or an explicit `memory.write` tool) proposes promotions. Each memory has `key`, `value`, `scope` (`user` | `project`), `sourceSessionId`, timestamps. Users can `list` / `delete` via gateway API.

Not a full transcript dump into long-term memory.

---

## 6. Scheduling

`Scheduler` loads cron expressions from config and SQLite:

```yaml
jobs:
  - id: morning-briefing
    cron: "0 8 * * *"
    prompt: "Summarize calendar and priorities for today"
    channel: web
    sessionType: scheduled
```

Jobs create a short-lived session, run the agent, deliver the outbound message through the named channel adapter. Scheduled sessions inherit a restricted allowlist (no shell/browser by default).

---

## 7. Security & sandboxing (launch requirements)

| Control | Implementation |
|---------|----------------|
| Default-deny high-risk tools | Non-primary sessions cannot use `shell`, `browser`, `credentials` unless allowlisted |
| Sandbox backend | Docker: ephemeral container, no host mounts except explicit workspace bind (read-only unless permitted) |
| Loopback bind | Gateway listens on `127.0.0.1` unless `remote.enabled` |
| Remote auth | Token required on every WS handshake when remote |
| Audit log | Every tool call, skill exec, memory write, skill proposal — queryable |

See [THREAT_MODEL.md](./THREAT_MODEL.md) for adversarial cases (prompt injection, malicious skills, exposed gateways).

---

## Component map (code)

```
src/
  index.ts                 # CLI entry: milo start
  gateway/
    server.ts              # WS server, bind, auth
    router.ts              # message → runtime
    protocol.ts            # envelope types
    audit.ts               # audit writer
  channels/
    types.ts               # ChannelAdapter interface
    web/                   # local chat UI + adapter
    telegram/              # Telegram Bot API adapter
  runtime/
    agent.ts               # main agent loop
    workspace.ts           # load AGENTS/SOUL/TOOLS
    providers/             # openai + ollama
    tools.ts               # built-in tools + policy
  skills/
    loader.ts              # discover + parse SKILL.md
    registry.ts            # install/enable/disable
    permissions.ts         # check before run
    self-improve.ts        # proposal generation
  memory/
    store.ts               # SQLite memories
  scheduler/
    cron.ts                # job runner
  subagents/
    orchestrator.ts        # spawn / track / collect
  sandbox/
    docker.ts              # container exec backend
    types.ts
  db/
    schema.ts              # SQLite schema
    client.ts
```

---

## Build / run order (implemented)

1. Gateway  
2. One channel adapter (Web Chat)  
3. Agent runtime + workspace files  
4. Skill loader with permissions  
5. Scheduler  
6. Memory  
7. Sub-agents  
8. Self-improvement loop  

Telegram adapter is present as a second pluggable channel (config-gated); v1 demo path is Web Chat end-to-end.

---

## Stretch (scaffolded, gated)

- **Payments tool** — `tools.payments.enabled: false` by default; double confirmation required.
- **Browser automation** — Playwright inside sandbox; permission `browser: use` required.
