import { config } from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { parseEnv } from "../config/env.schema";
import { hashPassword } from "./password-hasher";

export function readBootstrapCredentials(source: NodeJS.ProcessEnv): {
  email: string;
  password: string;
} {
  const email = source.ACT_BOOTSTRAP_EMAIL?.trim().toLowerCase() ?? "";
  const password = source.ACT_BOOTSTRAP_PASSWORD ?? "";
  if (!email || !password) {
    throw new Error("ACT_BOOTSTRAP_EMAIL and ACT_BOOTSTRAP_PASSWORD are required");
  }
  return { email, password };
}

export async function bootstrapSuperAdmin(
  prisma: PrismaClient,
  credentials: { email: string; password: string },
): Promise<void> {
  const email = credentials.email.trim().toLowerCase();
  if (!email || credentials.password.length === 0) {
    throw new Error("ACT_BOOTSTRAP_EMAIL and ACT_BOOTSTRAP_PASSWORD are required");
  }
  const passwordHash = await hashPassword(credentials.password);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('act-super-admin-bootstrap')::bigint)`;
    const existing = await tx.user.count({
      where: { role: { code: "SUPER_ADMIN" } },
    });
    if (existing > 0) {
      throw new Error("Super Admin already exists");
    }
    const role = await tx.role.findUnique({ where: { code: "SUPER_ADMIN" } });
    if (!role) {
      throw new Error("Super Admin role is not seeded");
    }
    await tx.user.create({
      data: {
        email,
        passwordHash,
        roleId: role.id,
        status: "active",
      },
    });
  });
}

async function main(): Promise<void> {
  config({ path: resolve(process.cwd(), "../../.env") });
  const env = parseEnv(process.env);
  const credentials = readBootstrapCredentials(process.env);
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });
  try {
    await bootstrapSuperAdmin(prisma, credentials);
    process.stdout.write("Super Admin bootstrap completed.\n");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Super Admin bootstrap failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("bootstrap-super-admin.ts") || entry.endsWith("bootstrap-super-admin.js")) {
  void main();
}
