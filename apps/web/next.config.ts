import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

config({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env"),
});

const nextConfig: NextConfig = {
  distDir: process.env.ACT_NEXT_DIST_DIR ?? ".next",
  transpilePackages: ["@act/shared", "@act/api-client"],
};

export default nextConfig;
