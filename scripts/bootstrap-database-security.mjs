import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const pg = createRequire(resolve(root, "apps/api/package.json"))("pg");
const ci = process.argv.includes("--ci");
const applyAct = process.argv.includes("--apply-act");
const backupPath = resolve(root, ".superpowers/backups/act-pre-role-split.dump");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function adminUrl() {
  const url = process.env.ADMIN_DATABASE_URL;
  if (!url) {
    fail("ADMIN_DATABASE_URL is required and must be the bootstrap superuser. Refusing to continue.");
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail("ADMIN_DATABASE_URL is not a valid URL.");
  }
  if (parsed.username !== "act") {
    fail("ADMIN_DATABASE_URL must use the bootstrap role act.");
  }
  return url;
}

function quoteIdent(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    fail(`Refusing to quote an unexpected identifier.`);
  }
  return `"${name}"`;
}

function password() {
  return randomBytes(24).toString("hex");
}

async function ensureRole(client, name, secret) {
  const literal = `'${secret.replaceAll("'", "''")}'`;
  await client.query(
    `SELECT 1 FROM pg_roles WHERE rolname = $1`,
    [name],
  );
  const existing = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [name]);
  const attributes =
    "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS";
  if (existing.rowCount === 0) {
    await client.query(`CREATE ROLE ${quoteIdent(name)} ${attributes} PASSWORD ${literal}`);
  } else {
    await client.query(`ALTER ROLE ${quoteIdent(name)} WITH ${attributes} PASSWORD ${literal}`);
  }
}

async function ensureDatabase(client, name, owner) {
  const found = await client.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [name]);
  if (found.rowCount === 0) {
    await client.query(`CREATE DATABASE ${quoteIdent(name)} OWNER ${quoteIdent(owner)}`);
  } else {
    await client.query(`ALTER DATABASE ${quoteIdent(name)} OWNER TO ${quoteIdent(owner)}`);
  }
}

async function grantRuntimeSchema(databaseUrl) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(`GRANT USAGE ON SCHEMA public TO act_runtime`);
    await client.query(`REVOKE CREATE ON SCHEMA public FROM act_runtime`);
  } finally {
    await client.end();
  }
}
async function grantSchemaCreate(databaseUrl, role) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${quoteIdent(role)}`);
  } finally {
    await client.end();
  }
}

async function transferActOwnership(databaseUrl) {
  if (!existsSync(backupPath) || readFileSync(backupPath).length < 1024) {
    fail("Refusing to change database act without a non-empty backup at .superpowers/backups/act-pre-role-split.dump.");
  }
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const identity = await client.query(
      `SELECT current_database() AS database_name, current_user AS role_name, rolsuper
       FROM pg_roles WHERE rolname = current_user`,
    );
    const row = identity.rows[0];
    if (row.database_name !== "act" || row.role_name !== "act" || row.rolsuper !== true) {
      fail("Ownership transfer must run as superuser act on database act.");
    }
    const outside = await client.query(
      `SELECT n.nspname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.oid = c.relowner
       WHERE r.rolname = 'act'
         AND n.nspname <> 'public'
         AND n.nspname <> 'information_schema'
         AND n.nspname NOT LIKE 'pg_%'
       LIMIT 1`,
    );
    if (outside.rowCount > 0) {
      fail("Refusing ownership transfer because role act owns objects outside schema public.");
    }
    const before = await client.query(
      `SELECT
         (SELECT count(*) FROM destination_field_changes) AS destination_history,
         (SELECT count(*) FROM carrier_field_changes) AS carrier_history,
         (SELECT count(*) FROM vessel_field_changes) AS vessel_history,
         (SELECT count(*) FROM voyage_field_changes) AS voyage_history`,
    );
    console.log(`history rows before ownership transfer: ${JSON.stringify(before.rows[0])}`);
    const relations = await client.query(
      `SELECT c.relkind, c.relname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.oid = c.relowner
       WHERE n.nspname = 'public' AND r.rolname = 'act' AND c.relkind IN ('r', 'p', 'S', 'v', 'm')
       ORDER BY c.relkind, c.relname`,
    );
    for (const relation of relations.rows) {
      const kind = relation.relkind === "S" ? "SEQUENCE" : "TABLE";
      await client.query(
        `ALTER ${kind} public.${quoteIdent(relation.relname)} OWNER TO act_migrate`,
      );
    }
    const routines = await client.query(
      `SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND r.rolname = 'act'`,
    );
    for (const routine of routines.rows) {
      await client.query(
        `ALTER FUNCTION public.${quoteIdent(routine.proname)}(${routine.args}) OWNER TO act_migrate`,
      );
    }
    const types = await client.query(
      `SELECT t.typname
       FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       JOIN pg_roles r ON r.oid = t.typowner
       WHERE n.nspname = 'public' AND r.rolname = 'act' AND t.typtype IN ('e', 'd', 'c')`,
    );
    for (const type of types.rows) {
      await client.query(`ALTER TYPE public.${quoteIdent(type.typname)} OWNER TO act_migrate`);
    }
    await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO act_migrate`);
    const after = await client.query(
      `SELECT
         (SELECT count(*) FROM destination_field_changes) AS destination_history,
         (SELECT count(*) FROM carrier_field_changes) AS carrier_history,
         (SELECT count(*) FROM vessel_field_changes) AS vessel_history,
         (SELECT count(*) FROM voyage_field_changes) AS voyage_history`,
    );
    if (JSON.stringify(before.rows[0]) !== JSON.stringify(after.rows[0])) {
      fail("History row counts changed during ownership transfer. Stop and restore the backup.");
    }
    console.log(`transferred ${relations.rowCount} relations, ${routines.rowCount} functions, ${types.rowCount} types`);
  } finally {
    await client.end();
  }
}

function databaseUrl(admin, database, role, secret) {
  const parsed = new URL(admin);
  parsed.username = role;
  parsed.password = secret;
  parsed.pathname = `/${database}`;
  parsed.search = "";
  return parsed.toString();
}

function writeEnvFile(path, values) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  writeFileSync(path, `${lines.join("\n")}\n`, { mode: 0o600 });
}

function upsertEnv(path, updates, removeKeys) {
  const current = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];
  const kept = current.filter((line) => {
    const key = line.split("=")[0];
    return key && !updates[key] && !removeKeys.includes(key);
  });
  const added = Object.entries(updates).map(([key, value]) => `${key}=${value}`);
  writeFileSync(path, [...kept.filter((line, index, all) => line !== "" || index < all.length - 1), ...added, ""].join("\n"), {
    mode: 0o600,
  });
}

const admin = adminUrl();
const secrets = {
  act_migrate: password(),
  act_runtime: password(),
  act_test_owner: password(),
};
const client = new pg.Client({ connectionString: admin });
await client.connect();
try {
  const who = await client.query(
    `SELECT current_user AS role_name, rolsuper FROM pg_roles WHERE rolname = current_user`,
  );
  if (who.rows[0]?.role_name !== "act" || who.rows[0]?.rolsuper !== true) {
    fail("Bootstrap must connect as superuser act.");
  }
  for (const name of Object.keys(secrets)) {
    await ensureRole(client, name, secrets[name]);
  }
  await client.query(`REVOKE act_migrate FROM act_test_owner`);
  await client.query(`REVOKE act_migrate FROM act_runtime`);
  await client.query(`REVOKE act_test_owner FROM act_runtime`);
  await ensureDatabase(client, "act_test", "act_test_owner");
  if (!ci) {
    await ensureDatabase(client, "act_shadow", "act_migrate");
    await client.query(`REVOKE CONNECT ON DATABASE act_shadow FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE act_shadow TO act_migrate`);
  } else {
    await ensureDatabase(client, "act_migrate_ci", "act");
  }
} finally {
  await client.end();
}

if (!ci) {
  const adminPassword = new URL(admin).password;
  await grantSchemaCreate(databaseUrl(admin, "act_shadow", "act", adminPassword), "act_migrate");
  await grantRuntimeSchema(databaseUrl(admin, "act", "act", adminPassword));
  await grantRuntimeSchema(databaseUrl(admin, "act_test", "act", adminPassword));
}
if (ci) {
  const adminPassword = new URL(admin).password;
  await grantSchemaCreate(databaseUrl(admin, "act_migrate_ci", "act", adminPassword), "act_migrate");
  await grantRuntimeSchema(databaseUrl(admin, "act_migrate_ci", "act", adminPassword));
  await grantRuntimeSchema(databaseUrl(admin, "act_test", "act", adminPassword));
}
if (applyAct) {
  const actAdmin = new URL(admin);
  actAdmin.pathname = "/act";
  await transferActOwnership(actAdmin.toString());
}

const migrateUrl = databaseUrl(admin, ci ? "act_migrate_ci" : "act", "act_migrate", secrets.act_migrate);
const runtimeActUrl = databaseUrl(admin, "act", "act_runtime", secrets.act_runtime);
const runtimeTestUrl = databaseUrl(admin, "act_test", "act_runtime", secrets.act_runtime);
const testOwnerUrl = databaseUrl(admin, "act_test", "act_test_owner", secrets.act_test_owner);
const shadowUrl = databaseUrl(admin, "act_shadow", "act_migrate", secrets.act_migrate);
const adminAct = new URL(admin);
adminAct.pathname = "/act";

mkdirSync(resolve(root, ".superpowers/backups"), { recursive: true });
if (ci) {
  const dir = resolve(root, ".ci-db");
  mkdirSync(dir, { recursive: true });
  writeEnvFile(resolve(dir, "migrate.url"), { MIGRATE_DATABASE_URL: migrateUrl });
  writeEnvFile(resolve(dir, "test-owner.url"), { TEST_DATABASE_URL: testOwnerUrl });
  writeEnvFile(resolve(dir, "runtime.url"), { DATABASE_URL: runtimeTestUrl });
} else {
  writeEnvFile(resolve(root, ".env.admin"), { ADMIN_DATABASE_URL: adminAct.toString() });
  writeEnvFile(resolve(root, ".env.migrate"), {
    MIGRATE_DATABASE_URL: migrateUrl,
    SHADOW_DATABASE_URL: shadowUrl,
  });
  writeEnvFile(resolve(root, ".env.test"), {
    DATABASE_URL: runtimeTestUrl,
    TEST_DATABASE_URL: testOwnerUrl,
  });
  upsertEnv(
    resolve(root, ".env"),
    { DATABASE_URL: runtimeActUrl },
    ["MIGRATE_DATABASE_URL", "SHADOW_DATABASE_URL", "TEST_DATABASE_URL", "ADMIN_DATABASE_URL"],
  );
}
if (ci && process.env.GITHUB_ACTIONS === "true") {
  for (const secret of Object.values(secrets)) {
    console.log(`::add-mask::${secret}`);
  }
}
console.log(ci ? "bootstrapped CI roles and databases" : "bootstrapped local roles and databases");
