import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuid } from "uuid";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";
import type { SkillPermissions } from "../types.js";

const execFileAsync = promisify(execFile);

export type SandboxResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  backend: "docker" | "host-fallback" | "denied";
  containerId?: string;
};

export class SandboxBackend {
  constructor(
    private config: MiloConfig,
    private audit: AuditLog,
  ) {}

  async isDockerAvailable(): Promise<boolean> {
    try {
      await execFileAsync("docker", ["info"], { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Execute a command for a skill/sub-agent inside an ephemeral container.
   * Fails closed if Docker is unavailable unless allowHostFallback is set.
   */
  async run(opts: {
    sessionId?: string;
    workDir: string;
    command: string[];
    permissions: SkillPermissions;
    env?: Record<string, string>;
  }): Promise<SandboxResult> {
    const backend = this.config.security.sandbox.backend;
    const dockerOk = backend === "docker" && (await this.isDockerAvailable());

    if (!dockerOk) {
      if (!this.config.security.sandbox.allowHostFallback) {
        this.audit.write(
          "sandbox.denied",
          { reason: "docker_unavailable", command: opts.command },
          opts.sessionId,
        );
        return {
          ok: false,
          stdout: "",
          stderr:
            "Sandbox unavailable: Docker required (security.sandbox.allowHostFallback=false)",
          backend: "denied",
        };
      }
      this.audit.write(
        "sandbox.host_fallback",
        { command: opts.command },
        opts.sessionId,
      );
      return this.runHost(opts);
    }

    return this.runDocker(opts);
  }

  private async runDocker(opts: {
    sessionId?: string;
    workDir: string;
    command: string[];
    permissions: SkillPermissions;
    env?: Record<string, string>;
  }): Promise<SandboxResult> {
    const name = `milo-sbx-${uuid().slice(0, 8)}`;
    const absWork = path.resolve(opts.workDir);
    fs.mkdirSync(absWork, { recursive: true });

    const network =
      opts.permissions.network !== "none"
        ? this.config.security.sandbox.network === "none"
          ? "none"
          : "bridge"
        : "none";

    const readOnlyFs = opts.permissions.filesystem !== "write";
    const args = [
      "run",
      "--rm",
      "--name",
      name,
      "--network",
      network,
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "-v",
      `${absWork}:/work${readOnlyFs ? ":ro" : ""}`,
      "-w",
      "/work",
      this.config.security.sandbox.image,
      ...opts.command,
    ];

    try {
      const { stdout, stderr } = await execFileAsync("docker", args, {
        timeout: 60_000,
        maxBuffer: 2_000_000,
        env: { ...process.env, ...opts.env },
      });
      this.audit.write(
        "sandbox.docker_ok",
        { name, command: opts.command, network },
        opts.sessionId,
      );
      return {
        ok: true,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
        backend: "docker",
        containerId: name,
      };
    } catch (err) {
      const e = err as {
        stdout?: Buffer;
        stderr?: Buffer;
        message?: string;
      };
      this.audit.write(
        "sandbox.docker_error",
        { name, message: e.message },
        opts.sessionId,
      );
      return {
        ok: false,
        stdout: e.stdout?.toString() ?? "",
        stderr: e.stderr?.toString() ?? e.message ?? "docker error",
        backend: "docker",
        containerId: name,
      };
    }
  }

  private async runHost(opts: {
    sessionId?: string;
    workDir: string;
    command: string[];
    permissions: SkillPermissions;
  }): Promise<SandboxResult> {
    // Still refuse shell-category if permissions.shell is none
    if (opts.permissions.shell === "none" && opts.command[0] === "sh") {
      return {
        ok: false,
        stdout: "",
        stderr: "Host fallback refused: shell permission none",
        backend: "denied",
      };
    }
    try {
      const { stdout, stderr } = await execFileAsync(
        opts.command[0],
        opts.command.slice(1),
        {
          cwd: opts.workDir,
          timeout: 30_000,
          maxBuffer: 2_000_000,
        },
      );
      return {
        ok: true,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
        backend: "host-fallback",
      };
    } catch (err) {
      return {
        ok: false,
        stdout: "",
        stderr: err instanceof Error ? err.message : String(err),
        backend: "host-fallback",
      };
    }
  }
}
