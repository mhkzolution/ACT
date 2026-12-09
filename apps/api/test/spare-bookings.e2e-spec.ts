import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const INVALID = { statusCode: 400, message: "Invalid request" };

describe("spare bookings", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "spare-booking-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const poolIds: string[] = [];
  const bookingIds: string[] = [];
  let adminToken = "";
  let docToken = "";
  let carrierId = "";
  let destinationId = "";
  let poolId = "";
  let otherPoolId = "";
  let voyageA = "";
  let voyageB = "";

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
    const doc = await createUser(prisma, "doc", "DOC", password);
    emails.push(admin.email, doc.email);
    adminToken = await login(app, admin.email, password);
    docToken = await login(app, doc.email, password);
    carrierId = await createCarrier(app, adminToken);
    carrierIds.push(carrierId);
    destinationId = await createDestination(app, adminToken);
    destinationIds.push(destinationId);
    const vessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: `SB-${suffix()}`, name: "Spare vessel", carrierId });
    expect(vessel.status).toBe(200);
    vesselIds.push(vessel.body.id);
    voyageA = await createVoyage(app, adminToken, vessel.body.id);
    voyageB = await createVoyage(app, adminToken, vessel.body.id);
    voyageIds.push(voyageA, voyageB);
    poolId = await createPool(app, adminToken, carrierId, destinationId);
    otherPoolId = await createPool(app, adminToken, carrierId, destinationId);
    poolIds.push(poolId, otherPoolId);
  });

  afterAll(async () => {
    await deleteMasterFixtures({
      spareBookings: bookingIds,
      monthlyPools: poolIds,
      voyages: voyageIds,
      vessels: vesselIds,
      carriers: carrierIds,
      destinations: destinationIds,
    });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await app.close();
  });

  it("creates an empty spare booking and rejects business fields", async () => {
    const rejected = await request(app.getHttpServer())
      .post("/api/v1/spare-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ customerId: "10000000-0000-4000-8000-000000000001", monthlyPoolId: poolId });
    expect(rejected.status).toBe(400);
    expect(rejected.body).toEqual(INVALID);
    const created = await request(app.getHttpServer())
      .post("/api/v1/spare-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(created.status).toBe(200);
    bookingIds.push(created.body.id);
    expect(created.body.monthlyPoolId).toBeNull();
    expect(created.body.destinationId).toBeNull();
    expect(created.body.cancelledAt).toBeNull();
    expect(created.body.version).toBe(1);
    const reserve = await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${created.body.id}/reserve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(reserve.status).toBe(400);
    expect(reserve.body).toEqual(INVALID);
  });

  it("lets DOC read a spare booking and rejects DOC writes", async () => {
    const bookingId = bookingIds[0];
    expect(bookingId).toBeTruthy();
    const read = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${bookingId}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(read.status).toBe(200);
    expect(read.body.id).toBe(bookingId);
    const write = await request(app.getHttpServer())
      .post("/api/v1/spare-bookings")
      .set("Authorization", `Bearer ${docToken}`)
      .send({});
    expect(write.status).toBe(403);
    expect(write.body).toEqual(FORBIDDEN);
  });

  it("links one monthly pool to one spare booking and keeps destination on the pool", async () => {
    const first = bookingIds[0];
    const second = await request(app.getHttpServer())
      .post("/api/v1/spare-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(second.status).toBe(200);
    bookingIds.push(second.body.id);
    const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await runtime.connect();
    try {
      const columns = await runtime.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name IN ('spare_bookings', 'allocations')
           AND column_name = 'destination_id'`,
      );
      expect(columns.rowCount).toBe(0);
      await runtime.query(`UPDATE spare_bookings SET monthly_pool_id = $1 WHERE id = $2`, [poolId, first]);
      await expect(
        runtime.query(`UPDATE spare_bookings SET monthly_pool_id = $1 WHERE id = $2`, [poolId, second.body.id]),
      ).rejects.toThrow(/duplicate|unique/i);
      await expect(
        runtime.query(`UPDATE spare_bookings SET monthly_pool_id = $1 WHERE id = $2`, [otherPoolId, first]),
      ).rejects.toThrow(/spare booking monthly pool is immutable/i);
      await expect(runtime.query(`DELETE FROM spare_bookings WHERE id = $1`, [first])).rejects.toThrow(/42501|permission denied/i);
      await expect(runtime.query(`TRUNCATE spare_bookings`)).rejects.toThrow(/42501|permission denied/i);
    } finally {
      await runtime.end();
    }
    const linked = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${first}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(linked.status).toBe(200);
    expect(linked.body.monthlyPoolId).toBe(poolId);
    expect(linked.body.destinationId).toBe(destinationId);
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(pool.status).toBe(200);
    expect(pool.body.quantities.find((row: { containerType: string }) => row.containerType === "20GP").reservedQuantity).toBe(0);
  });

  it("allows multiple voyages on the linked pool and rejects a different pool", async () => {
    const bookingId = bookingIds[0];
    const owner = await ownerDb();
    const firstLine = await owner.allocation.create({
      data: {
        spareBookingId: bookingId,
        monthlyPoolId: poolId,
        voyageId: voyageA,
        containerType: "20GP",
        quantity: 10,
        status: "reserved",
      },
    });
    const secondLine = await owner.allocation.create({
      data: {
        spareBookingId: bookingId,
        monthlyPoolId: poolId,
        voyageId: voyageB,
        containerType: "20GP",
        quantity: 15,
        status: "reserved",
      },
    });
    expect(firstLine.voyageId).not.toBe(secondLine.voyageId);
    await expect(
      owner.allocation.create({
        data: {
          spareBookingId: bookingId,
          monthlyPoolId: poolId,
          voyageId: voyageA,
          containerType: "20GP",
          quantity: 1,
          status: "reserved",
        },
      }),
    ).rejects.toThrow(/Unique constraint/i);
    await owner.allocation.create({
      data: {
        spareBookingId: bookingId,
        monthlyPoolId: poolId,
        voyageId: voyageA,
        containerType: "40DC",
        quantity: 1,
        status: "reserved",
      },
    });
    await expect(
      owner.allocation.create({
        data: {
          spareBookingId: bookingId,
          monthlyPoolId: otherPoolId,
          voyageId: voyageB,
          containerType: "40HC",
          quantity: 1,
          status: "reserved",
        },
      }),
    ).rejects.toThrow();
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(pool.status).toBe(200);
    const twenty = pool.body.quantities.find((row: { containerType: string }) => row.containerType === "20GP");
    expect(twenty.reservedQuantity).toBe(25);
    expect(twenty.availableQuantity).toBe(4 - 25);
    const forty = pool.body.quantities.find((row: { containerType: string }) => row.containerType === "40DC");
    expect(forty.reservedQuantity).toBe(1);
    expect(forty.agreedQuantity).toBe(0);
    expect(forty.availableQuantity).toBe(-1);
  });
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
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
): Promise<{ email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `spare-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `SB-${suffix()}`, name: "Spare carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Spare port", country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `SB${suffix()}`, vesselId });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createPool(
  app: NestExpressApplication,
  token: string,
  carrierId: string,
  destinationId: string,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/monthly-pools")
    .set("Authorization", `Bearer ${token}`)
    .send({
      carrierId,
      destinationId,
      month: "2026-12",
      quantities: [{ containerType: "20GP", agreedQuantity: 4 }],
    });
  expect(response.status).toBe(200);
  return response.body.id as string;
}
