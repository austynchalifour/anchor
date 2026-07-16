import fs from "node:fs";
import path from "node:path";
import { loadConfig, resolveWorkspace, type MiloConfig } from "./config.js";
import { openDb, type Db } from "./db/schema.js";
import { AuditLog } from "./gateway/audit.js";
import { SessionStore } from "./gateway/sessions.js";
import { GatewayServer } from "./gateway/server.js";
import { WebChannelAdapter } from "./channels/web.js";
import { TelegramChannelAdapter } from "./channels/telegram.js";
import { SkillRegistry } from "./skills/loader.js";
import { SelfImproveLoop } from "./skills/self-improve.js";
import { MemoryStore } from "./memory/store.js";
import { SandboxBackend } from "./sandbox/docker.js";
import { Scheduler } from "./scheduler/cron.js";
import { SubAgentOrchestrator } from "./subagents/orchestrator.js";
import { AgentRuntime } from "./runtime/agent.js";
import type { ChannelAdapter } from "./channels/types.js";
import type { InboundMessage } from "./types.js";

function safeMkdir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return;
    if (fs.existsSync(dir)) return;
    // Read-only deploy FS: OK if the directory already shipped with the bundle
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      if (!fs.existsSync(dir)) {
        throw err;
      }
      return;
    }
    throw err;
  }
}

export type MiloApp = {
  config: MiloConfig;
  db: Db;
  gateway: GatewayServer;
  runtime: AgentRuntime;
  skills: SkillRegistry;
  selfImprove: SelfImproveLoop;
  memory: MemoryStore;
  sessions: SessionStore;
  audit: AuditLog;
  subagents: SubAgentOrchestrator;
  scheduler: Scheduler;
  channels: ChannelAdapter[];
  stop: () => Promise<void>;
};

export async function createApp(
  configPath = "config.yaml",
  opts?: { mockModel?: boolean },
): Promise<MiloApp> {
  const config = loadConfig(configPath);
  const workspace = resolveWorkspace(config);
  safeMkdir(workspace);
  safeMkdir(path.join(workspace, "skills"));
  safeMkdir(path.dirname(path.resolve(config.memory.dbPath)));

  const db = openDb(config.memory.dbPath);
  const audit = new AuditLog(db, config.security.audit.enabled);
  const sessions = new SessionStore(db);
  const memory = new MemoryStore(db, config, audit);
  const sandbox = new SandboxBackend(config, audit);
  const skills = new SkillRegistry(workspace, config, audit);
  skills.reload();
  const selfImprove = new SelfImproveLoop(
    workspace,
    config,
    db,
    audit,
    skills,
  );

  let subagents!: SubAgentOrchestrator;
  const runtime = new AgentRuntime(
    config,
    sessions,
    audit,
    skills,
    memory,
    sandbox,
    selfImprove,
    () => subagents,
  );
  if (opts?.mockModel || process.env.MILO_MOCK_MODEL === "1") {
    runtime.useMockProvider();
  }

  subagents = new SubAgentOrchestrator(sessions, audit, async (input) => {
    sessions.appendMessage(input.sessionId, "user", input.goal);
    return `Sub-agent completed goal with tools [${input.allowlist.join(", ") || "none"}]: ${input.goal}`;
  });

  const handleInbound = async (
    msg: InboundMessage,
    sessionIdHint?: string,
  ) => {
    const result = await runtime.handleInbound(msg, sessionIdHint);
    return { sessionId: result.sessionId, reply: result.reply };
  };

  const gateway = new GatewayServer(config, audit, {
    onInbound: handleInbound,
    onControl: async (type, payload) => {
      switch (type) {
        case "session.list":
          return { sessions: sessions.list(100) };
        case "session.tree":
          return { tree: subagents.tree() };
        case "skills.list":
          return {
            skills: skills.list().map((s) => ({
              name: s.name,
              description: s.description,
              enabled: s.enabled,
              permissions: s.permissions,
            })),
          };
        case "skills.reload":
          skills.reload();
          return { ok: true };
        case "memory.list":
          return {
            memories: memory.list(String(payload.userId ?? "local")),
          };
        case "memory.delete":
          return {
            ok: memory.delete(
              String(payload.id),
              String(payload.userId ?? "local"),
            ),
          };
        case "audit.recent":
          return { entries: audit.recent(Number(payload.limit ?? 50)) };
        case "proposals.list":
          return { proposals: selfImprove.list() };
        case "proposals.diff":
          return {
            diff: selfImprove.readDiff(String(payload.id ?? "")),
          };
        default:
          return { error: `unknown control type: ${type}` };
      }
    },
  });

  const channels: ChannelAdapter[] = [];

  if (config.channels.web.enabled) {
    const web = new WebChannelAdapter();
    web.setOutboundSink((msg) => gateway.broadcastOutbound(msg));
    channels.push(web);
  }

  if (config.channels.telegram.enabled) {
    const telegram = new TelegramChannelAdapter(config, audit);
    telegram.onInbound((msg) => {
      void handleInbound(msg).then((r) => {
        void telegram.send({
          channelId: "telegram",
          userId: msg.userId,
          text: r.reply,
          sessionId: r.sessionId,
        });
        gateway.broadcastOutbound({
          channelId: msg.channelId,
          userId: msg.userId,
          text: r.reply,
          sessionId: r.sessionId,
        });
      });
    });
    channels.push(telegram);
  }

  const scheduler = new Scheduler(
    config,
    db,
    audit,
    async (msg) => handleInbound(msg),
    (channelId, userId, text, sessionId) => {
      gateway.broadcastOutbound({ channelId, userId, text, sessionId });
    },
  );

  return {
    config,
    db,
    gateway,
    runtime,
    skills,
    selfImprove,
    memory,
    sessions,
    audit,
    subagents,
    scheduler,
    channels,
    stop: async () => {
      scheduler.stop();
      for (const ch of channels) await ch.stop();
      await gateway.stop();
      db.close();
    },
  };
}

export async function startApp(
  configPath = "config.yaml",
  opts?: { mockModel?: boolean },
): Promise<MiloApp> {
  const app = await createApp(configPath, opts);
  const { host, port } = await app.gateway.start();
  for (const ch of app.channels) await ch.start();
  app.scheduler.start();
  console.log(`Milo gateway listening on ws://${host}:${port}/ws`);
  console.log(`For the Next.js UI, run: npm run dev`);
  return app;
}
