import type { SessionStore } from "../gateway/sessions.js";
import type { AuditLog } from "../gateway/audit.js";
import type { SessionType } from "../types.js";

export type SubAgentRequest = {
  parentSessionId: string;
  goal: string;
  toolsAllowlist: string[];
  userId: string;
  channelId: string;
};

export type SubAgentHandle = {
  sessionId: string;
  goal: string;
  status: "running" | "completed" | "failed";
  result?: string;
};

/**
 * Contained sub-agents: short-lived child sessions with scoped allowlists.
 * Child allowlist is always intersected with parent (never a superset).
 */
export class SubAgentOrchestrator {
  private active = new Map<string, SubAgentHandle>();

  constructor(
    private sessions: SessionStore,
    private audit: AuditLog,
    private runChild: (input: {
      sessionId: string;
      goal: string;
      allowlist: string[];
    }) => Promise<string>,
  ) {}

  listForParent(parentSessionId: string): SubAgentHandle[] {
    return [...this.active.values()].filter((h) => {
      const s = this.sessions.get(h.sessionId);
      return s?.parentId === parentSessionId;
    });
  }

  tree(): Array<{
    parent: string;
    children: Array<{ id: string; status: string; goal: string }>;
  }> {
    const parents = this.sessions.list(200).filter((s) => !s.parentId);
    return parents.map((p) => ({
      parent: p.id,
      children: this.sessions.children(p.id).map((c) => {
        const handle = this.active.get(c.id);
        return {
          id: c.id,
          status: handle?.status ?? c.status,
          goal: handle?.goal ?? "",
        };
      }),
    }));
  }

  async spawn(req: SubAgentRequest): Promise<SubAgentHandle> {
    const parent = this.sessions.get(req.parentSessionId);
    if (!parent) throw new Error("Parent session not found");

    const parentSet = new Set(parent.allowlist);
    const childAllowlist = req.toolsAllowlist.filter((t) => parentSet.has(t));
    // Always strip high-risk even if parent had them — subagent session type enforces too
    const sessionType: SessionType = "subagent";

    const child = this.sessions.create({
      channelId: req.channelId,
      userId: req.userId,
      sessionType,
      parentId: parent.id,
      allowlist: childAllowlist,
    });

    const handle: SubAgentHandle = {
      sessionId: child.id,
      goal: req.goal,
      status: "running",
    };
    this.active.set(child.id, handle);
    this.audit.write(
      "subagent.spawned",
      {
        parent: parent.id,
        child: child.id,
        goal: req.goal,
        allowlist: childAllowlist,
      },
      parent.id,
    );

    try {
      const result = await this.runChild({
        sessionId: child.id,
        goal: req.goal,
        allowlist: childAllowlist,
      });
      handle.status = "completed";
      handle.result = result;
      this.sessions.setStatus(child.id, "completed");
      this.sessions.appendMessage(child.id, "assistant", result);
      this.audit.write(
        "subagent.completed",
        { child: child.id },
        parent.id,
      );
    } catch (err) {
      handle.status = "failed";
      handle.result = err instanceof Error ? err.message : String(err);
      this.sessions.setStatus(child.id, "failed");
      this.audit.write(
        "subagent.failed",
        { child: child.id, error: handle.result },
        parent.id,
      );
    }

    return handle;
  }
}
