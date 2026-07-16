import fs from "node:fs";
import path from "node:path";

export type WorkspaceFiles = {
  agents: string;
  soul: string;
  tools: string;
  root: string;
};

export function loadWorkspace(root: string): WorkspaceFiles {
  const read = (name: string) => {
    const p = path.join(root, name);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing workspace file: ${p}`);
    }
    return fs.readFileSync(p, "utf8");
  };
  return {
    root: path.resolve(root),
    agents: read("AGENTS.md"),
    soul: read("SOUL.md"),
    tools: read("TOOLS.md"),
  };
}

export function buildSystemPrompt(ws: WorkspaceFiles, extra?: string): string {
  return [
    "# SOUL",
    ws.soul.trim(),
    "",
    "# AGENTS",
    ws.agents.trim(),
    "",
    "# TOOLS POLICY",
    ws.tools.trim(),
    extra ? `\n# SESSION\n${extra.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
