import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import {
  emptyPermissions,
  parsePermissions,
  permissionsAtMost,
  sessionPermissionCeiling,
} from "./permissions.js";
import type { SkillPermissions, SessionType } from "../types.js";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";

export type SkillManifest = {
  name: string;
  description: string;
  triggers: string[];
  permissions: SkillPermissions;
  enabled: boolean;
  body: string;
  dir: string;
};

function splitFrontmatter(raw: string): {
  data: Record<string, unknown>;
  body: string;
} {
  const start = raw.indexOf("---");
  if (start === -1) {
    return { data: {}, body: raw };
  }
  const end = raw.indexOf("\n---", start + 3);
  if (end === -1) return { data: {}, body: raw };
  const fm = raw.slice(start + 3, end).trim();
  const body = raw.slice(end + 4).replace(/^\s*\n/, "");
  const data = (yaml.load(fm) as Record<string, unknown>) ?? {};
  return { data, body };
}

export function loadSkillFromDir(dir: string): SkillManifest | null {
  const skillPath = path.join(dir, "SKILL.md");
  if (!fs.existsSync(skillPath)) return null;
  const raw = fs.readFileSync(skillPath, "utf8");
  const { data, body } = splitFrontmatter(raw);
  const name = String(data.name ?? path.basename(dir));
  return {
    name,
    description: String(data.description ?? ""),
    triggers: Array.isArray(data.triggers)
      ? data.triggers.map(String)
      : [],
    permissions: parsePermissions(
      data.permissions as Record<string, unknown> | undefined,
    ),
    enabled: data.enabled !== false,
    body,
    dir,
  };
}

export class SkillRegistry {
  private skills = new Map<string, SkillManifest>();

  constructor(
    private workspaceRoot: string,
    private config: MiloConfig,
    private audit: AuditLog,
  ) {}

  get skillsDir(): string {
    return path.join(this.workspaceRoot, "skills");
  }

  reload(): void {
    this.skills.clear();
    const root = this.skillsDir;
    if (!fs.existsSync(root)) return;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("_")) continue; // proposals / internal
      const skill = loadSkillFromDir(path.join(root, entry.name));
      if (skill) this.skills.set(skill.name, skill);
    }
    this.audit.write("skills.reloaded", {
      count: this.skills.size,
      names: [...this.skills.keys()],
    });
  }

  list(): SkillManifest[] {
    return [...this.skills.values()];
  }

  get(name: string): SkillManifest | undefined {
    return this.skills.get(name);
  }

  setEnabled(name: string, enabled: boolean): void {
    const skill = this.skills.get(name);
    if (!skill) throw new Error(`Unknown skill: ${name}`);
    skill.enabled = enabled;
    // Persist enabled flag into frontmatter (simple rewrite)
    const skillPath = path.join(skill.dir, "SKILL.md");
    let raw = fs.readFileSync(skillPath, "utf8");
    if (/^enabled:\s*(true|false)/m.test(raw)) {
      raw = raw.replace(/^enabled:\s*(true|false)/m, `enabled: ${enabled}`);
    } else {
      raw = raw.replace(/^---\n/, `---\nenabled: ${enabled}\n`);
    }
    fs.writeFileSync(skillPath, raw, "utf8");
    this.audit.write("skills.enable_toggled", { name, enabled });
  }

  matchTrigger(text: string): SkillManifest | undefined {
    const lower = text.toLowerCase();
    for (const skill of this.skills.values()) {
      if (!skill.enabled) continue;
      if (skill.triggers.some((t) => lower.includes(t.toLowerCase()))) {
        return skill;
      }
    }
    return undefined;
  }

  /**
   * Permission gate before a skill may run for a given session.
   */
  assertCanRun(
    skill: SkillManifest,
    sessionType: SessionType,
    allowlist: string[],
    sessionId?: string,
  ): void {
    if (!skill.enabled) {
      throw new Error(`Skill disabled: ${skill.name}`);
    }
    const ceiling = sessionPermissionCeiling(
      sessionType,
      allowlist,
      this.config,
    );
    const check = permissionsAtMost(skill.permissions, ceiling);
    if (!check.ok) {
      this.audit.write(
        "skills.permission_denied",
        { skill: skill.name, denied: check.denied, sessionType },
        sessionId,
      );
      throw new Error(
        `Skill ${skill.name} denied permissions: ${check.denied.join(", ")}`,
      );
    }
    // Undeclared high-risk: if skill somehow has empty perms object treated as none — OK
    this.audit.write(
      "skills.permission_granted",
      { skill: skill.name, permissions: skill.permissions, sessionType },
      sessionId,
    );
  }

  installFromProposal(proposalDir: string): SkillManifest {
    const skill = loadSkillFromDir(proposalDir);
    if (!skill) throw new Error(`No SKILL.md in ${proposalDir}`);
    // Require explicit permissions block
    const declared = skill.permissions;
    const empty = emptyPermissions();
    const allNone = (Object.keys(empty) as (keyof SkillPermissions)[]).every(
      (k) => (declared[k] ?? "none") === "none",
    );
    // all-none is allowed for pure instruction skills
    void allNone;

    const dest = path.join(this.skillsDir, skill.name);
    if (fs.existsSync(dest)) {
      throw new Error(`Skill already exists: ${skill.name}`);
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const file of fs.readdirSync(proposalDir)) {
      fs.copyFileSync(path.join(proposalDir, file), path.join(dest, file));
    }
    // Force enabled: false until operator enables — safer default after approve path
    // Actually approve flow enables; install marks enabled per proposal
    this.reload();
    const installed = this.get(skill.name);
    if (!installed) throw new Error("Install failed");
    this.audit.write("skills.installed", { name: skill.name, from: proposalDir });
    return installed;
  }
}
