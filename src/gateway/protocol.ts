import type { GatewayEnvelope } from "../types.js";

export function envelope(
  type: string,
  payload: Record<string, unknown>,
  sessionId?: string,
  id?: string,
): GatewayEnvelope {
  return {
    type,
    id: id ?? crypto.randomUUID(),
    sessionId,
    payload,
  };
}

export function parseEnvelope(data: string): GatewayEnvelope | null {
  try {
    const obj = JSON.parse(data) as GatewayEnvelope;
    if (!obj || typeof obj.type !== "string" || typeof obj.id !== "string") {
      return null;
    }
    return obj;
  } catch {
    return null;
  }
}
