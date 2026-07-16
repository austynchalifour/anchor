import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Milo core uses Node builtins (sqlite, ws, docker child_process)
  serverExternalPackages: ["ws", "node-cron"],
  // Ship workspace skill files with the serverless bundle
  outputFileTracingIncludes: {
    "/api/**/*": ["./workspace/**/*", "./config.example.yaml"],
  },
};

export default nextConfig;
