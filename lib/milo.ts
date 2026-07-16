import fs from "node:fs";
import path from "node:path";
import { createApp, type MiloApp } from "../src/app.js";

const globalForMilo = globalThis as unknown as {
  __miloApp?: MiloApp;
  __miloBoot?: Promise<MiloApp>;
};

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.MILO_SERVERLESS === "1",
  );
}

export function setMiloApp(app: MiloApp): void {
  globalForMilo.__miloApp = app;
}

export function getMiloApp(): MiloApp {
  const app = globalForMilo.__miloApp;
  if (!app) {
    throw new Error(
      "Milo runtime is not started. Use `npm run dev` (custom Next + gateway server).",
    );
  }
  return app;
}

export function hasMiloApp(): boolean {
  return Boolean(globalForMilo.__miloApp);
}

/**
 * Return the in-process Milo app, booting it lazily for serverless
 * (Vercel) where `server.ts` never runs.
 */
export async function ensureMiloApp(): Promise<MiloApp> {
  if (globalForMilo.__miloApp) return globalForMilo.__miloApp;
  if (globalForMilo.__miloBoot) return globalForMilo.__miloBoot;

  globalForMilo.__miloBoot = (async () => {
    prepareServerlessEnv();
    const configPath = resolveConfigPath();
    const mockModel =
      process.env.MILO_MOCK_MODEL === "1" ||
      (!process.env.OPENAI_API_KEY && isServerlessRuntime());
    const app = await createApp(configPath, { mockModel });
    globalForMilo.__miloApp = app;
    return app;
  })().finally(() => {
    globalForMilo.__miloBoot = undefined;
  });

  return globalForMilo.__miloBoot;
}

function resolveConfigPath(): string {
  const candidates = [
    process.env.MILO_CONFIG,
    "config.yaml",
    "config.example.yaml",
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) return resolved;
  }
  throw new Error("No config.yaml or config.example.yaml found");
}

function prepareServerlessEnv(): void {
  if (!isServerlessRuntime()) return;

  // Only /tmp is writable on Vercel
  const tmp = process.env.TMPDIR || "/tmp";
  process.env.MILO_DB_PATH = process.env.MILO_DB_PATH ?? path.join(tmp, "milo.db");
  process.env.MILO_WORKSPACE =
    process.env.MILO_WORKSPACE ?? path.resolve("workspace");
}
