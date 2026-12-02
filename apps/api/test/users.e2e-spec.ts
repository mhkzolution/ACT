import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { hashRefreshToken } from "../src/auth/refresh-token";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const UNAUTHORIZED = { statusCode: 401, message: "Unauthorized" };
const INVALID = { statusCode: 400, message: "Invalid request" };
const NOT_FOUND = { statusCode: 404, message: "User not found" };
const EMAIL_CONFLICT = { statusCode: 409, message: "Email already exists" };
const VERSION_CONFLICT = { statusCode: 409, message: "Version conflict" };

describe("user listing and role catalog", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let adminToken = "";
  let adminId = "";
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
    adminId = admin.id;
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

  it("creates a normalized user and rejects a duplicate email", async () => {
    const password = "created-user-password";
    const email = uniqueEmail("created");
    const permissions = await prisma.rolePermission.count();
    const denied = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${csToken}`)
      .send({ email, password, role: "DOC" });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect(await prisma.rolePermission.count()).toBe(permissions);

    const created = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: ` ${email.toUpperCase()} `, password, role: "DOC" });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ email, role: "DOC", status: "active", version: 1 });
    expect(JSON.stringify(created.body)).not.toContain(password);
    expect(JSON.stringify(created.body)).not.toContain("passwordHash");
    createdEmails.push(email);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email }, include: { role: true } });
    expect(stored.role.code).toBe("DOC");
    expect(stored.passwordHash).not.toBe(password);
    const audit = await prisma.securityAuditEvent.findMany({ where: { targetId: stored.id } });
    expect(audit).toEqual([
      expect.objectContaining({
        actorUserId: adminId,
        action: "user.create",
        targetType: "user",
        targetId: stored.id,
      }),
    ]);
    expect(JSON.stringify(audit)).not.toContain(password);

    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email, password, role: "CS" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual(EMAIL_CONFLICT);
    expect(await prisma.securityAuditEvent.count({ where: { targetId: stored.id } })).toBe(1);
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", "active", "users-password-value");
    createdEmails.push(superAdmin.email);
    const superToken = await login(app, superAdmin.email, "users-password-value");
    const superCreated = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superToken}`)
      .send({ email: uniqueEmail("super-created"), password, role: "ADMIN" });
    expect(superCreated.status).toBe(200);
    expect(superCreated.body).toMatchObject({ role: "ADMIN", status: "active", version: 1 });
    createdEmails.push(superCreated.body.email as string);

    const invalid = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "not-an-email", password: "", role: "NOPE" });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual(INVALID);
  });

  it("updates an email once per version and rejects conflicts", async () => {
    const original = await createUser(prisma, "patch", "CS", "active", "users-password-value");
    createdEmails.push(original.email);
    const nextEmail = uniqueEmail("patched");
    const stale = await request(app.getHttpServer())
      .patch(`/api/v1/users/${original.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: nextEmail, version: 2 });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    expect(await prisma.user.findUnique({ where: { email: nextEmail } })).toBeNull();
    expect(await prisma.securityAuditEvent.count({ where: { targetId: original.id, action: "user.update" } })).toBe(0);

    const missing = await request(app.getHttpServer())
      .patch("/api/v1/users/00000000-0000-4000-8000-000000000099")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: nextEmail, version: 1 });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(NOT_FOUND);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/users/${original.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: ` ${nextEmail.toUpperCase()} `, version: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ email: nextEmail, version: 2, role: "CS", status: "active" });
    createdEmails.push(nextEmail);
    const audits = await prisma.securityAuditEvent.findMany({
      where: { targetId: original.id, action: "user.update" },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: adminId, targetType: "user" });

    const taken = await request(app.getHttpServer())
      .patch(`/api/v1/users/${original.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: adminId && (await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).email, version: 2 });
    expect(taken.status).toBe(409);
    expect(taken.body).toEqual(EMAIL_CONFLICT);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({
      email: nextEmail,
      version: 2,
    });

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/users/${original.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ email: uniqueEmail("race-a"), version: 2 }),
      request(app.getHttpServer())
        .patch(`/api/v1/users/${original.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ email: uniqueEmail("race-b"), version: 2 }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect([first.body, second.body].find((body) => body.statusCode === 409)).toEqual(VERSION_CONFLICT);
    const winner = [first, second].find((response) => response.status === 200);
    expect(winner?.body.version).toBe(3);
    createdEmails.push(winner?.body.email as string);
    const finalUser = await prisma.user.findUniqueOrThrow({ where: { id: original.id } });
    expect(finalUser.version).toBe(3);
    expect(await prisma.securityAuditEvent.count({ where: { targetId: original.id, action: "user.update" } })).toBe(2);
  });

  it("deactivates and activates a user without leaking tokens", async () => {
    const password = "users-password-value";
    const user = await createUser(prisma, "lifecycle", "CS", "active", password);
    const other = await createUser(prisma, "other-session", "DOC", "active", password);
    createdEmails.push(user.email, other.email);
    await redis.del(abuseIpKey("127.0.0.1"));
    const session = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: user.email, password });
    const otherSession = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: other.email, password });
    expect(session.status).toBe(200);
    const denied = await request(app.getHttpServer())
      .post(`/api/v1/users/${user.id}/deactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ version: 1 });
    expect(denied.status).toBe(403);
    const stale = await request(app.getHttpServer())
      .post(`/api/v1/users/${user.id}/deactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 9 });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    expect(
      await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(session.body.refreshToken as string) },
      }),
    ).toMatchObject({ revokedAt: null });
    expect(await prisma.securityAuditEvent.count({ where: { targetId: user.id, action: "user.deactivate" } })).toBe(0);

    const deactivated = await request(app.getHttpServer())
      .post(`/api/v1/users/${user.id}/deactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 1 });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body).toMatchObject({ status: "inactive", version: 2, role: "CS" });
    expect(JSON.stringify(deactivated.body)).not.toContain("passwordHash");
    expect(JSON.stringify(deactivated.body)).not.toContain(session.body.refreshToken);
    const revoked = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(session.body.refreshToken as string) },
    });
    expect(revoked.revokedAt).not.toBeNull();
    const kept = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(otherSession.body.refreshToken as string) },
    });
    expect(kept.revokedAt).toBeNull();
    const deactivateAudits = await prisma.securityAuditEvent.findMany({
      where: { targetId: user.id, action: "user.deactivate" },
    });
    expect(deactivateAudits).toHaveLength(1);
    expect(deactivateAudits[0]).toMatchObject({ actorUserId: adminId, targetType: "user" });
    expect(JSON.stringify(deactivateAudits)).not.toContain(password);

    const missing = await request(app.getHttpServer())
      .post("/api/v1/users/00000000-0000-4000-8000-000000000099/activate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 1 });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(NOT_FOUND);
    const activated = await request(app.getHttpServer())
      .post(`/api/v1/users/${user.id}/activate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 2 });
    expect(activated.status).toBe(200);
    expect(activated.body).toMatchObject({ status: "active", version: 3 });
    expect(
      (
        await prisma.refreshToken.findUniqueOrThrow({
          where: { tokenHash: hashRefreshToken(session.body.refreshToken as string) },
        })
      ).revokedAt,
    ).not.toBeNull();
    expect(await prisma.securityAuditEvent.count({ where: { targetId: user.id, action: "user.activate" } })).toBe(1);

    const changed = await request(app.getHttpServer())
      .put(`/api/v1/users/${user.id}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "DOC", version: 3 });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ role: "DOC", version: 4, status: "active" });
    expect(kept.revokedAt).toBeNull();
    expect(
      (
        await prisma.refreshToken.findUniqueOrThrow({
          where: { tokenHash: hashRefreshToken(otherSession.body.refreshToken as string) },
        })
      ).revokedAt,
    ).toBeNull();
    expect(await prisma.securityAuditEvent.count({ where: { targetId: user.id, action: "user.role" } })).toBe(1);
    const invalid = await request(app.getHttpServer())
      .put(`/api/v1/users/${user.id}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "NOPE", version: 4 });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual(INVALID);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ version: 4 });
  });

  it("authorizes the next request with the changed role on the same access token", async () => {
    const password = "users-password-value";
    const target = await createUser(prisma, "role-next-request", "ADMIN", "active", password);
    createdEmails.push(target.email);
    await redis.del(abuseIpKey("127.0.0.1"));
    const targetToken = await login(app, target.email, password);
    const before = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${targetToken}`);
    expect(before.status).toBe(200);

    const changed = await request(app.getHttpServer())
      .put(`/api/v1/users/${target.id}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "CS", version: 1 });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ role: "CS", version: 2, status: "active" });

    const after = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${targetToken}`);
    expect(after.status).toBe(403);
    expect(after.body).toEqual(FORBIDDEN);
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: target.id },
      include: { role: true },
    });
    expect(stored.version).toBe(2);
    expect(stored.role.code).toBe("CS");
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
