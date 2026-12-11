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
import { deleteUserByEmail, ownerDb } from "./test-owner";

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
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  }, 180_000);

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
    const items = await collectUsers(app, adminToken, { sort: "email", order: "asc" });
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
      .send(withProfile({ email: ` ${email.toUpperCase()} `, password, role: "DOC" }));
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ email, role: "DOC", status: "active", version: 1 });
    expect(JSON.stringify(created.body)).not.toContain(password);
    expect(JSON.stringify(created.body)).not.toContain("passwordHash");
    createdEmails.push(email);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email }, include: { role: true } });
    expect(stored.role.code).toBe("DOC");
    expect(stored.passwordHash).not.toBe(password);
    const audit = await (await ownerDb()).securityAuditEvent.findMany({ where: { targetId: stored.id } });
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
      .send(withProfile({ email, password, role: "CS" }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual(EMAIL_CONFLICT);
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: stored.id } })).toBe(1);
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", "active", "users-password-value");
    createdEmails.push(superAdmin.email);
    const superToken = await login(app, superAdmin.email, "users-password-value");
    const superCreated = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superToken}`)
      .send(withProfile({ email: uniqueEmail("super-created"), password, role: "ADMIN" }));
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
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: original.id, action: "user.update" } })).toBe(0);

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
    const audits = await (await ownerDb()).securityAuditEvent.findMany({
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
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: original.id, action: "user.update" } })).toBe(2);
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
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: user.id, action: "user.deactivate" } })).toBe(0);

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
    const deactivateAudits = await (await ownerDb()).securityAuditEvent.findMany({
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
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: user.id, action: "user.activate" } })).toBe(1);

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
    expect(await (await ownerDb()).securityAuditEvent.count({ where: { targetId: user.id, action: "user.role" } })).toBe(1);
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

  it("searches and filters in the database before pagination", async () => {
    const token = `filter-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const password = "users-password-value";
    const adminActive = await createUser(prisma, `${token}-admin-active`, "ADMIN", "active", password);
    const adminInactive = await createUser(prisma, `${token}-admin-inactive`, "ADMIN", "inactive", password);
    const csActive = await createUser(prisma, `${token}-cs-active`, "CS", "active", password);
    const docActive = await createUser(prisma, `${token}-doc-active`, "DOC", "active", password);
    const superActive = await createUser(prisma, `${token}-super-active`, "SUPER_ADMIN", "active", password);
    const literal = await createUser(prisma, `${token}-pre_post`, "CS", "active", password);
    const wildcardLookalike = await createUser(prisma, `${token}-prexpost`, "CS", "active", password);
    const percent = await createUser(prisma, `${token}-pre%post`, "DOC", "inactive", password);
    createdEmails.push(
      adminActive.email,
      adminInactive.email,
      csActive.email,
      docActive.email,
      superActive.email,
      literal.email,
      wildcardLookalike.email,
      percent.email,
    );

    const capped = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(capped.status).toBe(200);
    expect(capped.body.limit).toBe(100);
    const tooLarge = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ limit: 101 })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body).toEqual(INVALID);
    const badRole = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ role: "NOPE" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(badRole.status).toBe(400);
    expect(badRole.body).toEqual(INVALID);
    const badStatus = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ status: "paused" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(badStatus.status).toBe(400);
    expect(badStatus.body).toEqual(INVALID);
    const badSort = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ sort: "createdAt" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(badSort.status).toBe(400);
    expect(badSort.body).toEqual(INVALID);

    const unfiltered = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`);
    const blank = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: "", role: "", status: "" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(blank.status).toBe(200);
    expect(blank.body.total).toBe(unfiltered.body.total);

    const partial = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: token.toUpperCase(), limit: 1, page: 1 })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(partial.status).toBe(200);
    expect(partial.body.total).toBe(8);
    expect(partial.body.items).toHaveLength(1);
    expect(partial.body.page).toBe(1);
    expect(partial.body.limit).toBe(1);
    const second = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: token, limit: 1, page: 2, order: "asc" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(second.body.total).toBe(8);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(partial.body.items[0].id);

    for (const [role, email] of [
      ["SUPER_ADMIN", superActive.email],
      ["ADMIN", adminActive.email],
      ["CS", csActive.email],
      ["DOC", docActive.email],
    ] as const) {
      const filtered = await request(app.getHttpServer())
        .get("/api/v1/users")
        .query({ email: token, role })
        .set("Authorization", `Bearer ${adminToken}`);
      expect(filtered.status).toBe(200);
      expect(filtered.body.items.map((item: { email: string }) => item.email)).toContain(email);
      expect(filtered.body.items.every((item: { role: string }) => item.role === role)).toBe(true);
    }
    const active = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: token, status: "active" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(active.body.total).toBe(6);
    expect(active.body.items.every((item: { status: string }) => item.status === "active")).toBe(true);
    const inactive = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: token, status: "inactive" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(inactive.body.total).toBe(2);
    expect(inactive.body.items.every((item: { status: string }) => item.status === "inactive")).toBe(true);

    const combined = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: token, role: "ADMIN", status: "active" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(combined.body.total).toBe(1);
    expect(combined.body.items).toEqual([
      expect.objectContaining({ email: adminActive.email, role: "ADMIN", status: "active" }),
    ]);

    const underscore = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: `${token}-pre_post` })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(underscore.body.total).toBe(1);
    expect(underscore.body.items[0].email).toBe(literal.email);
    const percentSearch = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: `${token}-pre%post` })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(percentSearch.body.total).toBe(1);
    expect(percentSearch.body.items[0].email).toBe(percent.email);
    const absent = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email: `${token}-not-present` })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(absent.status).toBe(200);
    expect(absent.body.total).toBe(0);
    expect(absent.body.items).toEqual([]);

    const ascending = await collectUsers(app, adminToken, { email: token, sort: "email", order: "asc" });
    const descending = await collectUsers(app, adminToken, { email: token, sort: "email", order: "desc" });
    expect(ascending.map((item) => item.email)).toEqual([...ascending.map((item) => item.email)].sort((left, right) => left.localeCompare(right)));
    expect(descending.map((item) => item.email)).toEqual([...ascending.map((item) => item.email)].sort((left, right) => right.localeCompare(left)));
    expect(idsStayAscendingWhenEmailsTie(ascending)).toBe(true);
    expect(idsStayAscendingWhenEmailsTie(descending)).toBe(true);
  });

  it("rejects changes to another super admin and allows self management", async () => {
    const password = "users-password-value";
    const protectedAdmin = await createUser(prisma, "protected-super", "SUPER_ADMIN", "active", password);
    const actor = await createUser(prisma, "actor-super", "SUPER_ADMIN", "active", password);
    const selfRole = await createUser(prisma, "self-role-super", "SUPER_ADMIN", "active", password);
    const doc = await createUser(prisma, "doc-denied", "DOC", "active", password);
    createdEmails.push(protectedAdmin.email, actor.email, selfRole.email, doc.email);
    await redis.del(abuseIpKey("127.0.0.1"));
    const actorToken = await login(app, actor.email, password);
    const selfRoleToken = await login(app, selfRole.email, password);
    const protectedSession = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: protectedAdmin.email, password });
    expect(protectedSession.status).toBe(200);
    const docToken = await login(app, doc.email, password);
    const docDenied = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${docToken}`);
    expect(docDenied.status).toBe(403);
    expect(docDenied.body).toEqual(FORBIDDEN);

    const attempts = [
      ["patch", `/api/v1/users/${protectedAdmin.id}`, { email: uniqueEmail("taken"), version: 1 }],
      ["put", `/api/v1/users/${protectedAdmin.id}/role`, { role: "ADMIN", version: 1 }],
      ["post", `/api/v1/users/${protectedAdmin.id}/activate`, { version: 1 }],
      ["post", `/api/v1/users/${protectedAdmin.id}/deactivate`, { version: 1 }],
    ] as const;
    for (const token of [adminToken, actorToken]) {
      for (const [method, path, body] of attempts) {
        const before = await accountState(protectedAdmin.id);
        const response = await request(app.getHttpServer())[method](path)
          .set("Authorization", `Bearer ${token}`)
          .send(body);
        expect(response.status).toBe(403);
        expect(response.body).toEqual(FORBIDDEN);
        expect(await accountState(protectedAdmin.id)).toEqual(before);
      }
    }
    const protectedTokenRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(protectedSession.body.refreshToken as string) },
    });
    expect(protectedTokenRow.revokedAt).toBeNull();

    const stale = await request(app.getHttpServer())
      .patch(`/api/v1/users/${protectedAdmin.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: uniqueEmail("stale-super"), version: 9 });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    const missing = await request(app.getHttpServer())
      .patch("/api/v1/users/00000000-0000-4000-8000-000000000099")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: uniqueEmail("missing-super"), version: 1 });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(NOT_FOUND);

    const ownEmail = uniqueEmail("actor-own");
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/users/${actor.id}`)
      .set("Authorization", `Bearer ${actorToken}`)
      .send({ email: ownEmail, version: 1 });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ email: ownEmail, role: "SUPER_ADMIN", version: 2 });
    createdEmails.push(ownEmail);
    const activated = await request(app.getHttpServer())
      .post(`/api/v1/users/${actor.id}/activate`)
      .set("Authorization", `Bearer ${actorToken}`)
      .send({ version: 2 });
    expect(activated.status).toBe(200);
    expect(activated.body).toMatchObject({ status: "active", role: "SUPER_ADMIN", version: 3 });
    const deactivated = await request(app.getHttpServer())
      .post(`/api/v1/users/${actor.id}/deactivate`)
      .set("Authorization", `Bearer ${actorToken}`)
      .send({ version: 3 });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body).toMatchObject({ status: "inactive", role: "SUPER_ADMIN", version: 4 });
    const changedOwnRole = await request(app.getHttpServer())
      .put(`/api/v1/users/${selfRole.id}/role`)
      .set("Authorization", `Bearer ${selfRoleToken}`)
      .send({ role: "ADMIN", version: 1 });
    expect(changedOwnRole.status).toBe(200);
    expect(changedOwnRole.body).toMatchObject({ role: "ADMIN", version: 2 });

    const createdSuper = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(withProfile({ email: uniqueEmail("created-super"), password, role: "SUPER_ADMIN" }));
    expect(createdSuper.status).toBe(200);
    expect(createdSuper.body).toMatchObject({ role: "SUPER_ADMIN", status: "active" });
    createdEmails.push(createdSuper.body.email as string);
    const ordinary = await createUser(prisma, "promote-me", "CS", "active", password);
    createdEmails.push(ordinary.email);
    const promoted = await request(app.getHttpServer())
      .put(`/api/v1/users/${ordinary.id}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "SUPER_ADMIN", version: 1 });
    expect(promoted.status).toBe(200);
    expect(promoted.body).toMatchObject({ role: "SUPER_ADMIN", version: 2 });
  });

  it("requires and trims profile names, returns them, and updates them with the version", async () => {
    const password = "profile-password-value";
    const email = uniqueEmail("profile");
    const missingFirst = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ lastName: "Lovelace", nickname: "Addy", email, password, role: "CS" });
    expect(missingFirst.status).toBe(400);
    expect(missingFirst.body).toEqual(INVALID);
    const missingLast = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "Ada", nickname: "Addy", email, password, role: "CS" });
    expect(missingLast.status).toBe(400);
    expect(missingLast.body).toEqual(INVALID);
    const missingNickname = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "Ada", lastName: "Lovelace", email, password, role: "CS" });
    expect(missingNickname.status).toBe(400);
    expect(missingNickname.body).toEqual(INVALID);
    const blank = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(withProfile({ firstName: "   ", email, password, role: "CS" }));
    expect(blank.status).toBe(400);
    expect(blank.body).toEqual(INVALID);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();

    const created = await request(app.getHttpServer())
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(withProfile({
        firstName: "  Ada  ",
        lastName: "  Lovelace  ",
        nickname: "  Addy  ",
        email,
        password,
        role: "CS",
      }));
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      email,
      firstName: "Ada",
      lastName: "Lovelace",
      nickname: "Addy",
      role: "CS",
      version: 1,
    });
    expect(JSON.stringify(created.body)).not.toContain(password);
    createdEmails.push(email);
    const listed = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ email, limit: 20 })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toEqual([
      expect.objectContaining({ email, firstName: "Ada", lastName: "Lovelace", nickname: "Addy" }),
    ]);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/users/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        email,
        version: 1,
        firstName: "  Grace  ",
        lastName: "  Hopper  ",
        nickname: "  Amazing  ",
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      firstName: "Grace",
      lastName: "Hopper",
      nickname: "Amazing",
      email,
      version: 2,
    });
    const stale = await request(app.getHttpServer())
      .patch(`/api/v1/users/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email, version: 1, firstName: "Ignored", lastName: "Ignored", nickname: "Ignored" });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: created.body.id as string } });
    expect(stored).toMatchObject({ firstName: "Grace", lastName: "Hopper", nickname: "Amazing", version: 2 });
    expect(JSON.stringify(stored)).not.toContain(password);
  });
});

async function collectUsers(
  app: NestExpressApplication,
  token: string,
  query: Record<string, string>,
): Promise<Array<{ id: string; email: string; role: string; status: string; version: number }>> {
  const first = await request(app.getHttpServer())
    .get("/api/v1/users")
    .query({ ...query, page: 1, limit: 100 })
    .set("Authorization", `Bearer ${token}`);
  expect(first.status).toBe(200);
  const items = [...(first.body.items as Array<{ id: string; email: string; role: string; status: string; version: number }>)];
  const pageCount = Math.ceil(first.body.total / 100);
  for (let page = 2; page <= pageCount; page += 1) {
    const next = await request(app.getHttpServer())
      .get("/api/v1/users")
      .query({ ...query, page, limit: 100 })
      .set("Authorization", `Bearer ${token}`);
    expect(next.status).toBe(200);
    items.push(...next.body.items);
  }
  expect(items).toHaveLength(first.body.total);
  return items;
}

function idsStayAscendingWhenEmailsTie(items: Array<{ id: string; email: string }>): boolean {
  for (let index = 1; index < items.length; index += 1) {
    const previous = items[index - 1];
    const current = items[index];
    if (previous?.email === current?.email && previous.id.localeCompare(current.id) > 0) {
      return false;
    }
  }
  return true;
}

async function accountState(id: string): Promise<{
  email: string;
  role: string;
  status: string;
  version: number;
  tokens: Array<{ id: string; revokedAt: string | null }>;
  auditCount: number;
}> {
  const database = await ownerDb();
  const user = await database.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
  const tokens = await database.refreshToken.findMany({ where: { userId: id }, orderBy: { id: "asc" } });
  const auditCount = await database.securityAuditEvent.count({ where: { targetId: id } });
  return {
    email: user.email,
    role: user.role.code,
    status: user.status,
    version: user.version,
    tokens: tokens.map((token) => ({ id: token.id, revokedAt: token.revokedAt?.toISOString() ?? null })),
    auditCount,
  };
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

function withProfile(body: Record<string, unknown>): Record<string, unknown> {
  return { firstName: "Ada", lastName: "Lovelace", nickname: "Addy", ...body };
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
