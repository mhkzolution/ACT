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
import { idempotencyScope } from "../src/spare-space/reserve.fingerprint";
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const INVALID = { statusCode: 400, message: "Invalid request" };
const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const ALREADY = { statusCode: 409, message: "Spare Booking already has allocations" };
const INSUFFICIENT = { statusCode: 409, message: "Insufficient available quantity" };
const POOL_LINKED = { statusCode: 409, message: "Monthly Pool is linked to another Spare Booking" };
const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("reserve workflow", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "reserve-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  let adminToken = "";
  let adminId = "";
  let superToken = "";
  let csToken = "";
  let docToken = "";
  let carrierId = "";
  let destinationId = "";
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
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", password);
    const cs = await createUser(prisma, "cs", "CS", password);
    const doc = await createUser(prisma, "doc", "DOC", password);
    emails.push(admin.email, superAdmin.email, cs.email, doc.email);
    adminId = admin.id;
    adminToken = await login(app, admin.email, password);
    superToken = await login(app, superAdmin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    carrierId = await createCarrier(app, adminToken);
    carrierIds.push(carrierId);
    destinationId = await createDestination(app, adminToken);
    destinationIds.push(destinationId);
    const vessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: `RV-${suffix()}`, name: "Reserve vessel", carrierId });
    expect(vessel.status).toBe(200);
    vesselIds.push(vessel.body.id);
    voyageA = await createVoyage(app, adminToken, vessel.body.id);
    voyageB = await createVoyage(app, adminToken, vessel.body.id);
    voyageIds.push(voyageA, voyageB);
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

  it("reserves several voyages, inherits the destination, and records history", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
      { containerType: "40HC", agreedQuantity: 6 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "reserve-success", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageB, containerType: "40HC", quantity: 2 },
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
      ],
    });
    expect(reserved.status).toBe(200);
    expect(reserved.body.destinationId).toBe(destinationId);
    expect(reserved.body.monthlyPoolId).toBe(poolId);
    expect(reserved.body.allocations).toHaveLength(2);
    expect(reserved.body.allocations).toEqual(expect.arrayContaining([
      expect.objectContaining({ voyageId: voyageA, containerType: "20GP", quantity: 4, status: "reserved" }),
      expect.objectContaining({ voyageId: voyageB, containerType: "40HC", quantity: 2, status: "reserved" }),
    ]));
    const booking = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${bookingId}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(booking.status).toBe(200);
    expect(booking.body.monthlyPoolId).toBe(poolId);
    expect(booking.body.destinationId).toBe(destinationId);
    expect(booking.body.destinationName).toBeTruthy();
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    const twenty = quantity(pool.body, "20GP");
    const missing = quantity(pool.body, "40DC");
    const high = quantity(pool.body, "40HC");
    expect(twenty).toMatchObject({ agreedQuantity: 10, reservedQuantity: 4, confirmedQuantity: 0, availableQuantity: 6 });
    expect(missing).toMatchObject({ agreedQuantity: 0, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 0 });
    expect(high).toMatchObject({ agreedQuantity: 6, reservedQuantity: 2, confirmedQuantity: 0, availableQuantity: 4 });
    const history = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${bookingId}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(2);
    expect(history.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ event: "reserved", containerType: "20GP", quantity: 4, reason: null }),
      expect.objectContaining({ event: "reserved", containerType: "40HC", quantity: 2, reason: null }),
    ]));
    const allocationHistory = await request(app.getHttpServer())
      .get(`/api/v1/allocations/${reserved.body.allocations[0].id}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(allocationHistory.status).toBe(200);
    expect(allocationHistory.body.items).toHaveLength(1);
    const stored = await prisma.allocation.findMany({ where: { spareBookingId: bookingId } });
    expect(stored.every((row) => row.actualBookingId === null && row.status === "reserved")).toBe(true);
    const owner = await ownerDb();
    await expect(owner.$executeRaw`UPDATE allocation_events SET reason = 'rewritten' WHERE allocation_id = ${stored[0]?.id}::uuid`)
      .rejects.toThrow(/append-only/);
  });

  it("rejects a missing pool, a bad quantity, an unsupported type, and duplicate lines without storing them", async () => {
    const bookingId = await createBooking(app, adminToken);
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const missingPool = await reserve(app, adminToken, bookingId, "missing-pool", { lines: [] });
    expect(missingPool.status).toBe(400);
    expect(missingPool.body).toEqual(INVALID);
    const missingKey = await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${bookingId}/reserve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ monthlyPoolId: poolId, lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }] });
    expect(missingKey.status).toBe(400);
    expect(missingKey.body).toEqual(INVALID);
    for (const quantity of [0, -1, 1.5]) {
      const response = await reserve(app, adminToken, bookingId, `bad-quantity-${quantity}`, {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity }],
      });
      expect(response.status).toBe(400);
      expect(response.body).toEqual(INVALID);
    }
    const unsupported = await reserve(app, adminToken, bookingId, "bad-type", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "40RF", quantity: 1 }],
    });
    expect(unsupported.status).toBe(400);
    expect(unsupported.body).toEqual(INVALID);
    const duplicate = await reserve(app, adminToken, bookingId, "duplicate-lines", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 1 },
        { voyageId: voyageA.toUpperCase(), containerType: "20GP", quantity: 1 },
      ],
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body).toEqual(INVALID);
    const unknownPool = await reserve(app, adminToken, bookingId, "unknown-pool", {
      monthlyPoolId: "99999999-9999-4999-8999-999999999999",
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    expect(unknownPool.status).toBe(404);
    expect(unknownPool.body.message).toBe("Monthly Pool not found");
    const unknownVoyage = await reserve(app, adminToken, bookingId, "unknown-voyage", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: "99999999-9999-4999-8999-999999999999", containerType: "20GP", quantity: 1 }],
    });
    expect(unknownVoyage.status).toBe(404);
    expect(unknownVoyage.body.message).toBe("Voyage not found");
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: { in: [
      "missing-pool", "bad-quantity-0", "bad-quantity--1", "bad-quantity-1.5", "bad-type", "duplicate-lines", "unknown-pool", "unknown-voyage",
    ] } } })).toBe(0);
    const booking = await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.monthlyPoolId).toBeNull();
  });

  it("rejects a missing container type and rolls back every line when any line exceeds available", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const missingType = await reserve(app, adminToken, bookingId, "missing-type", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "40DC", quantity: 1 }],
    });
    expect(missingType.status).toBe(409);
    expect(missingType.body).toEqual(INSUFFICIENT);
    const partial = await reserve(app, adminToken, bookingId, "partial", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 2 },
        { voyageId: voyageB, containerType: "40HC", quantity: 1 },
      ],
    });
    expect(partial.status).toBe(409);
    expect(partial.body).toEqual(INSUFFICIENT);
    expect(await prisma.allocation.count({ where: { monthlyPoolId: poolId } })).toBe(0);
    expect(await prisma.allocationEvent.count({ where: { allocation: { monthlyPoolId: poolId } } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: { in: ["missing-type", "partial"] } } })).toBe(0);
    const booking = await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.monthlyPoolId).toBeNull();
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP").availableQuantity).toBe(4);
  });

  it("rejects a repeated reserve and leaves the existing allocation unchanged", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const first = await reserve(app, adminToken, bookingId, "first-reserve", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 3 }],
    });
    expect(first.status).toBe(200);
    const before = await prisma.allocation.findMany({ where: { spareBookingId: bookingId } });
    const repeated = await reserve(app, adminToken, bookingId, "second-reserve", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageB, containerType: "20GP", quantity: 1 }],
    });
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual(ALREADY);
    const after = await prisma.allocation.findMany({ where: { spareBookingId: bookingId } });
    expect(after).toEqual(before);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "second-reserve" } })).toBe(0);
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP")).toMatchObject({ reservedQuantity: 3, availableQuantity: 7 });
    const below = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: pool.body.version, reason: "Too low", quantities: [{ containerType: "20GP", agreedQuantity: 2 }] });
    expect(below.status).toBe(409);
    expect(below.body.message).toBe("Agreed quantity is below active allocations");
  });

  it("lets SUPER_ADMIN, ADMIN, and CS reserve and rejects DOC", async () => {
    for (const [token, role] of [[superToken, "super"], [adminToken, "admin"], [csToken, "cs"]] as const) {
      const poolId = await createPool(app, adminToken, carrierId, destinationId, [
        { containerType: "20GP", agreedQuantity: 2 },
      ]);
      const bookingId = await createBooking(app, token);
      const response = await reserve(app, token, bookingId, `role-${role}`, {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
      });
      expect(response.status).toBe(200);
    }
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 2 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const denied = await reserve(app, docToken, bookingId, "doc-reserve", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(0);
  });

  it("replays the same key, rejects a different payload, and treats reordered lines as the same request", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 8 },
      { containerType: "40DC", agreedQuantity: 8 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const payload = {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageB, containerType: "40DC", quantity: 2 },
        { voyageId: voyageA, containerType: "20GP", quantity: 3 },
      ],
    };
    const first = await reserve(app, adminToken, bookingId, "same-key", payload);
    expect(first.status).toBe(200);
    const replay = await reserve(app, adminToken, bookingId, "same-key", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 3 },
        { voyageId: voyageB, containerType: "40DC", quantity: 2 },
      ],
    });
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(2);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "same-key" } })).toBe(1);
    const different = await reserve(app, adminToken, bookingId, "same-key", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 4 }],
    });
    expect(different.status).toBe(409);
    expect(different.body).toEqual({ statusCode: 409, message: "Idempotency key was reused with a different request" });
    expect(different.body.code).toBeUndefined();
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(2);
  });

  it("stores nothing for an insufficient reserve and accepts the same key after quantity is available", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 1 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const failed = await reserve(app, adminToken, bookingId, "retry-after-quantity", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    });
    expect(failed.status).toBe(409);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "retry-after-quantity" } })).toBe(0);
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    const raised = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        version: pool.body.version,
        reason: "More space",
        quantities: [{ containerType: "20GP", agreedQuantity: 2 }],
      });
    expect(raised.status).toBe(200);
    const retried = await reserve(app, adminToken, bookingId, "retry-after-quantity", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    });
    expect(retried.status).toBe(200);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(1);
  });

  it("returns the original result when the same key is retried after the commit", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const body = {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    };
    const first = await reserve(app, adminToken, bookingId, "crash-replay", body);
    expect(first.status).toBe(200);
    const replay = await reserve(app, adminToken, bookingId, "crash-replay", body);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(1);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId } } })).toBe(1);
  });

  it("waits ten seconds for the same idempotency key and then reports that it is still in progress", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const key = "idempotency-wait";
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    try {
      await holder.query(`SELECT pg_advisory_lock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "reserve", key),
      ]);
      const started = Date.now();
      const response = await reserve(app, adminToken, bookingId, key, {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
      });
      expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        statusCode: 409,
        message: "Idempotency request is still in progress",
        code: "IDEMPOTENCY_IN_PROGRESS",
      });
      expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: key } })).toBe(0);
    } finally {
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "reserve", key),
      ]).catch(() => undefined);
      await holder.end();
    }
  }, 20_000);

  it("uses quantity and allocation lock timeout codes", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const quantityHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await quantityHolder.connect();
    try {
      await quantityHolder.query("BEGIN");
      await quantityHolder.query(
        `SELECT agreed_quantity FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid AND container_type = '20GP' FOR UPDATE`,
        [poolId],
      );
      const timedOut = await reserve(app, adminToken, bookingId, "quantity-lock", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
      });
      expect(timedOut.status).toBe(409);
      expect(timedOut.body.code).toBe("QUANTITY_LOCK_TIMEOUT");
      expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "quantity-lock" } })).toBe(0);
    } finally {
      await quantityHolder.query("ROLLBACK").catch(() => undefined);
      await quantityHolder.end();
    }
    const created = await reserve(app, adminToken, bookingId, "allocation-lock-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    expect(created.status).toBe(200);
    const allocationHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await allocationHolder.connect();
    try {
      await allocationHolder.query("BEGIN");
      await allocationHolder.query(`SELECT id FROM allocations WHERE monthly_pool_id = $1::uuid ORDER BY id FOR UPDATE`, [poolId]);
      const timedOut = await reserve(app, adminToken, bookingId, "allocation-lock", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageB, containerType: "20GP", quantity: 1 }],
      });
      expect(timedOut.status).toBe(409);
      expect(timedOut.body.code).toBe("ALLOCATION_LOCK_TIMEOUT");
      expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(1);
    } finally {
      await allocationHolder.query("ROLLBACK").catch(() => undefined);
      await allocationHolder.end();
    }
  }, 15_000);

  it("does not over-allocate or duplicate rows when reserve requests run together", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const firstBooking = await createBooking(app, adminToken);
    const secondBooking = await createBooking(app, adminToken);
    const [first, second] = await Promise.all([
      reserve(app, adminToken, firstBooking, "concurrent-a", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 4 }],
      }),
      reserve(app, adminToken, secondBooking, "concurrent-b", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageB, containerType: "20GP", quantity: 4 }],
      }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect([first.body, second.body].find((body) => body.statusCode === 409)).toEqual(POOL_LINKED);
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP")).toMatchObject({ reservedQuantity: 4, availableQuantity: 0 });
    expect(await prisma.allocation.count({ where: { monthlyPoolId: poolId } })).toBe(1);
    expect(await prisma.allocationEvent.count({ where: { allocation: { monthlyPoolId: poolId } } })).toBe(1);

    const shared = await createBooking(app, adminToken);
    const sharedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const [left, right] = await Promise.all([
      reserve(app, adminToken, shared, "shared-key", {
        monthlyPoolId: sharedPool,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
      }),
      reserve(app, adminToken, shared, "shared-key", {
        monthlyPoolId: sharedPool,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
      }),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body).toEqual(right.body);
    expect(await prisma.allocation.count({ where: { spareBookingId: shared } })).toBe(1);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: shared } } })).toBe(1);
  });
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function quantity(pool: { quantities: Array<{ containerType: string }> }, containerType: string): {
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
} {
  const row = pool.quantities.find((item) => item.containerType === containerType);
  if (!row) {
    throw new Error(`missing ${containerType}`);
  }
  return row as {
    agreedQuantity: number;
    reservedQuantity: number;
    confirmedQuantity: number;
    availableQuantity: number;
  };
}

function reserve(
  app: NestExpressApplication,
  token: string,
  bookingId: string,
  key: string,
  body: unknown,
): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/reserve`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body as object);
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
  const email = `reserve-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `RV-${suffix()}`, name: "Reserve carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Reserve port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `RV${suffix()}`, vesselId });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createPool(
  app: NestExpressApplication,
  token: string,
  carrierId: string,
  destinationId: string,
  quantities: Array<{ containerType: string; agreedQuantity: number }>,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/monthly-pools")
    .set("Authorization", `Bearer ${token}`)
    .send({ carrierId, destinationId, month: "2026-12", quantities });
  expect(response.status).toBe(200);
  poolIds.push(response.body.id);
  return response.body.id as string;
}

async function createBooking(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/spare-bookings")
    .set("Authorization", `Bearer ${token}`)
    .send({});
  expect(response.status).toBe(200);
  bookingIds.push(response.body.id);
  return response.body.id as string;
}
