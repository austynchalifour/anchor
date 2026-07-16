import type { InboundMessage, OutboundMessage } from "../types.js";

export type ChannelAdapter = {
  id: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(msg: OutboundMessage): Promise<void>;
  /** Optional: adapter pushes inbound via callback registered by gateway wiring */
  onInbound?: (handler: (msg: InboundMessage) => void) => void;
};
