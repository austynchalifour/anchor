"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";

type Proposal = {
  id: string;
  slug: string;
  title: string;
  status: string;
  diffPath: string;
  createdAt: number;
};

export default function ProposalsPage() {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/proposals");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setError(null);
    setProposals(data.proposals ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: "approve" | "reject") {
    const res = await fetch("/api/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Action failed");
      return;
    }
    setDiff(null);
    await load();
  }

  async function showDiff(id: string) {
    const res = await fetch(`/api/proposals/diff?id=${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load diff");
      return;
    }
    setDiff(data.diff ?? "");
  }

  return (
    <div className="panel">
      <h1>Proposals</h1>
      <p>
        Self-improvement skill drafts — reviewable diffs, never auto-enabled.
      </p>
      {error && (
        <p style={{ color: "var(--danger)", marginTop: "1rem" }}>{error}</p>
      )}
      <div style={{ marginTop: "1.25rem", display: "grid", gap: "0.75rem" }}>
        {proposals.map((p) => (
          <div
            key={p.id}
            style={{
              border: "1px solid var(--line)",
              background: "var(--bg1)",
              padding: "1rem",
            }}
          >
            <div className="mono" style={{ fontWeight: 600 }}>
              {p.slug}{" "}
              <span style={{ color: "var(--muted)", fontWeight: 400 }}>
                ({p.status})
              </span>
            </div>
            <p style={{ margin: "0.4rem 0 0", color: "var(--muted)" }}>
              {p.title}
            </p>
            <div
              style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}
            >
              <button
                type="button"
                onClick={() => void showDiff(p.id)}
                style={btnStyle}
              >
                View diff
              </button>
              {p.status === "pending_review" && (
                <>
                  <button
                    type="button"
                    onClick={() => void act(p.id, "approve")}
                    style={{
                      ...btnStyle,
                      background: "var(--accent)",
                      color: "var(--accent-ink)",
                      border: "none",
                    }}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void act(p.id, "reject")}
                    style={{ ...btnStyle, color: "var(--danger)" }}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {proposals.length === 0 && !error && (
          <p style={{ color: "var(--muted)" }}>
            No proposals yet. Run a novel multi-step task or{" "}
            <code className="mono">npm run demo:self-improve</code>.
          </p>
        )}
      </div>
      {diff && (
        <pre
          className="mono"
          style={{
            marginTop: "1.25rem",
            padding: "1rem",
            border: "1px solid var(--line)",
            background: "var(--bg2)",
            overflow: "auto",
            fontSize: "0.8rem",
            whiteSpace: "pre-wrap",
          }}
        >
          {diff}
        </pre>
      )}
    </div>
  );
}

const btnStyle: CSSProperties = {
  border: "1px solid var(--line)",
  background: "transparent",
  color: "var(--ink)",
  padding: "0.4rem 0.75rem",
};
