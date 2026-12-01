import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { TEST_JWT_SECRET } from "./src/config/env.schema";

config({ path: resolve(__dirname, "../../.env") });
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.e2e-spec.ts"],
    fileParallelism: false,
  },
});
