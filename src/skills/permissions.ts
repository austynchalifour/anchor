import type { PermissionLevel, SessionType, SkillPermissions } from "../types.js";
import type { MiloConfig } from "../config.js";

const RANK: Record<PermissionLevel, number> = {
  none: 0,
  read: 1,
  write: 2,
  use: 2,
  full: 3,
};

export function emptyPermissions(): SkillPermissions {
  return {
    filesystem: "none",
    network: "none",
    shell: "none",
    browser: "none",
    credentials: "none",
    payments: "none",
  };
}

export function parsePermissions(
  raw: Record<string, unknown> | undefined,
): SkillPermissions {
  const base = emptyPermissions();
  if (!raw) return base;
  for (const key of Object.keys(base) as (keyof SkillPermissions)[]) {
    const v = raw[key];
    if (typeof v === "string" && v in RANK) {
      base[key] = v as PermissionLevel;
    }
  }
  return base;
}

export function permissionsAtMost(
  requested: SkillPermissions,
  ceiling: SkillPermissions,
): { ok: boolean; denied: string[] } {
  const denied: string[] = [];
  for (const key of Object.keys(requested) as (keyof SkillPermissions)[]) {
    const req = requested[key] ?? "none";
    const max = ceiling[key] ?? "none";
    if (RANK[req] > RANK[max]) {
      denied.push(`${key}:${req}>${max}`);
    }
  }
  return { ok: denied.length === 0, denied };
}

export function sessionPermissionCeiling(
  sessionType: SessionType,
  allowlist: string[],
  config: MiloConfig,
): SkillPermissions {
  const ceiling = emptyPermissions();

  // Baseline by session type
  if (sessionType === "primary") {
    ceiling.filesystem = "write";
    ceiling.network = allowlist.includes("network") ? "use" : "none";
    ceiling.shell = allowlist.includes("shell") ? "use" : "none";
    ceiling.browser =
      config.tools.browser.enabled && allowlist.includes("browser")
        ? "use"
        : "none";
    ceiling.credentials = allowlist.includes("credentials") ? "use" : "none";
    ceiling.payments =
      config.tools.payments.enabled && allowlist.includes("payments")
        ? "use"
        : "none";
  } else if (sessionType === "subagent") {
    ceiling.filesystem = allowlist.includes("filesystem:write")
      ? "write"
      : "read";
    ceiling.network = "none";
    ceiling.shell = "none";
    ceiling.browser = "none";
    ceiling.credentials = "none";
    ceiling.payments = "none";
  } else {
    // scheduled / channel_guest
    ceiling.filesystem = "read";
    ceiling.network = "none";
    ceiling.shell = "none";
    ceiling.browser = "none";
    ceiling.credentials = "none";
    ceiling.payments = "none";
  }

  // Global deny for non-primary
  if (sessionType !== "primary") {
    for (const cat of config.security.defaults.denyForNonPrimary) {
      const k = cat as keyof SkillPermissions;
      if (k in ceiling) ceiling[k] = "none";
    }
  }

  return ceiling;
}

export function toolCategory(toolName: string): keyof SkillPermissions | null {
  if (toolName.startsWith("shell.")) return "shell";
  if (toolName.startsWith("browser.")) return "browser";
  if (toolName.startsWith("credentials.")) return "credentials";
  if (toolName.startsWith("payments.")) return "payments";
  if (toolName.startsWith("fs.") || toolName.startsWith("filesystem."))
    return "filesystem";
  if (toolName.startsWith("net.") || toolName.startsWith("network."))
    return "network";
  if (toolName.startsWith("demo.fetch")) return "network";
  return null;
}

export function assertToolAllowed(
  toolName: string,
  sessionType: SessionType,
  allowlist: string[],
  config: MiloConfig,
): void {
  const cat = toolCategory(toolName);
  if (!cat) return; // built-ins like time.now / memory.* are always gated separately
  const ceiling = sessionPermissionCeiling(sessionType, allowlist, config);
  const level = ceiling[cat] ?? "none";
  if (level === "none") {
    throw new Error(
      `Tool denied: ${toolName} (category ${cat}) not allowed for session type ${sessionType}`,
    );
  }
}
