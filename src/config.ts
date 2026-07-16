import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { z } from "zod";

const PermissionCat = z.enum(["none", "read", "write", "use", "full"]);

export const ConfigSchema = z.object({
  gateway: z.object({
    bind: z.string().default("127.0.0.1"),
    port: z.number().int().positive().default(18789),
    remote: z
      .object({
        enabled: z.boolean().default(false),
        token: z.string().default(""),
      })
      .default({}),
  }),
  workspace: z.object({
    root: z.string().default("./workspace"),
  }),
  model: z.object({
    defaultProvider: z.enum(["openai", "ollama"]).default("ollama"),
    providers: z.record(
      z.object({
        baseUrl: z.string(),
        apiKeyEnv: z.string().default(""),
        model: z.string(),
      }),
    ),
  }),
  channels: z.object({
    web: z
      .object({
        enabled: z.boolean().default(true),
        path: z.string().default("/chat"),
      })
      .default({}),
    telegram: z
      .object({
        enabled: z.boolean().default(false),
        tokenEnv: z.string().default("TELEGRAM_BOT_TOKEN"),
        allowedUserIds: z.array(z.union([z.string(), z.number()])).default([]),
      })
      .default({}),
  }),
  security: z.object({
    defaults: z.object({
      denyForNonPrimary: z
        .array(z.string())
        .default(["shell", "browser", "credentials", "payments"]),
    }),
    sandbox: z.object({
      backend: z.enum(["docker", "none"]).default("docker"),
      image: z.string().default("node:20-alpine"),
      allowHostFallback: z.boolean().default(false),
      network: z.enum(["none", "bridge"]).default("none"),
    }),
    audit: z.object({
      enabled: z.boolean().default(true),
    }),
  }),
  memory: z.object({
    dbPath: z.string().default("./data/milo.db"),
    maxValueChars: z.number().default(4000),
  }),
  scheduler: z.object({
    enabled: z.boolean().default(true),
    timezone: z.string().default("UTC"),
    jobs: z
      .array(
        z.object({
          id: z.string(),
          cron: z.string(),
          prompt: z.string(),
          channel: z.string(),
          enabled: z.boolean().default(true),
        }),
      )
      .default([]),
  }),
  tools: z.object({
    payments: z
      .object({
        enabled: z.boolean().default(false),
        requireConfirmation: z.boolean().default(true),
      })
      .default({}),
    browser: z
      .object({
        enabled: z.boolean().default(false),
      })
      .default({}),
  }),
  selfImprove: z.object({
    enabled: z.boolean().default(true),
    autoProposeAfterSteps: z.number().default(3),
    proposalsDir: z.string().default("skills/_proposals"),
  }),
});

export type MiloConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(configPath = "config.yaml"): MiloConfig {
  const resolved = path.resolve(configPath);
  let configFile = resolved;

  if (!fs.existsSync(configFile)) {
    const example = path.resolve("config.example.yaml");
    if (!fs.existsSync(example)) {
      throw new Error(`No config at ${resolved} and no config.example.yaml`);
    }
    // Prefer copying locally; on read-only hosts (Vercel) just read the example.
    try {
      fs.copyFileSync(example, resolved);
      console.warn(`[config] Created ${resolved} from config.example.yaml`);
      configFile = resolved;
    } catch {
      console.warn(
        `[config] Using ${example} (could not write ${resolved} — read-only FS)`,
      );
      configFile = example;
    }
  }

  const raw = yaml.load(fs.readFileSync(configFile, "utf8"));
  const parsed = ConfigSchema.parse(raw);

  // Serverless / env overrides (writable DB path, workspace root)
  if (process.env.MILO_DB_PATH) {
    parsed.memory.dbPath = process.env.MILO_DB_PATH;
  }
  if (process.env.MILO_WORKSPACE) {
    parsed.workspace.root = process.env.MILO_WORKSPACE;
  }
  if (process.env.VERCEL || process.env.MILO_SERVERLESS === "1") {
    // Never try to bind a listener in serverless — APIs use in-process runtime
    parsed.channels.telegram.enabled = false;
    parsed.scheduler.enabled = false;
    parsed.security.sandbox.allowHostFallback = false;
    if (!process.env.MILO_DB_PATH) {
      parsed.memory.dbPath = path.join(
        process.env.TMPDIR || "/tmp",
        "milo.db",
      );
    }
  }

  if (parsed.gateway.remote.enabled && !parsed.gateway.remote.token) {
    throw new Error(
      "gateway.remote.enabled is true but gateway.remote.token is empty",
    );
  }

  // Never allow 0.0.0.0 without remote+token
  if (
    parsed.gateway.bind !== "127.0.0.1" &&
    parsed.gateway.bind !== "localhost" &&
    !parsed.gateway.remote.enabled
  ) {
    throw new Error(
      `Refusing to bind ${parsed.gateway.bind} without gateway.remote.enabled`,
    );
  }

  return parsed;
}

export function resolveWorkspace(config: MiloConfig): string {
  return path.resolve(config.workspace.root);
}
