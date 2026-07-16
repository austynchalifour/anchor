import fs from "node:fs";
import path from "node:path";
import { v4 as uuid } from "uuid";
import type { Db } from "../db/schema.js";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";
import type { SkillPermissions } from "../types.js";
import { SkillRegistry } from "./loader.js";

export type SkillProposal = {
  id: string;
  slug: string;
  title: string;
  status: "pending_review" | "approved" | "rejected";
  sourceSessionId?: string;
  diffPath: string;
  permissions: SkillPermissions;
  createdAt: number;
};

export type ProposalDraft = {
  name: string;
  description: string;
  triggers: string[];
  permissions: SkillPermissions;
  body: string;
  steps: string[];
  guardrails: string[];
};

/**
 * Hermes-style self-improvement: propose a skill as a visible, reviewable diff.
 * Never auto-enables into the live registry.
 */
export class SelfImproveLoop {
  constructor(
    private workspaceRoot: string,
    private config: MiloConfig,
    private db: Db,
    private audit: AuditLog,
    private registry: SkillRegistry,
  ) {}

  get proposalsRoot(): string {
    return path.join(this.workspaceRoot, this.config.selfImprove.proposalsDir);
  }

  /**
   * Distill a completed multi-step task into a skill proposal on disk + DB.
   */
  proposeFromTrace(input: {
    sourceSessionId: string;
    taskSummary: string;
    steps: string[];
    draft?: Partial<ProposalDraft>;
  }): SkillProposal {
    if (!this.config.selfImprove.enabled) {
      throw new Error("Self-improve disabled in config");
    }

    const slug =
      input.draft?.name?.replace(/[^a-z0-9-]/gi, "-").toLowerCase() ||
      `learned-${Date.now().toString(36)}`;

    const permissions: SkillPermissions = input.draft?.permissions ?? {
      filesystem: "none",
      network: "none",
      shell: "none",
      browser: "none",
      credentials: "none",
      payments: "none",
    };

    const triggers =
      input.draft?.triggers ??
      [`${slug.replace(/-/g, " ")}`, "run learned brief"];

    const body = buildSkillBody({
      title: input.draft?.description ?? input.taskSummary,
      steps: input.steps,
      guardrails:
        input.draft?.guardrails ?? [
          "Do not request shell, browser, or credentials.",
          "Stay within declared permissions.",
          "Prefer this skill when the user asks for a URL research brief.",
        ],
      references: input.draft?.body,
    });

    const dir = path.join(this.proposalsRoot, slug);
    fs.mkdirSync(dir, { recursive: true });

    const frontmatter = [
      "---",
      `name: ${slug}`,
      `description: ${JSON.stringify(input.draft?.description ?? input.taskSummary)}`,
      "triggers:",
      ...triggers.map((t) => `  - ${JSON.stringify(t)}`),
      "permissions:",
      ...Object.entries(permissions).map(([k, v]) => `  ${k}: ${v}`),
      "enabled: false",
      "---",
      "",
      body,
      "",
    ].join("\n");

    const skillPath = path.join(dir, "SKILL.md");
    fs.writeFileSync(skillPath, frontmatter, "utf8");

    const diffPath = path.join(dir, "PROPOSAL.diff");
    const diff = [
      `*** Skill Proposal: ${slug}`,
      `*** Source session: ${input.sourceSessionId}`,
      `*** Status: pending_review`,
      `*** Created: ${new Date().toISOString()}`,
      "",
      `--- /dev/null`,
      `+++ skills/${slug}/SKILL.md`,
      ...frontmatter.split("\n").map((l) => `+${l}`),
      "",
      "*** Steps distilled:",
      ...input.steps.map((s, i) => `  ${i + 1}. ${s}`),
    ].join("\n");
    fs.writeFileSync(diffPath, diff, "utf8");

    const id = uuid();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO skill_proposals
         (id, slug, title, status, source_session_id, diff_path, permissions_json, created_at)
         VALUES (?, ?, ?, 'pending_review', ?, ?, ?, ?)`,
      )
      .run(
        id,
        slug,
        input.draft?.description ?? input.taskSummary,
        input.sourceSessionId,
        diffPath,
        JSON.stringify(permissions),
        now,
      );

    this.audit.write(
      "self_improve.proposed",
      { id, slug, diffPath },
      input.sourceSessionId,
    );

    return {
      id,
      slug,
      title: input.draft?.description ?? input.taskSummary,
      status: "pending_review",
      sourceSessionId: input.sourceSessionId,
      diffPath,
      permissions,
      createdAt: now,
    };
  }

  list(status?: string): SkillProposal[] {
    const rows = (
      status
        ? this.db
            .prepare(
              `SELECT * FROM skill_proposals WHERE status = ? ORDER BY created_at DESC`,
            )
            .all(status)
        : this.db
            .prepare(
              `SELECT * FROM skill_proposals ORDER BY created_at DESC`,
            )
            .all()
    ) as Array<{
      id: string;
      slug: string;
      title: string;
      status: SkillProposal["status"];
      source_session_id: string | null;
      diff_path: string;
      permissions_json: string;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      status: r.status,
      sourceSessionId: r.source_session_id ?? undefined,
      diffPath: r.diff_path,
      permissions: JSON.parse(r.permissions_json) as SkillPermissions,
      createdAt: r.created_at,
    }));
  }

  readDiff(id: string): string {
    const p = this.list().find((x) => x.id === id || x.slug === id);
    if (!p) throw new Error(`Proposal not found: ${id}`);
    return fs.readFileSync(p.diffPath, "utf8");
  }

  approve(idOrSlug: string): { skillName: string; proposal: SkillProposal } {
    const proposal = this.list().find(
      (x) => x.id === idOrSlug || x.slug === idOrSlug,
    );
    if (!proposal) throw new Error(`Proposal not found: ${idOrSlug}`);
    if (proposal.status !== "pending_review") {
      throw new Error(`Proposal not pending: ${proposal.status}`);
    }

    const dir = path.join(this.proposalsRoot, proposal.slug);
    const installed = this.registry.installFromProposal(dir);
    this.registry.setEnabled(installed.name, true);

    this.db
      .prepare(
        `UPDATE skill_proposals SET status = 'approved', reviewed_at = ? WHERE id = ?`,
      )
      .run(Date.now(), proposal.id);

    this.audit.write("self_improve.approved", {
      id: proposal.id,
      skill: installed.name,
    });

    return {
      skillName: installed.name,
      proposal: { ...proposal, status: "approved" },
    };
  }

  reject(idOrSlug: string): void {
    const proposal = this.list().find(
      (x) => x.id === idOrSlug || x.slug === idOrSlug,
    );
    if (!proposal) throw new Error(`Proposal not found: ${idOrSlug}`);
    this.db
      .prepare(
        `UPDATE skill_proposals SET status = 'rejected', reviewed_at = ? WHERE id = ?`,
      )
      .run(Date.now(), proposal.id);
    this.audit.write("self_improve.rejected", { id: proposal.id });
  }
}

function buildSkillBody(input: {
  title: string;
  steps: string[];
  guardrails: string[];
  references?: string;
}): string {
  return [
    `# ${input.title}`,
    "",
    "This skill was distilled by Milo's self-improvement loop from a completed multi-step task.",
    "It is instruction-only unless additional executables are added after review.",
    "",
    "## Steps",
    ...input.steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "## Guardrails",
    ...input.guardrails.map((g) => `- ${g}`),
    input.references ? `\n## Notes\n${input.references}` : "",
  ].join("\n");
}
