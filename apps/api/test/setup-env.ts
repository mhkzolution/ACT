import { config } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const testEnv = resolve(root, ".env.test");
config({ path: resolve(root, ".env") });
if (existsSync(testEnv)) {
  config({ path: testEnv, override: true });
}

delete process.env.MIGRATE_DATABASE_URL;
delete process.env.SHADOW_DATABASE_URL;
delete process.env.ADMIN_DATABASE_URL;

function parsedDatabase(name: string): URL {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  try {
    return new URL(value);
  } catch {
    throw new Error(`${name} must be a valid database URL`);
  }
}

function requireDatabase(name: string, role: string, database: string): string {
  const parsed = parsedDatabase(name);
  if (parsed.username !== role || parsed.pathname !== `/${database}`) {
    throw new Error(`${name} must use role ${role} and database ${database}`);
  }
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const runtimeUrl = requireDatabase("DATABASE_URL", "act_runtime", "act_test");
const ownerUrl = requireDatabase("TEST_DATABASE_URL", "act_test_owner", "act_test");

async function assertIdentity(url: string, role: string, database: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query<{ database_name: string; role_name: string }>(
      "SELECT current_database() AS database_name, current_user AS role_name",
    );
    const row = result.rows[0];
    if (row?.database_name !== database || row.role_name !== role) {
      throw new Error(`Expected ${role} on ${database}`);
    }
  } finally {
    await client.end();
  }
}

await assertIdentity(runtimeUrl, "act_runtime", "act_test");
await assertIdentity(ownerUrl, "act_test_owner", "act_test");
