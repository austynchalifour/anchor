import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Milo core uses Node builtins (sqlite, ws, docker child_process)
  serverExternalPackages: ["ws", "node-cron"],
};

export default nextConfig;
