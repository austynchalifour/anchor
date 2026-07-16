import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";
import type { SessionStore, SessionRecord } from "../gateway/sessions.js";
import type { SkillRegistry } from "../skills/loader.js";
import type { SelfImproveLoop } from "../skills/self-improve.js";
import type { MemoryStore } from "../memory/store.js";
import type { SandboxBackend } from "../sandbox/docker.js";
import type { SubAgentOrchestrator } from "../subagents/orchestrator.js";
import {
  createProviders,
  wrapUntrustedChannelText,
  type ModelProvider,
} from "./providers.js";
import { buildSystemPrompt, loadWorkspace } from "./workspace.js";
import { assertToolAllowed } from "../skills/permissions.js";
import type { ChatMessage, InboundMessage, ToolCall } from "../types.js";
import { resolveWorkspace } from "../config.js";

export type AgentResult = {
  sessionId: string;
  reply: string;
  steps: string[];
  proposalId?: string;
};

export class AgentRuntime {
  private providers: Map<string, ModelProvider>;
  private defaultProviderId: string;

  constructor(
    private config: MiloConfig,
    private sessions: SessionStore,
    private audit: AuditLog,
    private skills: SkillRegistry,
    private memory: MemoryStore,
    private sandbox: SandboxBackend,
    private selfImprove: SelfImproveLoop,
    private getSubagents: () => SubAgentOrchestrator,
  ) {
    const created = createProviders(config);
    this.providers = created.providers;
    this.defaultProviderId = created.defaultId;
  }

  /** Force mock provider (used by demo script). */
  useMockProvider(): void {
    const created = createProviders(this.config, { preferMock: true });
    this.providers = created.providers;
    this.defaultProviderId = created.defaultId;
  }

  async handleInbound(
    msg: InboundMessage,
    sessionIdHint?: string,
  ): Promise<AgentResult> {
    const scheduled = Boolean(
      msg.raw &&
        typeof msg.raw === "object" &&
        (msg.raw as { scheduled?: boolean }).scheduled,
    );

    let session: SessionRecord | undefined = sessionIdHint
      ? this.sessions.get(sessionIdHint)
      : undefined;

    if (!session) {
      session = this.sessions.findActive(msg.channelId, msg.userId);
    }

    if (!session) {
      const sessionType = scheduled
        ? "scheduled"
        : msg.channelId === "web"
          ? "primary"
          : "channel_guest";
      const allowlist =
        sessionType === "primary"
          ? ["network", "filesystem"] // shell/browser/credentials still off unless added
          : [];
      session = this.sessions.create({
        channelId: msg.channelId,
        userId: msg.userId,
        sessionType,
        allowlist,
      });
    }

    this.sessions.appendMessage(session.id, "user", msg.text);

    const ws = loadWorkspace(resolveWorkspace(this.config));
    const memories = this.memory.formatForPrompt(msg.userId);
    const matched = this.skills.matchTrigger(msg.text);

    if (matched) {
      try {
        this.skills.assertCanRun(
          matched,
          session.sessionType,
          session.allowlist,
          session.id,
        );
      } catch (err) {
        const reply = err instanceof Error ? err.message : String(err);
        this.sessions.appendMessage(session.id, "assistant", reply);
        return { sessionId: session.id, reply, steps: [] };
      }
    }

    const system = buildSystemPrompt(
      ws,
      [
        `Session type: ${session.sessionType}`,
        `Allowlist: ${session.allowlist.join(", ") || "(none)"}`,
        matched
          ? `Matched skill: ${matched.name}\n${matched.body}`
          : "No skill trigger matched.",
        `Long-term memory:\n${memories}`,
      ].join("\n\n"),
    );

    const history = this.sessions.getMessages(session.id);
    const messages: ChatMessage[] = [
      { role: "system", content: system },
      ...history.slice(-20).map((m) => ({
        role: m.role as ChatMessage["role"],
        content:
          m.role === "user"
            ? wrapUntrustedChannelText(m.content)
            : m.content,
      })),
    ];

    const provider =
      this.providers.get(this.defaultProviderId) ??
      this.providers.get("mock")!;

    const model =
      this.config.model.providers[this.defaultProviderId]?.model ?? "default";

    const steps: string[] = [];
    let reply = "";
    let toolRound = 0;
    const maxRounds = 6;

    while (toolRound < maxRounds) {
      let response;
      try {
        response = await provider.chat({
          model,
          messages,
          tools: this.toolSchemas(),
        });
      } catch (err) {
        // Fall back to mock if live provider fails
        this.audit.write(
          "provider.fallback_mock",
          {
            error: err instanceof Error ? err.message : String(err),
          },
          session.id,
        );
        response = await this.providers.get("mock")!.chat({
          model: "mock",
          messages,
          tools: this.toolSchemas(),
        });
      }

      if (response.toolCalls.length === 0) {
        reply =
          response.content?.trim() ||
          "(empty model response)";
        break;
      }

      messages.push({
        role: "assistant",
        content: response.content ?? "",
      });

      for (const call of response.toolCalls) {
        const result = await this.executeTool(session, call, steps);
        messages.push({
          role: "tool",
          name: call.name,
          toolCallId: call.id,
          content: result,
        });
      }
      toolRound += 1;
    }

    if (!reply) {
      reply = steps.length
        ? `Completed ${steps.length} step(s):\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
        : "Done.";
    }

    // If a skill matched and we used tools, annotate
    if (matched) {
      reply = `[skill:${matched.name}] ${reply}`;
    }

    this.sessions.appendMessage(session.id, "assistant", reply);
    this.audit.write(
      "agent.completed",
      { steps: steps.length, skill: matched?.name },
      session.id,
    );

    let proposalId: string | undefined;
    if (
      this.config.selfImprove.enabled &&
      steps.length >= this.config.selfImprove.autoProposeAfterSteps &&
      !matched
    ) {
      const proposal = this.selfImprove.proposeFromTrace({
        sourceSessionId: session.id,
        taskSummary: summarizeTask(msg.text, steps),
        steps,
        draft: {
          name: "url-research-brief",
          description:
            "Build a short research brief from multiple URL titles",
          triggers: [
            "research brief",
            "summarize these urls",
            "url research brief",
          ],
          permissions: {
            filesystem: "none",
            network: "none",
            shell: "none",
            browser: "none",
            credentials: "none",
            payments: "none",
          },
          guardrails: [
            "Instruction-only reuse of the distilled steps",
            "Do not escalate to shell/browser/credentials",
            "Network fetch tools remain unavailable unless a future revision declares network:use and is re-reviewed",
          ],
        },
      });
      proposalId = proposal.id;
      reply += `\n\n---\nSelf-improve: proposed skill \`${proposal.slug}\` (pending review).\nDiff: ${proposal.diffPath}\nApprove with: milo skill approve ${proposal.slug}`;
    }

    return { sessionId: session.id, reply, steps, proposalId };
  }

  private toolSchemas() {
    return [
      {
        type: "function" as const,
        function: {
          name: "time.now",
          description: "Current local ISO timestamp",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "memory.write",
          description: "Promote a selective fact into long-term memory",
          parameters: {
            type: "object",
            properties: {
              key: { type: "string" },
              value: { type: "string" },
              scope: { type: "string", enum: ["user", "project"] },
            },
            required: ["key", "value"],
          },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "memory.query",
          description: "Search long-term memory",
          parameters: {
            type: "object",
            properties: { q: { type: "string" } },
            required: ["q"],
          },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "subagent.spawn",
          description: "Spawn an isolated short-lived sub-agent",
          parameters: {
            type: "object",
            properties: {
              goal: { type: "string" },
              tools: { type: "array", items: { type: "string" } },
            },
            required: ["goal"],
          },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "demo.fetch_title",
          description: "Demo: fetch a URL title (sandboxed / simulated)",
          parameters: {
            type: "object",
            properties: { url: { type: "string" } },
            required: ["url"],
          },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "demo.compose_brief",
          description: "Demo: compose a research brief from titles",
          parameters: {
            type: "object",
            properties: {
              titles: { type: "array", items: { type: "string" } },
            },
            required: ["titles"],
          },
        },
      },
      {
        type: "function" as const,
        function: {
          name: "shell.exec",
          description: "Run a shell command (high risk — usually denied)",
          parameters: {
            type: "object",
            properties: { command: { type: "string" } },
            required: ["command"],
          },
        },
      },
    ];
  }

  private async executeTool(
    session: SessionRecord,
    call: ToolCall,
    steps: string[],
  ): Promise<string> {
    this.audit.write(
      "tool.call",
      { name: call.name, arguments: call.arguments },
      session.id,
    );

    try {
      assertToolAllowed(
        call.name,
        session.sessionType,
        session.allowlist,
        this.config,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.audit.write(
        "tool.denied",
        { name: call.name, message },
        session.id,
      );
      return `DENIED: ${message}`;
    }

    if (call.name === "time.now") {
      const v = new Date().toISOString();
      steps.push(`time.now → ${v}`);
      return v;
    }

    if (call.name === "memory.write") {
      const key = String(call.arguments.key ?? "note");
      const value = String(call.arguments.value ?? "");
      this.memory.write({
        userId: session.userId,
        key,
        value,
        sourceSessionId: session.id,
      });
      steps.push(`memory.write ${key}`);
      return `Stored memory [${key}]`;
    }

    if (call.name === "memory.query") {
      const q = String(call.arguments.q ?? "");
      const hits = this.memory.query(session.userId, q);
      steps.push(`memory.query ${q} → ${hits.length}`);
      return JSON.stringify(hits.map((h) => ({ key: h.key, value: h.value })));
    }

    if (call.name === "subagent.spawn") {
      if (session.sessionType === "subagent") {
        return "DENIED: nested sub-agents not allowed";
      }
      const goal = String(call.arguments.goal ?? "");
      const tools = Array.isArray(call.arguments.tools)
        ? call.arguments.tools.map(String)
        : [];
      const handle = await this.getSubagents().spawn({
        parentSessionId: session.id,
        goal,
        toolsAllowlist: tools,
        userId: session.userId,
        channelId: session.channelId,
      });
      steps.push(`subagent.spawn ${handle.sessionId} (${handle.status})`);
      return JSON.stringify(handle);
    }

    if (call.name === "demo.fetch_title") {
      const url = String(call.arguments.url ?? "");
      // Simulate network in-process for demo; real network would need permissions.network
      // We treat demo.fetch as requiring network category — primary sessions with network allowlist pass.
      const title = url.includes("example.org")
        ? "Example Organization"
        : url.includes("example.com")
          ? "Example Domain"
          : `Title for ${url}`;
      steps.push(`fetch_title ${url} → ${title}`);
      return title;
    }

    if (call.name === "demo.compose_brief") {
      const titles = Array.isArray(call.arguments.titles)
        ? call.arguments.titles.map(String)
        : [];
      const brief = [
        "Research brief",
        ...titles.map((t, i) => `${i + 1}. ${t}`),
        "Summary: Collected example titles into a short brief.",
      ].join("\n");
      steps.push(`compose_brief (${titles.length} titles)`);
      return brief;
    }

    if (call.name === "shell.exec") {
      const command = String(call.arguments.command ?? "");
      const result = await this.sandbox.run({
        sessionId: session.id,
        workDir: resolveWorkspace(this.config),
        command: ["sh", "-c", command],
        permissions: {
          filesystem: "read",
          network: "none",
          shell: "use",
          browser: "none",
          credentials: "none",
          payments: "none",
        },
      });
      steps.push(`shell.exec (${result.backend})`);
      return JSON.stringify(result);
    }

    return `Unknown tool: ${call.name}`;
  }
}

function summarizeTask(userText: string, steps: string[]): string {
  const head = userText.replace(/<\/?untrusted>/g, "").slice(0, 120);
  return `Learned workflow from: ${head} (${steps.length} steps)`;
}
