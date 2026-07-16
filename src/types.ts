export type PermissionLevel = "none" | "read" | "write" | "use" | "full";

export type SkillPermissions = {
  filesystem: PermissionLevel;
  network: PermissionLevel;
  shell: PermissionLevel;
  browser: PermissionLevel;
  credentials: PermissionLevel;
  payments?: PermissionLevel;
};

export type SessionType = "primary" | "subagent" | "scheduled" | "channel_guest";

export type InboundMessage = {
  channelId: string;
  userId: string;
  text: string;
  raw?: unknown;
  timestamp: number;
};

export type OutboundMessage = {
  channelId: string;
  userId: string;
  text: string;
  sessionId?: string;
};

export type GatewayEnvelope = {
  type: string;
  id: string;
  sessionId?: string;
  payload: Record<string, unknown>;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  toolCallId?: string;
};

export type ToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type ProviderChatRequest = {
  model: string;
  messages: ChatMessage[];
  tools?: Array<{
    type: "function";
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  }>;
};

export type ProviderChatResponse = {
  content: string | null;
  toolCalls: ToolCall[];
  raw?: unknown;
};
