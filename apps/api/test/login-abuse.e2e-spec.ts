import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { abuseEmailHmac } from "../src/auth/abuse-hmac";
import { ABUSE_WINDOW_MS, abuseEmailKey, abuseIpKey, type EmailAdmission, type EmailWrite, type IpAdmission } from "../src/auth/abuse-redis";
import { AbuseRedisService } from "../src/auth/abuse-redis.service";
import { LOGIN_SLEEPER, type LoginSleeper } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { parseEnv } from "../src/config/env.schema";
import { PrismaService } from "../src/prisma/prisma.service";

process.env.TRUSTED_PROXY_CIDRS = "127.0.0.1/32,::1/128";
process.env.ABUSE_HMAC_ACTIVE_KEY_VERSION = "2";
process.env.ABUSE_HMAC_SECRET_V2 = "second-test-abuse-hmac-secret-value-02";

const AUTH_FAILURE = { statusCode: 401, message: "Invalid email or password" };
const UNAVAILABLE = { statusCode: 503, message: "Service unavailable" };
const INVALID = { statusCode: 400, message: "Invalid request" };

describe("login abuse protection", () => {
  let app: NestExpressApplication;
  let realApp: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const createdEmails: string[] = [];
  const delays: number[] = [];
  let beforeSleep: (delayMs: number) => Promise<void> = async () => {};

  const sleeper: LoginSleeper = async (delayMs) => {
    delays.push(delayMs);
    await beforeSleep(delayMs);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(sleeper)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    expect(app.get(AbuseRedisService).state).toBe("READY");

    const realModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    realApp = realModule.createNestApplication();
    configureApp(realApp);
    await realApp.init();
    expect(realApp.get(AbuseRedisService).state).toBe("READY");

    redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
  });

  beforeEach(() => {
    delays.length = 0;
    beforeSleep = async () => {};
  });

  afterAll(async () => {
    for (const email of createdEmails) {
      await removeUser(prisma, email);
    }
    const keys = await redis.keys("act:abuse:v1:*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.quit();
    await app.close();
    await realApp.close();
  });

  it("admits 30 requests and rejects the 31st with a recalculated Retry-After", async () => {
    const ip = "203.0.113.31";
    const user = await createUser(prisma, "ip-limit", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const admitted = await post(app, ip, {});
      expect(admitted.status).toBe(400);
      expect(admitted.body).toEqual(INVALID);
    }
    expect(await redis.zcard(abuseIpKey(ip))).toBe(30);

    const blocked = await post(app, ip, { email: user.email, password: "wrong-password" });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ statusCode: 429, message: "Too many requests" });
    const firstRetry = Number(blocked.headers["retry-after"]);
    expect(Number.isInteger(firstRetry)).toBe(true);
    expect(firstRetry).toBeGreaterThan(60);
    expect(await redis.zcard(abuseIpKey(ip))).toBe(31);
    expect(await redis.exists(emailKeys(user.email).active)).toBe(0);
    expect(await redis.exists(emailKeys(user.email).previous!)).toBe(0);
    expect(delays).toEqual([]);

    const oldest = await redis.zrange(abuseIpKey(ip), 0, 2);
    const aged = Date.now() - ABUSE_WINDOW_MS + 4_000;
    for (const member of oldest) {
      await redis.zadd(abuseIpKey(ip), aged, member);
    }
    const again = await post(app, ip, {});
    const secondRetry = Number(again.headers["retry-after"]);
    expect(again.status).toBe(429);
    expect(secondRetry).toBeGreaterThanOrEqual(1);
    expect(secondRetry).toBeLessThanOrEqual(5);
    expect(secondRetry).toBeLessThan(firstRetry);
  }, 20_000);

  it("gives concurrent requests at most 30 admissions for one IP", async () => {
    const ip = "203.0.113.40";
    const responses = await Promise.all(
      Array.from({ length: 40 }, () => post(app, ip, { email: "not-an-email" })),
    );
    const admitted = responses.filter((response) => response.status === 400);
    const rejected = responses.filter((response) => response.status === 429);
    expect(admitted).toHaveLength(30);
    expect(rejected).toHaveLength(10);
    expect(rejected.every((response) => response.headers["retry-after"])).toBe(true);
    expect(await redis.zcard(abuseIpKey(ip))).toBe(40);
    expect(delays).toEqual([]);
  }, 20_000);

  it("ignores X-Real-IP and rejects an all-trusted forwarding chain before Redis", async () => {
    const forwarded = "203.0.113.44";
    const user = await createUser(prisma, "forwarded", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    const counted = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", forwarded)
      .set("X-Real-IP", "198.51.100.99")
      .send({});
    expect(counted.status).toBe(400);
    expect(await redis.exists(abuseIpKey(forwarded))).toBe(1);
    expect(await redis.exists(abuseIpKey("198.51.100.99"))).toBe(0);

    const before = await redis.zcard(abuseIpKey("127.0.0.1"));
    const rejected = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", "127.0.0.1")
      .send({ email: user.email, password: "wrong-password" });
    expect(rejected.status).toBe(400);
    expect(rejected.body).toEqual(INVALID);
    expect(await redis.zcard(abuseIpKey("127.0.0.1"))).toBe(before);
    expect(await redis.exists(emailKeys(user.email).active)).toBe(0);
    expect(delays).toEqual([]);
  });

  it("applies the progressive delay schedule and keeps a later failure at 8 seconds", async () => {
    const ip = "203.0.113.50";
    const user = await createUser(prisma, "schedule", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const failed = await post(app, ip, { email: user.email.toUpperCase(), password: "wrong-password" });
      expect(failed.status).toBe(401);
      expect(failed.body).toEqual(AUTH_FAILURE);
    }
    expect(delays).toEqual([0, 1000, 2000, 4000, 8000, 8000]);
  });

  it("records the email failure before waiting", async () => {
    const ip = "203.0.113.51";
    const user = await createUser(prisma, "before-sleep", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    const keys = emailKeys(user.email);
    let seenFailure = false;
    beforeSleep = async () => {
      const members = await redis.zrange(keys.active, 0, -1);
      seenFailure = members.some((member) => member.startsWith("f:"));
    };
    const failed = await post(app, ip, { email: user.email, password: "wrong-password" });
    expect(failed.status).toBe(401);
    expect(seenFailure).toBe(true);
    expect(delays).toEqual([0]);
  });

  it("resets both email counters after success and leaves the IP counter in place", async () => {
    const ip = "203.0.113.52";
    const password = "login-password-value";
    const user = await createUser(prisma, "reset", "CS", "active", password);
    createdEmails.push(user.email);
    const keys = emailKeys(user.email);
    await redis.zadd(keys.previous!, Date.now(), "a:previous-seed");
    const failed = await post(app, ip, { email: user.email, password: "wrong-password" });
    expect(failed.status).toBe(401);
    expect(await redis.exists(keys.active)).toBe(1);
    expect(await redis.exists(keys.previous!)).toBe(1);
    const success = await post(app, ip, { email: ` ${user.email.toUpperCase()} `, password });
    expect(success.status).toBe(200);
    expect(success.body.user.email).toBe(user.email);
    expect(await redis.exists(keys.active)).toBe(0);
    expect(await redis.exists(keys.previous!)).toBe(0);
    expect(await redis.zcard(abuseIpKey(ip))).toBe(2);
    expect(delays).toEqual([1000]);
  });

  it("returns the same 401 body for an unknown email, a wrong password, and an inactive user", async () => {
    const ip = "203.0.113.53";
    const password = "login-password-value";
    const user = await createUser(prisma, "equiv", "CS", "active", password);
    const inactive = await createUser(prisma, "equiv-inactive", "DOC", "inactive", password);
    createdEmails.push(user.email, inactive.email);
    const wrong = await post(app, ip, { email: user.email, password: "wrong-password" });
    const unknown = await post(app, "203.0.113.61", { email: uniqueEmail("missing"), password });
    const inactiveLogin = await post(app, "203.0.113.62", { email: inactive.email, password });
    expect(wrong.body).toEqual(AUTH_FAILURE);
    expect(unknown.body).toEqual(AUTH_FAILURE);
    expect(inactiveLogin.body).toEqual(AUTH_FAILURE);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(inactiveLogin.status).toBe(401);
  });

  it("assigns ordered admission sequences to concurrent attempts for one email", async () => {
    const ip = "203.0.113.54";
    const user = await createUser(prisma, "concurrent-email", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        post(app, ip, { email: user.email, password: "wrong-password" }),
      ),
    );
    expect(responses.every((response) => response.status === 401)).toBe(true);
    expect(responses.every((response) => JSON.stringify(response.body) === JSON.stringify(AUTH_FAILURE))).toBe(
      true,
    );
    expect(delays.slice().sort((left, right) => left - right)).toEqual([0, 1000, 2000, 4000, 8000, 8000]);
  });

  it("keeps delay counters independent for different emails", async () => {
    const first = await createUser(prisma, "independent-a", "CS", "active", "login-password-value");
    const second = await createUser(prisma, "independent-b", "DOC", "active", "login-password-value");
    createdEmails.push(first.email, second.email);
    const responses = await Promise.all([
      post(app, "203.0.113.55", { email: first.email, password: "wrong-password" }),
      post(app, "203.0.113.56", { email: second.email, password: "wrong-password" }),
    ]);
    expect(responses.every((response) => response.status === 401)).toBe(true);
    expect(delays).toEqual([0, 0]);
  });

  it("shares IP and email counters across API clients and waits one real second", async () => {
    const ip = "203.0.113.70";
    const user = await createUser(prisma, "shared", "CS", "active", "login-password-value");
    createdEmails.push(user.email);
    const first = await post(app, ip, { email: user.email, password: "wrong-password" });
    expect(first.status).toBe(401);
    expect(delays).toEqual([0]);
    const started = Date.now();
    const second = await post(realApp, ip, { email: user.email, password: "wrong-password" });
    const elapsed = Date.now() - started;
    expect(second.status).toBe(401);
    expect(second.body).toEqual(AUTH_FAILURE);
    expect(elapsed).toBeGreaterThanOrEqual(1000);
    expect(elapsed).toBeLessThan(5000);
    expect(await redis.zcard(abuseIpKey(ip))).toBe(2);
    const members = await redis.zrange(emailKeys(user.email).active, 0, -1);
    expect(members.filter((member) => member.startsWith("f:"))).toHaveLength(2);
  }, 15_000);
});

describe("login abuse protection when Redis is unavailable", () => {
  let app: NestExpressApplication;
  let abuse: ReturnType<typeof createAbuseDouble>;

  beforeAll(async () => {
    abuse = createAbuseDouble();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AbuseRedisService)
      .useValue(abuse)
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {
        throw new Error("sleeper must not run when Redis is unavailable");
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns 503 for every state other than READY and does not count the request", async () => {
    for (const state of ["STARTING", "RECOVERING", "FAILED"] as const) {
      abuse.state = state;
      abuse.ipCalls = 0;
      const response = await post(app, "203.0.113.80", {
        email: "person@act.local",
        password: "login-password-value",
      });
      expect(response.status).toBe(503);
      expect(response.body).toEqual(UNAVAILABLE);
      expect(response.body.message.toLowerCase()).not.toContain("redis");
      expect(abuse.ipCalls).toBe(0);
    }
  });

  it("returns 503 when an IP or email operation fails and does not record an email failure", async () => {
    abuse.state = "READY";
    abuse.ipResult = { status: "unavailable" };
    abuse.ipCalls = 0;
    abuse.failureCalls = 0;
    const ipOutage = await post(app, "203.0.113.81", {
      email: "person@act.local",
      password: "login-password-value",
    });
    expect(ipOutage.status).toBe(503);
    expect(ipOutage.body).toEqual(UNAVAILABLE);
    expect(abuse.failureCalls).toBe(0);

    abuse.ipResult = { status: "admitted", count: 1 };
    abuse.emailResult = { status: "unavailable" };
    const emailOutage = await post(app, "203.0.113.82", {
      email: "person@act.local",
      password: "login-password-value",
    });
    expect(emailOutage.status).toBe(503);
    expect(emailOutage.body).toEqual(UNAVAILABLE);
    expect(abuse.ipCalls).toBe(2);
    expect(abuse.failureCalls).toBe(0);
  });
});

function createAbuseDouble() {
  const abuse = {
    state: "READY" as "STARTING" | "RECOVERING" | "READY" | "FAILED",
    ipResult: { status: "admitted", count: 1 } as IpAdmission,
    emailResult: { status: "admitted", sequence: 1 } as EmailAdmission,
    failureResult: { status: "completed" } as EmailWrite,
    resetResult: { status: "completed" } as EmailWrite,
    ipCalls: 0,
    failureCalls: 0,
    checkAndRecordIpRequest: (): Promise<IpAdmission> => {
      abuse.ipCalls += 1;
      return Promise.resolve(abuse.ipResult);
    },
    getEmailAdmissionSequence: (): Promise<EmailAdmission> => Promise.resolve(abuse.emailResult),
    recordEmailFailure: (): Promise<EmailWrite> => {
      abuse.failureCalls += 1;
      return Promise.resolve(abuse.failureResult);
    },
    resetEmailFailures: (): Promise<EmailWrite> => Promise.resolve(abuse.resetResult),
  };
  return abuse;
}

function post(
  app: NestExpressApplication,
  ip: string,
  body: Record<string, unknown>,
): request.Test {
  return request(app.getHttpServer())
    .post("/api/v1/auth/login")
    .set("X-Forwarded-For", ip)
    .set("X-Real-IP", "198.51.100.99")
    .send(body);
}

function emailKeys(email: string): { active: string; previous?: string } {
  const material = abuseEmailHmac(email, parseEnv(process.env).abuseHmac);
  return {
    active: abuseEmailKey(material.active.version, material.active.digest),
    ...(material.previous
      ? { previous: abuseEmailKey(material.previous.version, material.previous.digest) }
      : {}),
  };
}

function uniqueEmail(label: string): string {
  return `abuse-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  status: "active" | "inactive",
  password: string,
): Promise<{ email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = uniqueEmail(label);
  await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      roleId: role.id,
      status,
    },
  });
  return { email };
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
