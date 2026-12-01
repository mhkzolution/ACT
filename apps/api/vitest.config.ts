import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { TEST_ABUSE_HMAC_SECRET, TEST_JWT_SECRET } from "./src/config/env.schema";

config({ path: resolve(__dirname, "../../.env") });
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
}
if (!process.env.ABUSE_HMAC_ACTIVE_KEY_VERSION) {
  process.env.ABUSE_HMAC_ACTIVE_KEY_VERSION = "1";
}
if (!process.env.ABUSE_HMAC_SECRET_V1) {
  process.env.ABUSE_HMAC_SECRET_V1 = TEST_ABUSE_HMAC_SECRET;
}
if (!process.env.REDIS_HOST) {
  process.env.REDIS_HOST = "127.0.0.1";
}
if (!process.env.REDIS_PORT) {
  process.env.REDIS_PORT = "6379";
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.e2e-spec.ts"],
    fileParallelism: false,
  },
});
