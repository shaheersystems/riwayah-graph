import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const monorepoRoot = fileURLToPath(new URL("../..", import.meta.url));

const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === "true" ? { output: "standalone" } : {}),
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: ["@riwayah/contracts", "@riwayah/ui"],
};

export default nextConfig;
