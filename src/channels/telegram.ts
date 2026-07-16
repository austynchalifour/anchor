import type { ChannelAdapter } from "./types.js";
import type { InboundMessage, OutboundMessage } from "../types.js";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";

/**
 * Telegram adapter — pluggable channel that only normalizes messages.
 * Enabled via config; uses Bot API long-polling when a token is present.
 */
export class TelegramChannelAdapter implements ChannelAdapter {
  readonly id = "telegram";
  private timer: NodeJS.Timeout | null = null;
  private offset = 0;
  private inboundHandler?: (msg: InboundMessage) => void;
  private token: string | null = null;
  private allowed: Set<string>;

  constructor(
    private config: MiloConfig,
    private audit: AuditLog,
  ) {
    this.allowed = new Set(
      (config.channels.telegram.allowedUserIds ?? []).map(String),
    );
  }

  onInbound(handler: (msg: InboundMessage) => void): void {
    this.inboundHandler = handler;
  }

  async start(): Promise<void> {
    if (!this.config.channels.telegram.enabled) return;
    const envName = this.config.channels.telegram.tokenEnv;
    this.token = process.env[envName] ?? null;
    if (!this.token) {
      this.audit.write("telegram.skipped", {
        reason: `missing env ${envName}`,
      });
      return;
    }
    this.audit.write("telegram.started", {});
    this.poll();
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  async send(msg: OutboundMessage): Promise<void> {
    if (!this.token) return;
    await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: msg.userId,
        text: msg.text.slice(0, 4000),
      }),
    });
  }

  private poll(): void {
    const run = async () => {
      if (!this.token) return;
      try {
        const url = new URL(
          `https://api.telegram.org/bot${this.token}/getUpdates`,
        );
        url.searchParams.set("timeout", "25");
        url.searchParams.set("offset", String(this.offset));
        const res = await fetch(url);
        const data = (await res.json()) as {
          ok: boolean;
          result?: Array<{
            update_id: number;
            message?: {
              text?: string;
              from?: { id: number };
              chat?: { id: number };
            };
          }>;
        };
        if (data.ok && data.result) {
          for (const update of data.result) {
            this.offset = update.update_id + 1;
            const text = update.message?.text;
            const fromId = update.message?.from?.id;
            if (!text || fromId == null) continue;
            const userId = String(fromId);
            if (this.allowed.size > 0 && !this.allowed.has(userId)) {
              this.audit.write("telegram.denied_user", { userId });
              continue;
            }
            this.inboundHandler?.({
              channelId: "telegram",
              userId,
              text,
              raw: update,
              timestamp: Date.now(),
            });
          }
        }
      } catch (err) {
        this.audit.write("telegram.poll_error", {
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        this.timer = setTimeout(run, 500);
      }
    };
    void run();
  }
}
