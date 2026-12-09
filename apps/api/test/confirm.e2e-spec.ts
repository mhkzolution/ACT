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
const NONE = { statusCode: 409, message: "Spare Booking has no reserved allocations" };
const NOT_RESERVED = { statusCode: 409, message: "Spare Booking has allocations that are not reserved" };
const ALREADY = { statusCode: 409, message: "Spare Booking already has allocations" };
const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("confirm workflow", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "confirm-password";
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
      .send({ code: `CF-${suffix()}`, name: "Confirm vessel", carrierId });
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

  it("confirms every reserved allocation and leaves available unchanged", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
      { containerType: "40HC", agreedQuantity: 6 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "confirm-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
        { voyageId: voyageB, containerType: "40HC", quantity: 2 },
      ],
    });
    expect(reserved.status).toBe(200);
    const before = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    const beforeTwenty = quantity(before.body, "20GP");
    const beforeHigh = quantity(before.body, "40HC");
    const confirmed = await confirm(app, adminToken, bookingId, "confirm-all");
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.spareBookingId).toBe(bookingId);
    expect(confirmed.body.allocations.map((row: { id: string }) => row.id).sort()).toEqual(
      reserved.body.allocations.map((row: { id: string }) => row.id).sort(),
    );
    expect(confirmed.body.allocations).toEqual(expect.arrayContaining([
      expect.objectContaining({ voyageId: voyageA, containerType: "20GP", quantity: 4, status: "confirmed" }),
      expect.objectContaining({ voyageId: voyageB, containerType: "40HC", quantity: 2, status: "confirmed" }),
    ]));
    expect(quantity(confirmed.body, "20GP")).toMatchObject({
      reservedQuantity: 0,
      confirmedQuantity: 4,
      availableQuantity: beforeTwenty.availableQuantity,
    });
    expect(quantity(confirmed.body, "40HC")).toMatchObject({
      reservedQuantity: 0,
      confirmedQuantity: 2,
      availableQuantity: beforeHigh.availableQuantity,
    });
    const after = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(after.body, "20GP")).toMatchObject({
      agreedQuantity: 10,
      reservedQuantity: 0,
      confirmedQuantity: 4,
      availableQuantity: beforeTwenty.availableQuantity,
    });
    expect(quantity(after.body, "40HC").availableQuantity).toBe(beforeHigh.availableQuantity);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${bookingId}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    const confirmedEvents = history.body.items.filter((item: { event: string }) => item.event === "confirmed");
    expect(confirmedEvents).toHaveLength(2);
    expect(confirmedEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ containerType: "20GP", quantity: 4 }),
      expect.objectContaining({ containerType: "40HC", quantity: 2 }),
    ]));
    const stored = await prisma.allocation.findMany({ where: { spareBookingId: bookingId } });
    expect(stored.every((row) => row.status === "confirmed" && row.actualBookingId === null)).toBe(true);
    const booking = await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.cancelledAt).toBeNull();
    const repeated = await confirm(app, adminToken, bookingId, "confirm-again");
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual(NOT_RESERVED);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "confirmed" } })).toBe(2);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "confirm-again" } })).toBe(0);
  });

  it("rejects an empty booking, a subset body, and a booking that is not entirely reserved", async () => {
    const empty = await createBooking(app, adminToken);
    const missing = await confirm(app, adminToken, empty, "confirm-empty");
    expect(missing.status).toBe(409);
    expect(missing.body).toEqual(NONE);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "confirm-empty" } })).toBe(0);
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 8 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "confirm-partial-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 2 },
        { voyageId: voyageB, containerType: "20GP", quantity: 1 },
      ],
    });
    expect(reserved.status).toBe(200);
    const subset = await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${bookingId}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", "confirm-subset")
      .send({ allocationIds: [reserved.body.allocations[0].id] });
    expect(subset.status).toBe(400);
    expect(subset.body).toEqual(INVALID);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "confirm-subset" } })).toBe(0);
    const owner = await ownerDb();
    const larger = reserved.body.allocations.find((row: { quantity: number }) => row.quantity === 2);
    await owner.allocation.update({
      where: { id: larger.id },
      data: { status: "released", releasedAt: new Date() },
    });
    const rejected = await confirm(app, adminToken, bookingId, "confirm-mixed");
    expect(rejected.status).toBe(409);
    expect(rejected.body).toEqual(NOT_RESERVED);
    const rows = await prisma.allocation.findMany({ where: { spareBookingId: bookingId }, orderBy: { id: "asc" } });
    expect(rows.map((row) => row.status).sort()).toEqual(["released", "reserved"]);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "confirmed" } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "confirm-mixed" } })).toBe(0);
    const pool = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP").reservedQuantity).toBe(1);
  });

  it("lets the same key succeed after a business conflict and replays without a second event", async () => {
    const bookingId = await createBooking(app, adminToken);
    const failed = await confirm(app, adminToken, bookingId, "confirm-reuse");
    expect(failed.status).toBe(409);
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    const reserved = await reserve(app, adminToken, bookingId, "confirm-reuse", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    });
    expect(reserved.status).toBe(200);
    const first = await confirm(app, adminToken, bookingId, "confirm-reuse");
    expect(first.status).toBe(200);
    const replay = await confirm(app, adminToken, bookingId, "confirm-reuse");
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "confirmed" } })).toBe(1);
    const other = await createBooking(app, adminToken);
    const otherPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    expect((await reserve(app, adminToken, other, "other-reserve", {
      monthlyPoolId: otherPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const mismatch = await confirm(app, adminToken, other, "confirm-reuse");
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual({ statusCode: 409, message: "Idempotency key was reused with a different request" });
    expect(await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: other } })).toMatchObject({ status: "reserved" });
  });

  it("lets SUPER_ADMIN, ADMIN, and CS confirm and rejects DOC", async () => {
    for (const [token, role] of [[superToken, "super"], [adminToken, "admin"], [csToken, "cs"]] as const) {
      const poolId = await createPool(app, adminToken, carrierId, destinationId, [
        { containerType: "20GP", agreedQuantity: 2 },
      ]);
      const bookingId = await createBooking(app, token);
      expect((await reserve(app, token, bookingId, `confirm-role-reserve-${role}`, {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
      })).status).toBe(200);
      expect((await confirm(app, token, bookingId, `confirm-role-${role}`)).status).toBe(200);
    }
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 2 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "confirm-doc-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const denied = await confirm(app, docToken, bookingId, "confirm-doc");
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect(await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: bookingId } })).toMatchObject({ status: "reserved" });
  });

  it("waits ten seconds for the same confirm key", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "confirm-wait-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const key = "confirm-wait";
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    try {
      await holder.query(`SELECT pg_advisory_lock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "confirm", key),
      ]);
      const started = Date.now();
      const response = await confirm(app, adminToken, bookingId, key);
      expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
      expect(response.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
      expect(await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: bookingId } })).toMatchObject({ status: "reserved" });
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: key, operation: "confirm" } })).toBe(0);
    } finally {
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "confirm", key),
      ]).catch(() => undefined);
      await holder.end();
    }
  }, 20_000);

  it("uses quantity and allocation lock timeout codes", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "confirm-lock-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const quantityHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await quantityHolder.connect();
    try {
      await quantityHolder.query("BEGIN");
      await quantityHolder.query(
        `SELECT agreed_quantity FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid AND container_type = '20GP' FOR UPDATE`,
        [poolId],
      );
      const timedOut = await confirm(app, adminToken, bookingId, "confirm-quantity-lock");
      expect(timedOut.status).toBe(409);
      expect(timedOut.body.code).toBe("QUANTITY_LOCK_TIMEOUT");
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "confirm-quantity-lock" } })).toBe(0);
    } finally {
      await quantityHolder.query("ROLLBACK").catch(() => undefined);
      await quantityHolder.end();
    }
    const allocationHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await allocationHolder.connect();
    try {
      await allocationHolder.query("BEGIN");
      await allocationHolder.query(
        `SELECT id FROM allocations WHERE spare_booking_id = $1::uuid ORDER BY id FOR UPDATE`,
        [bookingId],
      );
      const timedOut = await confirm(app, adminToken, bookingId, "confirm-allocation-lock");
      expect(timedOut.status).toBe(409);
      expect(timedOut.body.code).toBe("ALLOCATION_LOCK_TIMEOUT");
    } finally {
      await allocationHolder.query("ROLLBACK").catch(() => undefined);
      await allocationHolder.end();
    }
    expect(await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: bookingId } })).toMatchObject({ status: "reserved" });
  }, 15_000);

  it("coordinates with reserve, agreed quantity, release, and pre-confirm cancellation", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "confirm-race-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
        { voyageId: voyageB, containerType: "20GP", quantity: 1 },
      ],
    })).status).toBe(200);
    const before = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    const [confirmed, reservedAgain, agreed] = await Promise.all([
      confirm(app, adminToken, bookingId, "confirm-with-reserve"),
      reserve(app, adminToken, bookingId, "reserve-during-confirm", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "40DC", quantity: 1 }],
      }),
      request(app.getHttpServer())
        .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ version: before.body.version, reason: "Too low", quantities: [{ containerType: "20GP", agreedQuantity: 3 }] }),
    ]);
    expect(confirmed.status).toBe(200);
    expect(reservedAgain.status).toBe(409);
    expect(reservedAgain.body).toEqual(ALREADY);
    expect(agreed.status).toBe(409);
    expect(agreed.body.message).toBe("Agreed quantity is below active allocations");
    const after = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${poolId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(after.body, "20GP")).toMatchObject({
      agreedQuantity: 10,
      reservedQuantity: 0,
      confirmedQuantity: 5,
      availableQuantity: quantity(before.body, "20GP").availableQuantity,
    });
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "confirmed" } })).toBe(2);

    const releasePool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 6 },
    ]);
    const releaseBooking = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, releaseBooking, "release-race-setup", {
      monthlyPoolId: releasePool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    })).status).toBe(200);
    const [releaseConfirm, releaseResult] = await Promise.all([
      confirm(app, adminToken, releaseBooking, "confirm-versus-release"),
      compete(releasePool, releaseBooking, adminId, "release"),
    ]);
    await expectSingleTransition(prisma, releaseBooking, releaseConfirm.status, releaseResult);

    const cancelPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 6 },
    ]);
    const cancelBooking = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, cancelBooking, "cancel-race-setup", {
      monthlyPoolId: cancelPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    })).status).toBe(200);
    const [cancelConfirm, cancelResult] = await Promise.all([
      confirm(app, adminToken, cancelBooking, "confirm-versus-cancel"),
      compete(cancelPool, cancelBooking, adminId, "cancel"),
    ]);
    await expectSingleTransition(prisma, cancelBooking, cancelConfirm.status, cancelResult);
    const duplicate = await confirm(app, adminToken, cancelBooking, "confirm-versus-cancel-again");
    if (cancelConfirm.status === 200) {
      expect(duplicate.status).toBe(409);
      expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: cancelBooking }, event: "confirmed" } })).toBe(1);
    }
  });

  it("replays one result when two confirm requests share a key", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "shared-confirm-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const [left, right] = await Promise.all([
      confirm(app, adminToken, bookingId, "shared-confirm"),
      confirm(app, adminToken, bookingId, "shared-confirm"),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body).toEqual(right.body);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "confirmed" } })).toBe(1);
  });
});

async function compete(
  poolId: string,
  bookingId: string,
  actorId: string,
  kind: "release" | "cancel",
): Promise<"won" | "lost"> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT id FROM monthly_pools WHERE id = $1::uuid FOR UPDATE`, [poolId]);
    await client.query(
      `SELECT container_type FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid
       ORDER BY CASE container_type WHEN '20GP' THEN 1 WHEN '40DC' THEN 2 WHEN '40HC' THEN 3 ELSE 4 END
       FOR UPDATE`,
      [poolId],
    );
    await client.query(`SELECT id FROM spare_bookings WHERE id = $1::uuid FOR UPDATE`, [bookingId]);
    const locked = await client.query<{ id: string; quantity: number; status: string }>(
      `SELECT id, quantity, status FROM allocations WHERE spare_booking_id = $1::uuid ORDER BY id FOR UPDATE`,
      [bookingId],
    );
    if (locked.rows.length === 0 || locked.rows.some((row) => row.status !== "reserved")) {
      await client.query("ROLLBACK");
      return "lost";
    }
    if (kind === "cancel") {
      await client.query(
        `UPDATE spare_bookings SET cancelled_at = CURRENT_TIMESTAMP, cancel_reason = 'Stopped' WHERE id = $1::uuid`,
        [bookingId],
      );
    }
    const updated = await client.query<{ id: string; quantity: number }>(
      `UPDATE allocations SET status = 'released', released_at = CURRENT_TIMESTAMP
       WHERE spare_booking_id = $1::uuid AND status = 'reserved'
       RETURNING id, quantity`,
      [bookingId],
    );
    for (const row of updated.rows) {
      await client.query(
        `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id)
         VALUES ($1::uuid, 'released', $2, $3::uuid)`,
        [row.id, row.quantity, actorId],
      );
    }
    await client.query("COMMIT");
    return "won";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function expectSingleTransition(
  prisma: PrismaService,
  bookingId: string,
  confirmStatus: number,
  competitor: "won" | "lost",
): Promise<void> {
  const confirmedEvents = await prisma.allocationEvent.count({
    where: { allocation: { spareBookingId: bookingId }, event: "confirmed" },
  });
  const releasedEvents = await prisma.allocationEvent.count({
    where: { allocation: { spareBookingId: bookingId }, event: "released" },
  });
  expect(confirmedEvents === 0 || releasedEvents === 0).toBe(true);
  if (competitor === "won") {
    expect(confirmStatus).toBe(409);
    expect(confirmedEvents).toBe(0);
    expect(releasedEvents).toBe(1);
  } else {
    expect(confirmStatus).toBe(200);
    expect(confirmedEvents).toBe(1);
    expect(releasedEvents).toBe(0);
  }
  expect(await prisma.idempotencyRecord.count({
    where: { resourceId: bookingId, operation: "confirm", httpStatus: 200 },
  })).toBe(confirmStatus === 200 ? 1 : 0);
}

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

function reserve(app: NestExpressApplication, token: string, bookingId: string, key: string, body: unknown): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/reserve`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body as object);
}

function confirm(app: NestExpressApplication, token: string, bookingId: string, key: string): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/confirm`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send({});
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string): Promise<{ id: string; email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `confirm-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `CF-${suffix()}`, name: "Confirm carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Confirm port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `CF${suffix()}`, vesselId });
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
