import type { ChannelAdapter } from "./types.js";
import type { OutboundMessage } from "../types.js";

/**
 * Web chat is served by the Gateway HTTP/WS surface.
 * This adapter exists so the channel registry treats "web" like any other channel.
 */
export class WebChannelAdapter implements ChannelAdapter {
  readonly id = "web";
  private outboundHandler?: (msg: OutboundMessage) => void;

  setOutboundSink(handler: (msg: OutboundMessage) => void): void {
    this.outboundHandler = handler;
  }

  async start(): Promise<void> {
    // no-op — gateway hosts the UI
  }

  async stop(): Promise<void> {
    // no-op
  }

  async send(msg: OutboundMessage): Promise<void> {
    this.outboundHandler?.(msg);
  }
}
