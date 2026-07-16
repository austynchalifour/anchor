import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Milo core uses Node builtins (sqlite, ws, docker child_process)
  serverExternalPackages: ["ws", "node-cron"],
  // Ship workspace skill files with the serverless bundle
  outputFileTracingIncludes: {
    "/api/**/*": ["./workspace/**/*", "./config.example.yaml"],
  },
  // src/ uses NodeNext-style `.js` import specifiers that point at `.ts` files
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js", ".jsx"],
    };
    return config;
  },
};

export default nextConfig;
