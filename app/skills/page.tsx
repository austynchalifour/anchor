"use client";

import { useCallback, useEffect, useState } from "react";

type Skill = {
  name: string;
  description: string;
  enabled: boolean;
  permissions: Record<string, string>;
  triggers: string[];
};

export default function SkillsPage() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/skills");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setError(null);
    setSkills(data.skills ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(name: string, enabled: boolean) {
    await fetch("/api/skills", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, enabled }),
    });
    await load();
  }

  return (
    <div className="panel">
      <h1>Skills</h1>
      <p>Installed skills with manifest permissions (supply-chain gated).</p>
      {error && (
        <p style={{ color: "var(--danger)", marginTop: "1rem" }}>{error}</p>
      )}
      <div style={{ marginTop: "1.25rem", display: "grid", gap: "0.75rem" }}>
        {skills.map((s) => (
          <div
            key={s.name}
            style={{
              border: "1px solid var(--line)",
              background: "var(--bg1)",
              padding: "1rem",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "1rem",
                alignItems: "baseline",
              }}
            >
              <strong className="mono">{s.name}</strong>
              <button
                type="button"
                onClick={() => void toggle(s.name, !s.enabled)}
                style={{
                  border: "1px solid var(--line)",
                  background: s.enabled ? "var(--accent)" : "transparent",
                  color: s.enabled ? "var(--accent-ink)" : "var(--muted)",
                  padding: "0.35rem 0.7rem",
                  fontWeight: 600,
                }}
              >
                {s.enabled ? "Enabled" : "Disabled"}
              </button>
            </div>
            <p style={{ margin: "0.5rem 0 0", color: "var(--muted)" }}>
              {s.description || "No description"}
            </p>
            <p className="mono" style={{ margin: "0.5rem 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
              perms {JSON.stringify(s.permissions)}
            </p>
          </div>
        ))}
        {skills.length === 0 && !error && (
          <p style={{ color: "var(--muted)" }}>No skills installed.</p>
        )}
      </div>
    </div>
  );
}
