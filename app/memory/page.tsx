"use client";

import { useCallback, useEffect, useState } from "react";

type Memory = {
  id: string;
  key: string;
  value: string;
  createdAt: number;
};

export default function MemoryPage() {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/memory?user=local");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setError(null);
    setMemories(data.memories ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    await fetch(`/api/memory?id=${encodeURIComponent(id)}&user=local`, {
      method: "DELETE",
    });
    await load();
  }

  return (
    <div className="panel">
      <h1>Memory</h1>
      <p>Selective long-term memory (not a full transcript dump).</p>
      {error && (
        <p style={{ color: "var(--danger)", marginTop: "1rem" }}>{error}</p>
      )}
      <div style={{ marginTop: "1.25rem", display: "grid", gap: "0.75rem" }}>
        {memories.map((m) => (
          <div
            key={m.id}
            style={{
              border: "1px solid var(--line)",
              background: "var(--bg1)",
              padding: "1rem",
              display: "flex",
              justifyContent: "space-between",
              gap: "1rem",
            }}
          >
            <div>
              <div className="mono" style={{ fontWeight: 600 }}>
                {m.key}
              </div>
              <p style={{ margin: "0.4rem 0 0", color: "var(--muted)" }}>
                {m.value}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void remove(m.id)}
              style={{
                border: "1px solid var(--line)",
                background: "transparent",
                color: "var(--danger)",
                padding: "0.35rem 0.7rem",
                height: "fit-content",
              }}
            >
              Delete
            </button>
          </div>
        ))}
        {memories.length === 0 && !error && (
          <p style={{ color: "var(--muted)" }}>No memories stored.</p>
        )}
      </div>
    </div>
  );
}
