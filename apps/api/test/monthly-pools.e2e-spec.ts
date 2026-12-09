import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteMasterFixtures, deleteUserByEmail } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const INVALID = { statusCode: 400, message: "Invalid request" };

describe("monthly pools", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "monthly-pool-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const poolIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let superToken = "";
  let carrierId = "";
  let destinationId = "";
  let otherDestinationId = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {})
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const admin = await createUser(prisma, "admin", "ADMIN", password);
    const cs = await createUser(prisma, "cs", "CS", password);
    const doc = await createUser(prisma, "doc", "DOC", password);
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", password);
    emails.push(admin.email, cs.email, doc.email, superAdmin.email);
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
    carrierId = await createCarrier(app, adminToken);
    carrierIds.push(carrierId);
    destinationId = await createDestination(app, adminToken, "Pool port");
    otherDestinationId = await createDestination(app, adminToken, "Other pool port");
    destinationIds.push(destinationId, otherDestinationId);
  });

  afterAll(async () => {
    await deleteMasterFixtures({
      monthlyPools: poolIds,
      carriers: carrierIds,
      destinations: destinationIds,
    });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await app.close();
  });

  it("rejects unknown types and quantities that are not whole nonnegative integers", async () => {
    const unknown = await postPool(app, adminToken, carrierId, destinationId, [
      { containerType: "40GP", agreedQuantity: 1 },
    ]);
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual(INVALID);
    const fractional = await postPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 1.5 },
    ]);
    expect(fractional.status).toBe(400);
    const negative = await postPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: -1 },
    ]);
    expect(negative.status).toBe(400);
    expect(await prisma.monthlyPool.count({ where: { carrierId, destinationId } })).toBe(0);
  });

  it("creates a pool, treats a missing type as zero, and allows the same identity twice", async () => {
    const first = await postPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 40 },
      { containerType: "40HC", agreedQuantity: 10 },
    ]);
    expect(first.status).toBe(200);
    poolIds.push(first.body.id);
    expect(first.body.month).toBe("2026-12");
    expect(first.body.version).toBe(1);
    expect(quantity(first.body, "20GP")).toMatchObject({
      agreedQuantity: 40,
      reservedQuantity: 0,
      confirmedQuantity: 0,
      availableQuantity: 40,
    });
    expect(quantity(first.body, "40DC")).toMatchObject({ agreedQuantity: 0, availableQuantity: 0 });
    expect(quantity(first.body, "40HC").availableQuantity).toBe(10);
    const storedTypes = await prisma.monthlyPoolQuantity.findMany({
      where: { monthlyPoolId: first.body.id },
      select: { containerType: true },
    });
    expect(storedTypes.map((row) => row.containerType).sort()).toEqual(["20GP", "40HC"]);
    const second = await postPool(app, csToken, carrierId, destinationId, [
      { containerType: "40DC", agreedQuantity: 0 },
    ]);
    expect(second.status).toBe(200);
    poolIds.push(second.body.id);
    expect(second.body.id).not.toBe(first.body.id);
    const opening = await prisma.monthlyPoolQuantityChange.findMany({
      where: { monthlyPoolId: second.body.id },
    });
    expect(opening).toHaveLength(0);
  });

  it("lets every role read history and denies DOC writes", async () => {
    const poolId = poolIds[0];
    if (!poolId) {
      throw new Error("pool was not created");
    }
    for (const token of [adminToken, csToken, docToken, superToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/monthly-pools/${poolId}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(200);
      expect(history.body.items).toHaveLength(0);
    }
    const denied = await postPool(app, docToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 1 },
    ]);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const deniedChange = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ version: 1, reason: "DOC must not write", quantities: [{ containerType: "20GP", agreedQuantity: 1 }] });
    expect(deniedChange.status).toBe(403);
  });

  it("changes agreed quantity with history and rejects a stale version", async () => {
    const poolId = poolIds[0];
    if (!poolId) {
      throw new Error("pool was not created");
    }
    const changed = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({
        version: 1,
        reason: "Carrier agreement increased",
        quantities: [{ containerType: "40DC", agreedQuantity: 5 }],
      });
    expect(changed.status).toBe(200);
    expect(changed.body.version).toBe(2);
    expect(quantity(changed.body, "40DC")).toMatchObject({ agreedQuantity: 5, availableQuantity: 5 });
    expect(quantity(changed.body, "20GP").agreedQuantity).toBe(40);
    const stale = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        version: 1,
        reason: "Too late",
        quantities: [{ containerType: "20GP", agreedQuantity: 1 }],
      });
    expect(stale.status).toBe(409);
    expect(stale.body.message).toBe("Version conflict");
    const history = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    const increase = history.body.items.find(
      (item: { containerType: string; newAgreed: number }) => item.containerType === "40DC" && item.newAgreed === 5,
    );
    expect(increase).toMatchObject({ previousAgreed: 0, reason: "Carrier agreement increased" });
    expect(history.body.items).toHaveLength(1);
    const secondChange = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        version: 2,
        reason: "Second agreement",
        quantities: [{ containerType: "40DC", agreedQuantity: 6 }],
      });
    expect(secondChange.status).toBe(200);
    const afterSecond = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(afterSecond.body.items).toHaveLength(2);
    const next = afterSecond.body.items.find(
      (item: { containerType: string; newAgreed: number }) => item.containerType === "40DC" && item.newAgreed === 6,
    );
    expect(next).toMatchObject({ previousAgreed: 5, reason: "Second agreement" });
    const still = await prisma.monthlyPool.findUniqueOrThrow({ where: { id: poolId } });
    expect(still.version).toBe(3);
  });

  it("rejects a destination change and a runtime history mutation", async () => {
    const poolId = poolIds[0];
    if (!poolId) {
      throw new Error("pool was not created");
    }
    await expect(
      prisma.$executeRaw`UPDATE monthly_pools SET destination_id = ${otherDestinationId}::uuid WHERE id = ${poolId}::uuid`,
    ).rejects.toThrow(/monthly pool destination is immutable/);
    const history = await prisma.monthlyPoolQuantityChange.findFirstOrThrow({ where: { monthlyPoolId: poolId } });
    await expect(
      prisma.$executeRaw`UPDATE monthly_pool_quantity_changes SET reason = 'rewritten' WHERE id = ${history.id}::uuid`,
    ).rejects.toThrow(/42501|append-only|permission denied/i);
    await expect(
      prisma.$executeRaw`DELETE FROM monthly_pool_quantity_changes WHERE id = ${history.id}::uuid`,
    ).rejects.toThrow(/42501|append-only|permission denied/i);
    await expect(prisma.$executeRaw`TRUNCATE monthly_pool_quantity_changes`).rejects.toThrow(/42501|append-only|permission denied/i);
    const unchanged = await prisma.monthlyPool.findUniqueOrThrow({ where: { id: poolId } });
    expect(unchanged.destinationId).toBe(destinationId);
  });
});

function quantity(body: { quantities: Array<{ containerType: string; agreedQuantity: number; availableQuantity: number; reservedQuantity: number; confirmedQuantity: number }> }, type: string) {
  const row = body.quantities.find((item) => item.containerType === type);
  if (!row) {
    throw new Error(`missing ${type}`);
  }
  return row;
}

function postPool(
  app: NestExpressApplication,
  token: string,
  carrierId: string,
  destinationId: string,
  quantities: unknown,
) {
  return request(app.getHttpServer())
    .post("/api/v1/monthly-pools")
    .set("Authorization", `Bearer ${token}`)
    .send({ carrierId, destinationId, month: "2026-12", quantities });
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `POOL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, name: "Pool carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string, name: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  password: string,
): Promise<{ id: string; email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `pool-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
