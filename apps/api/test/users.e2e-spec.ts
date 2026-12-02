import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const UNAUTHORIZED = { statusCode: 401, message: "Unauthorized" };
const INVALID = { statusCode: 400, message: "Invalid request" };

describe("user listing and role catalog", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let adminToken = "";
  let csToken = "";
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {})
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
    await redis.del(abuseIpKey("127.0.0.1"));
    const password = "users-password-value";
    const admin = await createUser(prisma, "admin", "ADMIN", "active", password);
    const cs = await createUser(prisma, "cs", "CS", "active", password);
    createdEmails.push(admin.email, cs.email);
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
  });

  afterAll(async () => {
    for (const email of createdEmails) {
      await removeUser(prisma, email);
    }
    await redis.quit();
    await app.close();
  });

  it("requires an access token and users.manage", async () => {
    const anonymous = await request(app.getHttpServer()).get("/api/v1/users");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual(UNAUTHORIZED);
    const denied = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${csToken}`);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const before = await prisma.rolePermission.count();
    expect(before).toBe(await prisma.rolePermission.count());
  });

  it("lists users with the default page, limit, and email then id order", async () => {
    const first = await createUser(prisma, "zeta", "DOC", "active", "users-password-value");
    const second = await createUser(prisma, "alpha", "CS", "inactive", "users-password-value");
    createdEmails.push(first.email, second.email);
    const response = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.page).toBe(1);
    expect(response.body.limit).toBe(20);
    expect(response.body.total).toBeGreaterThanOrEqual(2);
    expect(response.body.items.length).toBe(Math.min(20, response.body.total));
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    const page = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ limit: response.body.total, sort: "email", order: "asc" })
      .set("Authorization", `Bearer ${adminToken}`);
    const items = page.body.items as Array<{ id: string; email: string; role: string; status: string; version: number }>;
    const sorted = [...items].sort((left, right) => left.email.localeCompare(right.email) || left.id.localeCompare(right.id));
    expect(items.map((item) => item.id)).toEqual(sorted.map((item) => item.id));
    const alpha = items.find((item) => item.email === second.email);
    const zeta = items.find((item) => item.email === first.email);
    expect(alpha).toMatchObject({ role: "CS", status: "inactive", version: 1 });
    expect(zeta).toMatchObject({ role: "DOC", status: "active", version: 1 });
    expect(items.findIndex((item) => item.email === second.email)).toBeLessThan(
      items.findIndex((item) => item.email === first.email),
    );
    const firstPage = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ page: 1, limit: 1 })
      .set("Authorization", `Bearer ${adminToken}`);
    const secondPage = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ page: 2, limit: 1 })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(firstPage.body.items).toHaveLength(1);
    expect(secondPage.body.items).toHaveLength(1);
    expect(firstPage.body.items[0].id).not.toBe(secondPage.body.items[0].id);
  });

  it("rejects an invalid list query", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ limit: 0, sort: "role", order: "sideways" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(400);
    expect(response.body).toEqual(INVALID);
  });

  it("returns the four seeded roles only to a user manager", async () => {
    const anonymous = await request(app.getHttpServer()).get("/api/v1/roles");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual(UNAUTHORIZED);
    const denied = await request(app.getHttpServer())
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${csToken}`);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const response = await request(app.getHttpServer())
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      { code: "ADMIN", name: "Admin" },
      { code: "CS", name: "CS" },
      { code: "DOC", name: "DOC" },
      { code: "SUPER_ADMIN", name: "Super Admin" },
    ]);
  });
});

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

function uniqueEmail(label: string): string {
  return `users-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  status: "active" | "inactive",
  password: string,
): Promise<{ id: string; email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = uniqueEmail(label);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      roleId: role.id,
      status,
    },
  });
  return { id: user.id, email };
}

async function removeUser(prisma: PrismaService, email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return;
  }
  await prisma.securityAuditEvent.deleteMany({
    where: { OR: [{ actorUserId: user.id }, { targetId: user.id }] },
  });
  await prisma.refreshToken.updateMany({
    where: { userId: user.id },
    data: { replacedById: null },
  });
  await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });
}
