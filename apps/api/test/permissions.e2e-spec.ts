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
import { effectivePermission, type PermissionEffect, type RolePermissionRow } from "../src/permissions/effective-permission";
import { PermissionMetadataModule } from "../src/permissions/permission-metadata.fixture";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteUserByEmail, ownerDb } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const UNAUTHORIZED = { statusCode: 401, message: "Unauthorized" };

describe("permission inspection", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let superToken = "";
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, PermissionMetadataModule] })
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
    const password = "permissions-password-value";
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", password);
    const admin = await createUser(prisma, "admin", "ADMIN", password);
    const cs = await createUser(prisma, "cs", "CS", password);
    const doc = await createUser(prisma, "doc", "DOC", password);
    createdEmails.push(superAdmin.email, admin.email, cs.email, doc.email);
    superToken = await login(app, superAdmin.email, password);
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
  });

  afterAll(async () => {
    for (const email of createdEmails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("requires an access token and security.manage", async () => {
    const anonymous = await request(app.getHttpServer()).get("/api/v1/permissions");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual(UNAUTHORIZED);
    for (const token of [adminToken, csToken, docToken]) {
      const denied = await request(app.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${token}`);
      expect(denied.status).toBe(403);
      expect(denied.body).toEqual(FORBIDDEN);
    }
  });

  it("returns the registry and effective effects for a super admin", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/permissions")
      .set("Authorization", `Bearer ${superToken}`);
    expect(response.status).toBe(200);
    const expected = await expectedBody(prisma);
    expect(response.body).toEqual(expected);
    const permissions = response.body.permissions as Array<{
      key: string;
      effects: Array<{ role: string; effect: string }>;
    }>;
    expect(permissions).toHaveLength(await prisma.permission.count());
    expect(new Set(permissions.flatMap((permission) => permission.effects.map((effect) => effect.role))).size).toBe(
      await prisma.role.count(),
    );
    expect(JSON.stringify(response.body)).not.toContain("missing");
    expect(effectFor(permissions, "destination_history.export")).toEqual([
      { role: "ADMIN", effect: "deny" },
      { role: "CS", effect: "deny" },
      { role: "DOC", effect: "deny" },
      { role: "SUPER_ADMIN", effect: "deny" },
    ]);
    expect(effectFor(permissions, "users.manage")).toEqual([
      { role: "ADMIN", effect: "manage" },
      { role: "SUPER_ADMIN", effect: "manage" },
    ]);
    expect(effectFor(permissions, "security.manage")).toEqual([{ role: "SUPER_ADMIN", effect: "manage" }]);
    expect(permissions.map((permission) => permission.key)).toEqual(
      [...permissions.map((permission) => permission.key)].sort(compareCodePoint),
    );
  });

  it("lets SUPER_ADMIN read permissions when security.manage is deny or missing", async () => {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "security.manage" } });
    const where = { roleId_permissionId: { roleId: role.id, permissionId: permission.id } };
    const owner = await ownerDb();
    const original = await owner.rolePermission.findUniqueOrThrow({ where });
    try {
      await owner.rolePermission.update({ where, data: { effect: "deny" } });
      const deniedStored = await request(app.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${superToken}`);
      expect(deniedStored.status).toBe(200);
      const session = await request(app.getHttpServer())
        .get("/api/v1/auth/session")
        .set("Authorization", `Bearer ${superToken}`);
      expect(session.status).toBe(200);
      expect(session.body.user.role).toBe("SUPER_ADMIN");
      expect(session.body.permissions["security.manage"]).toBe("deny");
      expect(session.body.permissions["destination_history.export"]).toBe("deny");
      await owner.rolePermission.delete({ where });
      const missing = await request(app.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${superToken}`);
      expect(missing.status).toBe(200);
      const adminDenied = await request(app.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(adminDenied.status).toBe(403);
    } finally {
      await owner.rolePermission.upsert({
        where,
        update: { effect: original.effect },
        create: { roleId: role.id, permissionId: permission.id, effect: original.effect },
      });
    }
  });

  it("rejects an inactive SUPER_ADMIN login", async () => {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
    const email = uniqueEmail("inactive-super");
    createdEmails.push(email);
    await prisma.user.create({
      data: {
        email,
        passwordHash: await hashPassword("permissions-password-value"),
        roleId: role.id,
        status: "inactive",
      },
    });
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: "permissions-password-value" });
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ statusCode: 401, message: "Invalid email or password" });
    expect(response.body.accessToken).toBeUndefined();
  });

  it("reflects a role permission change on the next request", async () => {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOC" } });
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "booking.view" } });
    const where = { roleId_permissionId: { roleId: role.id, permissionId: permission.id } };
    const original = await prisma.rolePermission.findUniqueOrThrow({ where });
    const owner = await ownerDb();
    await owner.rolePermission.update({ where, data: { effect: "deny" } });
    try {
      const response = await request(app.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${superToken}`);
      expect(response.status).toBe(200);
      expect(effectFor(response.body.permissions, "booking.view")).toContainEqual({ role: "DOC", effect: "deny" });
    } finally {
      await owner.rolePermission.update({ where, data: { effect: original.effect } });
    }
  });

  it("fails closed for missing and empty permission metadata", async () => {
    const missing = await request(app.getHttpServer())
      .get("/api/v1/permission-metadata-missing")
      .set("Authorization", `Bearer ${superToken}`);
    expect(missing.status).toBe(403);
    expect(missing.body).toEqual(FORBIDDEN);
    const empty = await request(app.getHttpServer())
      .get("/api/v1/permission-metadata-empty")
      .set("Authorization", `Bearer ${superToken}`);
    expect(empty.status).toBe(403);
    expect(empty.body).toEqual(FORBIDDEN);
  });

  it("does not add booking or spare space routes", async () => {
    const bookings = await request(app.getHttpServer())
      .get("/api/v1/bookings")
      .set("Authorization", `Bearer ${superToken}`);
    const spareSpace = await request(app.getHttpServer())
      .get("/api/v1/spare-space")
      .set("Authorization", `Bearer ${superToken}`);
    expect(bookings.status).toBe(404);
    expect(spareSpace.status).toBe(404);
  });
});

async function expectedBody(prisma: PrismaService): Promise<{
  permissions: Array<{ key: string; resource: string; action: string; effects: Array<{ role: string; effect: PermissionEffect }> }>;
}> {
  const [permissions, roles, grants] = await Promise.all([
    prisma.permission.findMany(),
    prisma.role.findMany(),
    prisma.rolePermission.findMany({ include: { role: true, permission: true } }),
  ]);
  const rows: RolePermissionRow[] = grants.map((grant) => ({
    roleCode: grant.role.code,
    permissionKey: grant.permission.key,
    effect: grant.effect,
  }));
  const sortedRoles = [...roles].sort((left, right) => compareCodePoint(left.code, right.code));
  return {
    permissions: [...permissions]
      .sort((left, right) => compareCodePoint(left.key, right.key))
      .map((permission) => ({
        key: permission.key,
        resource: permission.resource,
        action: permission.action,
        effects: sortedRoles.flatMap((role) => {
          const effect = effectivePermission(rows, role.code, permission.key);
          return effect === "missing" ? [] : [{ role: role.code, effect }];
        }),
      })),
  };
}

function effectFor(
  permissions: Array<{ key: string; effects: Array<{ role: string; effect: string }> }>,
  key: string,
): Array<{ role: string; effect: string }> {
  return permissions.find((permission) => permission.key === key)?.effects ?? [];
}

function compareCodePoint(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftPoints[index]?.codePointAt(0) ?? 0) - (rightPoints[index]?.codePointAt(0) ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return leftPoints.length - rightPoints.length;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

function uniqueEmail(label: string): string {
  return `permissions-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  password: string,
): Promise<{ email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = uniqueEmail(label);
  await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { email };
}
