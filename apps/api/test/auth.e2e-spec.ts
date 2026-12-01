import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import { decodeJwt, SignJWT } from "jose";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_TOKEN_TTL_SECONDS } from "../src/auth/access-token";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { AbuseRedisService } from "../src/auth/abuse-redis.service";
import { AuthService } from "../src/auth/auth.service";
import { bootstrapSuperAdmin, readBootstrapCredentials } from "../src/auth/bootstrap-super-admin";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashRefreshToken } from "../src/auth/refresh-token";
import { hashPassword, verifyPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";

const REFRESH_TTL_MS = 12 * 60 * 60 * 1000;

describe("authentication core", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {})
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    expect(app.get(AbuseRedisService).state).toBe("READY");
    redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
  });

  beforeEach(async () => {
    await redis.del(abuseIpKey("127.0.0.1"));
  });

  afterAll(async () => {
    for (const email of createdEmails) {
      await removeUser(prisma, email);
    }
    await redis.quit();
    await app.close();
  });

  it("bootstraps one Super Admin and does not create a default account", async () => {
    expect(() => readBootstrapCredentials({})).toThrow(/ACT_BOOTSTRAP_EMAIL/);
    const before = await prisma.user.count({ where: { role: { code: "SUPER_ADMIN" } } });
    const email = uniqueEmail("bootstrap");
    const password = `bootstrap-${email}`;
    createdEmails.push(email);
    if (before === 0) {
      await bootstrapSuperAdmin(prisma, { email, password });
      const user = await prisma.user.findUniqueOrThrow({
        where: { email },
        include: { role: true },
      });
      expect(user.role.code).toBe("SUPER_ADMIN");
      expect(user.passwordHash).not.toBe(password);
      expect(await verifyPassword(user.passwordHash, password)).toBe(true);
      await expect(bootstrapSuperAdmin(prisma, { email: uniqueEmail("second"), password })).rejects.toThrow(
        /already exists/,
      );
      expect(await prisma.user.count({ where: { role: { code: "SUPER_ADMIN" } } })).toBe(1);
    } else {
      await expect(bootstrapSuperAdmin(prisma, { email, password })).rejects.toThrow(/already exists/);
      expect(await prisma.user.count({ where: { role: { code: "SUPER_ADMIN" } } })).toBe(before);
    }
    const stored = await prisma.user.findMany({ select: { passwordHash: true } });
    expect(stored.some((user) => user.passwordHash === "password" || user.passwordHash === "admin")).toBe(
      false,
    );
  });

  it("logs in an active user and rejects invalid or inactive credentials", async () => {
    const password = "login-password-value";
    const user = await createUser(prisma, "login", "CS", "active", password);
    createdEmails.push(user.email);
    const success = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email.toUpperCase(), password });
    expect(success.status).toBe(200);
    expect(success.headers["set-cookie"]).toBeUndefined();
    expect(success.body.expiresIn).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(success.body.user).toMatchObject({ email: user.email, role: "CS", status: "active" });
    expect(success.body.accessToken.includes("booking")).toBe(false);
    const claims = decodeJwt(success.body.accessToken as string);
    expect(claims.tokenType).toBe("access");
    expect(claims.sub).toBe(user.id);
    expect(claims.exp! - claims.iat!).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(claims).not.toHaveProperty("permissions");
    expect(claims).not.toHaveProperty("role");
    const stored = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(success.body.refreshToken as string) },
    });
    expect(stored.tokenHash).not.toBe(success.body.refreshToken);
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now() + REFRESH_TTL_MS - 10_000);
    expect(stored.expiresAt.getTime()).toBeLessThan(Date.now() + REFRESH_TTL_MS + 10_000);

    const invalid = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password: "nope" });
    const unknown = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: uniqueEmail("missing"), password });
    expect(invalid.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(invalid.body).toEqual(unknown.body);
    expect(JSON.stringify(invalid.body).toLowerCase()).not.toContain("inactive");

    const inactive = await createUser(prisma, "inactive", "DOC", "inactive", password);
    createdEmails.push(inactive.email);
    const inactiveLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: inactive.email, password });
    expect(inactiveLogin.status).toBe(401);
    expect(inactiveLogin.body).toEqual(invalid.body);
  });

  it("rejects a bad signature, an expired access token, and an inactive user", async () => {
    const password = "guard-password-value";
    const user = await createUser(prisma, "guard", "CS", "active", password);
    createdEmails.push(user.email);
    const login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password });
    const token = login.body.accessToken as string;
    const session = await request(app.getHttpServer())
      .get("/api/v1/auth/session")
      .set("Authorization", `Bearer ${token}`);
    expect(session.status).toBe(200);
    expect(session.body.permissions["booking.update"]).toBe("manage");

    const bookingUpdate = await prisma.permission.findUniqueOrThrow({
      where: { key: "booking.update" },
    });
    await prisma.rolePermission.update({
      where: {
        roleId_permissionId: {
          roleId: user.roleId,
          permissionId: bookingUpdate.id,
        },
      },
      data: { effect: "deny" },
    });
    try {
      const reread = await request(app.getHttpServer())
        .get("/api/v1/auth/session")
        .set("Authorization", `Bearer ${token}`);
      expect(reread.body.permissions["booking.update"]).toBe("deny");
    } finally {
      await prisma.rolePermission.update({
        where: {
          roleId_permissionId: {
            roleId: user.roleId,
            permissionId: bookingUpdate.id,
          },
        },
        data: { effect: "manage" },
      });
    }

    const tampered = `${token.slice(0, -2)}aa`;
    const badSignature = await request(app.getHttpServer())
      .get("/api/v1/auth/session")
      .set("Authorization", `Bearer ${tampered}`);
    expect(badSignature.status).toBe(401);

    const expired = await new SignJWT({ tokenType: "access" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const expiredResponse = await request(app.getHttpServer())
      .get("/api/v1/auth/session")
      .set("Authorization", `Bearer ${expired}`);
    expect(expiredResponse.status).toBe(401);

    await app.get(AuthService).deactivateUser(user.id);
    const inactive = await request(app.getHttpServer())
      .get("/api/v1/auth/session")
      .set("Authorization", `Bearer ${token}`);
    expect(inactive.status).toBe(401);
    const activeTokens = await prisma.refreshToken.count({
      where: { userId: user.id, revokedAt: null },
    });
    expect(activeTokens).toBe(0);
  });

  it("rotates refresh tokens, preserves absolute expiry, and revokes every session on reuse", async () => {
    const password = "refresh-password-value";
    const user = await createUser(prisma, "refresh", "ADMIN", "active", password);
    createdEmails.push(user.email);
    const login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password });
    const first = login.body.refreshToken as string;
    const rotated = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: first });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(first);
    const firstRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(first) },
    });
    const secondRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(rotated.body.refreshToken as string) },
    });
    expect(secondRow.expiresAt.toISOString()).toBe(firstRow.expiresAt.toISOString());
    expect(firstRow.revokedAt).not.toBeNull();

    const reuse = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: first });
    expect(reuse.status).toBe(401);
    const active = await prisma.refreshToken.count({
      where: { userId: user.id, revokedAt: null },
    });
    expect(active).toBe(0);
    const reusedReplacement = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: rotated.body.refreshToken });
    expect(reusedReplacement.status).toBe(401);
  });

  it("treats concurrent refresh of one token as a single claim", async () => {
    const password = "concurrent-password-value";
    const user = await createUser(prisma, "concurrent", "ADMIN", "active", password);
    createdEmails.push(user.email);
    const login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password });
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: login.body.refreshToken }),
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: login.body.refreshToken }),
    ]);
    const successes = [first, second].filter((response) => response.status === 200);
    expect(successes.length).toBeLessThanOrEqual(1);
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  });

  it("does not store a refresh token when deactivation commits first", async () => {
    const password = "race-password-value";
    const user = await createUser(prisma, "race", "CS", "active", password);
    createdEmails.push(user.email);
    let markLocked!: () => void;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    let deactivate!: () => void;
    const deactivation = new Promise<void>((resolve) => {
      deactivate = resolve;
    });
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = CAST(${user.id} AS uuid) FOR UPDATE`;
        markLocked();
        await deactivation;
        await tx.user.update({ where: { id: user.id }, data: { status: "inactive" } });
        await tx.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      },
      { maxWait: 20_000, timeout: 20_000 },
    );
    await locked;
    const loginPromise = Promise.resolve(
      request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: user.email, password }),
    );
    try {
      await waitForUserRowLock(prisma);
    } catch (error) {
      deactivate();
      await holder;
      throw error;
    }
    deactivate();
    const [login] = await Promise.all([loginPromise, holder]);
    expect(login.status).toBe(401);
    expect(login.body.message).toBe("Invalid email or password");
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  }, 20_000);

  it("revokes only the presented session and allows a repeated logout", async () => {
    const password = "logout-password-value";
    const user = await createUser(prisma, "logout", "ADMIN", "active", password);
    createdEmails.push(user.email);
    const first = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password });
    const second = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: user.email, password });
    const logout = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .send({ refreshToken: first.body.refreshToken });
    expect(logout.status).toBe(204);
    expect(logout.text).toBe("");
    const again = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .send({ refreshToken: first.body.refreshToken });
    expect(again.status).toBe(204);
    const other = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: second.body.refreshToken });
    expect(other.status).toBe(200);
  });
});

async function waitForUserRowLock(prisma: PrismaService): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<Array<{ waiting: number }>>`
      SELECT COUNT(*)::int AS waiting
      FROM pg_locks
      WHERE NOT granted
        AND locktype = 'transactionid'
    `;
    if (Number(rows[0]?.waiting ?? 0) > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("login did not wait on the user row");
}

function uniqueEmail(label: string): string {
  return `auth-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  status: "active" | "inactive",
  password: string,
): Promise<{ id: string; email: string; roleId: string }> {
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
  return { id: user.id, email, roleId: role.id };
}

async function removeUser(prisma: PrismaService, email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return;
  }
  await prisma.refreshToken.updateMany({
    where: { userId: user.id },
    data: { replacedById: null },
  });
  await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });
}
