import http from "node:http";
import { parse } from "node:url";
import next from "next";
import { createApp } from "./src/app.js";
import { setMiloApp } from "./lib/milo.js";

const dev = process.env.NODE_ENV !== "production";
const configPath = process.env.MILO_CONFIG ?? "config.yaml";
const mockModel =
  process.env.MILO_MOCK_MODEL === "1" || process.argv.includes("--mock-model");

async function main(): Promise<void> {
  const milo = await createApp(configPath, { mockModel });
  setMiloApp(milo);

  const host = milo.config.gateway.bind;
  const port = milo.config.gateway.port;

  const nextApp = next({ dev, hostname: host, port });
  await nextApp.prepare();
  const handle = nextApp.getRequestHandler();

  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "milo-next" }));
      return;
    }
    const parsed = parse(req.url ?? "/", true);
    void handle(req, res, parsed);
  });

  milo.gateway.attach(server);

  server.on("upgrade", (req, socket, head) => {
    const { pathname } = parse(req.url ?? "/");
    if (pathname === "/ws") {
      milo.gateway.handleUpgrade(req, socket, head);
      return;
    }
    const upgrade = (
      nextApp as unknown as {
        getUpgradeHandler?: () => (
          req: http.IncomingMessage,
          socket: import("node:stream").Duplex,
          head: Buffer,
        ) => void;
      }
    ).getUpgradeHandler?.();
    if (upgrade) {
      upgrade(req, socket, head);
      return;
    }
    socket.destroy();
  });

  for (const ch of milo.channels) await ch.start();
  milo.scheduler.start();

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  console.log(`Milo (Next.js) http://${host}:${port}`);
  console.log(`Gateway WebSocket ws://${host}:${port}/ws`);

  const shutdown = async () => {
    console.log("\nShutting down…");
    await milo.stop();
    server.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
