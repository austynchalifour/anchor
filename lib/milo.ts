import type { MiloApp } from "../src/app.js";

const globalForMilo = globalThis as unknown as {
  __miloApp?: MiloApp;
};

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
