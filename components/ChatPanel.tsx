"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type ChatMsg = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
};

export function ChatPanel() {
  const [status, setStatus] = useState("connecting…");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus(`connected · ${location.host}`);
      ws.send(
        JSON.stringify({
          type: "channel.register",
          id: crypto.randomUUID(),
          payload: { channelId: "web" },
        }),
      );
    };
    ws.onclose = () => setStatus("disconnected");
    ws.onerror = () => setStatus("connection error");
    ws.onmessage = (ev) => {
      try {
        const env = JSON.parse(ev.data as string) as {
          type: string;
          sessionId?: string;
          payload: Record<string, unknown>;
        };
        if (env.type === "message.outbound") {
          if (env.sessionId) setSessionId(env.sessionId);
          setMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              text: String(env.payload.text ?? ""),
            },
          ]);
          setBusy(false);
        }
        if (env.type === "error") {
          setMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "system",
              text: String(env.payload.message ?? "error"),
            },
          ]);
          setBusy(false);
        }
      } catch {
        // ignore malformed
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", text },
    ]);
    setInput("");
    setBusy(true);
    ws.send(
      JSON.stringify({
        type: "message.inbound",
        id: crypto.randomUUID(),
        sessionId,
        payload: {
          channelId: "web",
          userId: "local",
          text,
          timestamp: Date.now(),
        },
      }),
    );
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        height: "100vh",
      }}
    >
      <header className="panel" style={{ borderBottom: "1px solid var(--line)" }}>
        <h1>Milo</h1>
        <p>
          Chat · <span className="mono">{status}</span>
        </p>
      </header>

      <div
        ref={logRef}
        className="mono"
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "1.25rem 1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
          fontSize: "0.9rem",
        }}
      >
        {messages.length === 0 && (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            Send a message to talk to the agent. Skills, memory, and audit live
            in the sidebar.
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              alignSelf:
                m.role === "user"
                  ? "flex-end"
                  : m.role === "system"
                    ? "center"
                    : "flex-start",
              maxWidth: "42rem",
              padding: "0.75rem 1rem",
              border: "1px solid var(--line)",
              background: "var(--bg1)",
              borderColor:
                m.role === "assistant"
                  ? "#3d9b7a55"
                  : m.role === "user"
                    ? "#3a4a3f"
                    : "var(--line)",
              whiteSpace: "pre-wrap",
              lineHeight: 1.45,
              color: m.role === "system" ? "var(--warn)" : "var(--ink)",
            }}
          >
            <span
              style={{
                display: "block",
                fontSize: "0.7rem",
                color: "var(--muted)",
                marginBottom: "0.35rem",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              {m.role}
            </span>
            {m.text}
          </div>
        ))}
      </div>

      <form
        onSubmit={onSubmit}
        style={{
          display: "flex",
          gap: "0.5rem",
          padding: "1rem 1.5rem 1.25rem",
          borderTop: "1px solid var(--line)",
          background: "#0c1015cc",
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Milo…"
          autoComplete="off"
          disabled={busy}
          style={{
            flex: 1,
            padding: "0.85rem 1rem",
            border: "1px solid var(--line)",
            background: "var(--bg1)",
            color: "var(--ink)",
            outline: "none",
          }}
        />
        <button
          type="submit"
          disabled={busy}
          style={{
            padding: "0.85rem 1.25rem",
            border: "none",
            background: "var(--accent)",
            color: "var(--accent-ink)",
            fontWeight: 700,
            opacity: busy ? 0.7 : 1,
          }}
        >
          Send
        </button>
      </form>
    </div>
  );
}
