import http from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "./audit.js";
import { envelope, parseEnvelope } from "./protocol.js";
import type { InboundMessage, OutboundMessage } from "../types.js";

export type GatewayHandlers = {
  onInbound: (msg: InboundMessage, sessionIdHint?: string) => Promise<{
    sessionId: string;
    reply: string;
  }>;
  onControl: (
    type: string,
    payload: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
};

type ClientMeta = {
  authed: boolean;
  channelId?: string;
};

export class GatewayServer {
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private ownsHttpServer = false;
  private clients = new Map<WebSocket, ClientMeta>();
  private channelSockets = new Map<string, Set<WebSocket>>();

  constructor(
    private config: MiloConfig,
    private audit: AuditLog,
    private handlers: GatewayHandlers,
  ) {}

  /**
   * Prepare a path-scoped WebSocket server for use with a shared HTTP server
   * (Next.js custom server). Caller must route `/ws` upgrades via handleUpgrade().
   */
  attach(server: http.Server): void {
    this.httpServer = server;
    this.ownsHttpServer = false;
    this.wss = new WebSocketServer({ noServer: true });
    this.wireConnections();
    this.audit.write("gateway.attached", {
      path: "/ws",
      bind: this.config.gateway.bind,
    });
  }

  handleUpgrade(
    req: http.IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void {
    if (!this.wss) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss!.emit("connection", ws, req);
    });
  }

  /** Standalone gateway (CLI) — owns its own HTTP server. */
  async start(): Promise<{ host: string; port: number }> {
    const host = this.config.gateway.bind;
    const port = this.config.gateway.port;

    this.httpServer = http.createServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, service: "milo-gateway" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(
        "Milo gateway (WebSocket at /ws). Start the Next.js UI with: npm run dev\n",
      );
    });
    this.ownsHttpServer = true;
    this.wss = new WebSocketServer({ server: this.httpServer, path: "/ws" });
    this.wireConnections();

    await new Promise<void>((resolve) => {
      this.httpServer!.listen(port, host, () => resolve());
    });

    this.audit.write("gateway.started", { host, port });
    return { host, port };
  }

  async stop(): Promise<void> {
    for (const ws of this.clients.keys()) ws.close();
    this.clients.clear();
    await new Promise<void>((resolve) => {
      this.wss?.close(() => resolve());
    });
    this.wss = null;
    if (this.ownsHttpServer && this.httpServer) {
      await new Promise<void>((resolve, reject) => {
        this.httpServer?.close((err) => (err ? reject(err) : resolve()));
      });
    }
    this.httpServer = null;
  }

  broadcastOutbound(msg: OutboundMessage): void {
    const env = envelope(
      "message.outbound",
      { ...msg },
      msg.sessionId,
    );
    const raw = JSON.stringify(env);
    const set = this.channelSockets.get(msg.channelId);
    if (set) {
      for (const ws of set) {
        if (ws.readyState === WebSocket.OPEN) ws.send(raw);
      }
    }
    if (msg.channelId !== "web") {
      const web = this.channelSockets.get("web");
      if (web) {
        for (const ws of web) {
          if (ws.readyState === WebSocket.OPEN) ws.send(raw);
        }
      }
    }
  }

  private wireConnections(): void {
    if (!this.wss) return;
    const host = this.config.gateway.bind;

    this.wss.on("connection", (ws, req) => {
      const meta: ClientMeta = { authed: !this.config.gateway.remote.enabled };
      this.clients.set(ws, meta);

      if (this.config.gateway.remote.enabled) {
        const url = new URL(req.url ?? "", `http://${host}`);
        const token =
          url.searchParams.get("token") ??
          req.headers["x-milo-token"]?.toString();
        if (token !== this.config.gateway.remote.token) {
          this.audit.write("auth.rejected", {
            remoteAddress: req.socket.remoteAddress,
          });
          ws.close(4401, "unauthorized");
          this.clients.delete(ws);
          return;
        }
        meta.authed = true;
        this.audit.write("auth.accepted", {
          remoteAddress: req.socket.remoteAddress,
        });
      }

      ws.send(
        JSON.stringify(
          envelope("system.hello", {
            service: "milo",
            version: "0.1.0",
            bind: host,
            remote: this.config.gateway.remote.enabled,
          }),
        ),
      );

      ws.on("message", (buf) => {
        void this.handleClientMessage(ws, buf.toString());
      });

      ws.on("close", () => {
        const m = this.clients.get(ws);
        if (m?.channelId) {
          this.channelSockets.get(m.channelId)?.delete(ws);
        }
        this.clients.delete(ws);
      });
    });
  }

  private async handleClientMessage(ws: WebSocket, data: string): Promise<void> {
    const meta = this.clients.get(ws);
    if (!meta?.authed) {
      ws.send(
        JSON.stringify(envelope("error", { message: "unauthorized" })),
      );
      return;
    }

    const env = parseEnvelope(data);
    if (!env) {
      ws.send(
        JSON.stringify(envelope("error", { message: "invalid envelope" })),
      );
      return;
    }

    try {
      if (env.type === "channel.register") {
        const channelId = String(env.payload.channelId ?? "web");
        meta.channelId = channelId;
        if (!this.channelSockets.has(channelId)) {
          this.channelSockets.set(channelId, new Set());
        }
        this.channelSockets.get(channelId)!.add(ws);
        ws.send(
          JSON.stringify(
            envelope("channel.registered", { channelId }, undefined, env.id),
          ),
        );
        return;
      }

      if (env.type === "message.inbound") {
        const msg: InboundMessage = {
          channelId: String(env.payload.channelId ?? meta.channelId ?? "web"),
          userId: String(env.payload.userId ?? "local"),
          text: String(env.payload.text ?? ""),
          raw: env.payload.raw,
          timestamp: Number(env.payload.timestamp ?? Date.now()),
        };
        const result = await this.handlers.onInbound(msg, env.sessionId);
        const outbound: OutboundMessage = {
          channelId: msg.channelId,
          userId: msg.userId,
          text: result.reply,
          sessionId: result.sessionId,
        };
        this.broadcastOutbound(outbound);
        ws.send(
          JSON.stringify(
            envelope(
              "message.ack",
              { sessionId: result.sessionId },
              result.sessionId,
              env.id,
            ),
          ),
        );
        return;
      }

      const result = await this.handlers.onControl(env.type, env.payload);
      ws.send(
        JSON.stringify(
          envelope(`${env.type}.result`, result, env.sessionId, env.id),
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.audit.write("gateway.error", { type: env.type, message });
      ws.send(
        JSON.stringify(
          envelope("error", { message, type: env.type }, env.sessionId, env.id),
        ),
      );
    }
  }
}
