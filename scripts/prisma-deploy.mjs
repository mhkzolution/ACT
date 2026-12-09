import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/prisma-deploy.mjs <env-file>");
  process.exit(1);
}
const envFile = resolve(root, source);
const values = Object.fromEntries(
  readFileSync(envFile, "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);
const migrateUrl = values.MIGRATE_DATABASE_URL ?? values.TEST_DATABASE_URL;
if (!migrateUrl) {
  console.error("The env file must contain MIGRATE_DATABASE_URL or TEST_DATABASE_URL.");
  process.exit(1);
}
const childEnv = { ...process.env, MIGRATE_DATABASE_URL: migrateUrl };
delete childEnv.SHADOW_DATABASE_URL;
delete childEnv.DATABASE_URL;
delete childEnv.TEST_DATABASE_URL;
const child = spawn(
  "pnpm",
  ["--filter", "@act/api", "exec", "prisma", "migrate", "deploy"],
  { cwd: root, env: childEnv, stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 1));
