"use client";

import { useCallback, useEffect, useState } from "react";

type Entry = {
  id: string;
  kind: string;
  detail_json: string;
  created_at: number;
  session_id: string | null;
};

export default function AuditPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/audit?limit=50");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setError(null);
    setEntries(data.entries ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="panel">
      <h1>Audit</h1>
      <p>Tool calls, skill executions, memory writes, auth events.</p>
      {error && (
        <p style={{ color: "var(--danger)", marginTop: "1rem" }}>{error}</p>
      )}
      <div
        className="mono"
        style={{
          marginTop: "1.25rem",
          display: "grid",
          gap: "0.5rem",
          fontSize: "0.8rem",
        }}
      >
        {entries.map((e) => (
          <div
            key={e.id}
            style={{
              border: "1px solid var(--line)",
              background: "var(--bg1)",
              padding: "0.75rem 1rem",
            }}
          >
            <div style={{ color: "var(--muted)" }}>
              {new Date(e.created_at).toISOString()} · {e.kind}
            </div>
            <div style={{ marginTop: "0.35rem", wordBreak: "break-word" }}>
              {e.detail_json}
            </div>
          </div>
        ))}
        {entries.length === 0 && !error && (
          <p style={{ color: "var(--muted)" }}>No audit entries yet.</p>
        )}
      </div>
    </div>
  );
}
