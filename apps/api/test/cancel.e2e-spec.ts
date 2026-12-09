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
import { deleteMasterFixtures, deleteUserByEmail } from "./test-owner";

const INVALID = { statusCode: 400, message: "Invalid request" };
const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const ALREADY = { statusCode: 409, message: "Spare Booking is already cancelled" };
const NOT_RESERVED = { statusCode: 409, message: "Spare Booking has allocations that are not reserved" };
const CANCELLED = { statusCode: 409, message: "Spare Booking is cancelled" };
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };
const RESERVE_BLOCKED = { statusCode: 409, message: "Spare Booking already has allocations" };
const RELEASED = { statusCode: 409, message: "Allocation is already released" };
const BELOW_ACTIVE = { statusCode: 409, message: "Agreed quantity is below active allocations" };
const REASON = "Customer stopped the spare booking";
const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("pre-confirm cancellation", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "cancel-password";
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
      .send({ code: `CN-${suffix()}`, name: "Cancel vessel", carrierId });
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

  it("cancels every reserved allocation and keeps the spare booking", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
      { containerType: "40HC", agreedQuantity: 6 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "cancel-all-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
        { voyageId: voyageB, containerType: "40HC", quantity: 2 },
      ],
    });
    expect(reserved.status).toBe(200);
    const twenty = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "20GP");
    const high = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "40HC");
    const before = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    const actual = await prisma.actualBooking.create({
      data: { containerType: "20GP", quantity: 4, createdByUserId: adminId },
    });
    const actualBookingId = actual.id;
    await prisma.allocation.update({ where: { id: twenty.id }, data: { actualBookingId } });
    const cancelled = await cancel(app, adminToken, bookingId, "cancel-all", REASON);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      spareBookingId: bookingId,
      monthlyPoolId: poolId,
      cancelReason: REASON,
    });
    expect(cancelled.body.allocations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: twenty.id, voyageId: voyageA, containerType: "20GP", quantity: 4, status: "released" }),
      expect.objectContaining({ id: high.id, voyageId: voyageB, containerType: "40HC", quantity: 2, status: "released" }),
    ]));
    expect(quantity(cancelled.body, "20GP").availableQuantity).toBe(quantity(before.body, "20GP").availableQuantity + 4);
    expect(quantity(cancelled.body, "40HC").availableQuantity).toBe(quantity(before.body, "40HC").availableQuantity + 2);
    const stored = await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(stored.cancelledAt).toBeInstanceOf(Date);
    expect(stored.cancelReason).toBe(REASON);
    expect(stored.monthlyPoolId).toBe(poolId);
    const rows = await prisma.allocation.findMany({ where: { spareBookingId: bookingId }, orderBy: { containerType: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.status === "released" && row.monthlyPoolId === poolId && row.spareBookingId === bookingId)).toBe(true);
    expect(rows.find((row) => row.id === twenty.id)?.actualBookingId).toBe(actualBookingId);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${bookingId}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    const releasedEvents = history.body.items.filter((item: { event: string }) => item.event === "released");
    expect(releasedEvents).toHaveLength(2);
    expect(releasedEvents.every((item: { reason: string; quantity: number }) => item.reason === REASON)).toBe(true);
    const repeated = await cancel(app, adminToken, bookingId, "cancel-all-again", REASON);
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual(ALREADY);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "released" } })).toBe(2);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "cancel-all-again" } })).toBe(0);
    const after = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(after.body, "20GP").availableQuantity).toBe(10);
    expect(quantity(after.body, "40HC").availableQuantity).toBe(6);
    const detail = await request(app.getHttpServer()).get(`/api/v1/spare-bookings/${bookingId}`).set("Authorization", `Bearer ${docToken}`);
    expect(detail.body.cancelReason).toBe(REASON);
    expect(detail.body.cancelledAt).toBeTruthy();
  });

  it("rejects a missing reason, confirmed allocations, and a booking that is no longer reserved", async () => {
    const emptyId = await createBooking(app, adminToken);
    for (const body of [{}, { reason: "" }, { reason: "   " }, { reason: REASON, allocationIds: ["x"] }]) {
      const response = await cancel(app, adminToken, emptyId, `cancel-invalid-${JSON.stringify(body).length}`, body);
      expect(response.status).toBe(400);
      expect(response.body).toEqual(INVALID);
    }
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: emptyId } })).cancelledAt).toBeNull();
    expect(await prisma.idempotencyRecord.count({ where: { resourceId: emptyId } })).toBe(0);

    const unlinked = await cancel(app, adminToken, emptyId, "cancel-empty", REASON);
    expect(unlinked.status).toBe(200);
    expect(unlinked.body).toMatchObject({ spareBookingId: emptyId, monthlyPoolId: null, cancelReason: REASON, allocations: [] });
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: emptyId } } })).toBe(0);

    const confirmedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const confirmedBooking = await createBooking(app, adminToken);
    const confirmedReserve = await reserve(app, adminToken, confirmedBooking, "cancel-confirmed-setup", {
      monthlyPoolId: confirmedPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    });
    expect((await confirm(app, adminToken, confirmedBooking, "cancel-confirmed-confirm")).status).toBe(200);
    const rejected = await cancel(app, adminToken, confirmedBooking, "cancel-confirmed", REASON);
    expect(rejected.status).toBe(409);
    expect(rejected.body).toEqual(NOT_RESERVED);
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: confirmedBooking } })).cancelledAt).toBeNull();
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: confirmedReserve.body.allocations[0].id } })).status).toBe("confirmed");
    expect(await prisma.allocationEvent.count({ where: { allocationId: confirmedReserve.body.allocations[0].id, event: "released" } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "cancel-confirmed" } })).toBe(0);

    const releasedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const releasedBooking = await createBooking(app, adminToken);
    const releasedReserve = await reserve(app, adminToken, releasedBooking, "cancel-released-setup", {
      monthlyPoolId: releasedPool,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 1 },
        { voyageId: voyageB, containerType: "20GP", quantity: 1 },
      ],
    });
    expect((await release(app, adminToken, releasedReserve.body.allocations[0].id, "cancel-released-one")).status).toBe(200);
    const mixed = await cancel(app, adminToken, releasedBooking, "cancel-mixed", REASON);
    expect(mixed.status).toBe(409);
    expect(mixed.body).toEqual(NOT_RESERVED);
    const remaining = await prisma.allocation.findMany({ where: { spareBookingId: releasedBooking } });
    expect(remaining.map((row) => row.status).sort()).toEqual(["released", "reserved"]);
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: releasedBooking } })).cancelledAt).toBeNull();
  });

  it("replays the same reason and keeps each operation scope separate", async () => {
    const key = "cancel-shared-scope";
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, key, {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    expect((await confirm(app, adminToken, bookingId, key)).status).toBe(200);
    const allocationId = (await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: bookingId } })).id;
    expect((await release(app, adminToken, allocationId, key)).status).toBe(200);
    const otherId = await createBooking(app, adminToken);
    const first = await cancel(app, adminToken, otherId, key, REASON);
    expect(first.status).toBe(200);
    const replay = await cancel(app, adminToken, otherId, key, REASON);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: otherId }, event: "released" } })).toBe(0);
    const mismatch = await cancel(app, adminToken, otherId, key, "A different reason");
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: otherId } })).cancelReason).toBe(REASON);
    expect(await prisma.idempotencyRecord.count({ where: { userId: adminId, idempotencyKey: key } })).toBe(4);
  });

  it("lets SUPER_ADMIN, ADMIN, and CS cancel and rejects DOC", async () => {
    for (const token of [superToken, adminToken, csToken]) {
      const bookingId = await createBooking(app, token);
      expect((await cancel(app, token, bookingId, `cancel-role-${bookingId}`, REASON)).status).toBe(200);
    }
    const bookingId = await createBooking(app, adminToken);
    const denied = await cancel(app, docToken, bookingId, "cancel-doc", REASON);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } })).cancelledAt).toBeNull();
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "cancel-doc" } })).toBe(0);
  });

  it("waits ten seconds for the same cancellation key", async () => {
    const bookingId = await createBooking(app, adminToken);
    const key = "cancel-wait";
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    await holder.query(`SELECT pg_advisory_lock(hashtextextended($1::text, 0::bigint))`, [
      idempotencyScope(adminId, "spare_booking_cancel", key),
    ]);
    const started = Date.now();
    try {
      const response = await cancel(app, adminToken, bookingId, key, REASON);
      expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
      expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } })).cancelledAt).toBeNull();
      expect(await prisma.idempotencyRecord.count({ where: { operation: "spare_booking_cancel", idempotencyKey: key } })).toBe(0);
    } finally {
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "spare_booking_cancel", key),
      ]);
      await holder.end();
    }
  }, 20_000);

  it("uses quantity and allocation lock timeout codes", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "cancel-lock-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const quantityHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await quantityHolder.connect();
    await quantityHolder.query("BEGIN");
    await quantityHolder.query(
      `SELECT container_type FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid AND container_type = '20GP' FOR UPDATE`,
      [poolId],
    );
    try {
      const response = await cancel(app, adminToken, bookingId, "cancel-quantity-lock", REASON);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("QUANTITY_LOCK_TIMEOUT");
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "cancel-quantity-lock" } })).toBe(0);
    } finally {
      await quantityHolder.query("ROLLBACK");
      await quantityHolder.end();
    }
    const allocationHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await allocationHolder.connect();
    await allocationHolder.query("BEGIN");
    await allocationHolder.query(`SELECT id FROM allocations WHERE id = $1::uuid FOR UPDATE`, [reserved.body.allocations[0].id]);
    try {
      const response = await cancel(app, adminToken, bookingId, "cancel-allocation-lock", REASON);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("ALLOCATION_LOCK_TIMEOUT");
      expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: bookingId } })).cancelledAt).toBeNull();
    } finally {
      await allocationHolder.query("ROLLBACK");
      await allocationHolder.end();
    }
  }, 15_000);

  it("coordinates with reserve, confirm, release, another cancellation, and agreed quantity", async () => {
    const emptyPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const emptyBooking = await createBooking(app, adminToken);
    const [emptyCancel, emptyReserve] = await Promise.all([
      cancel(app, adminToken, emptyBooking, "cancel-versus-reserve", REASON),
      reserve(app, adminToken, emptyBooking, "cancel-versus-reserve-add", {
        monthlyPoolId: emptyPool,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 4 }],
      }),
    ]);
    expect(emptyCancel.status).toBe(200);
    const emptyRows = await prisma.allocation.findMany({ where: { spareBookingId: emptyBooking } });
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: emptyBooking } })).cancelledAt).toBeInstanceOf(Date);
    if (emptyReserve.status === 200) {
      expect(emptyRows).toHaveLength(1);
      expect(emptyRows[0]?.status).toBe("released");
      expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: emptyBooking }, event: "released" } })).toBe(1);
    } else {
      expect(emptyReserve.status).toBe(409);
      expect(emptyReserve.body).toEqual(CANCELLED);
      expect(emptyRows).toHaveLength(0);
    }
    const emptyAfter = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${emptyPool}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(emptyAfter.body, "20GP").availableQuantity).toBe(10);

    const linkedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 8 },
    ]);
    const linkedBooking = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, linkedBooking, "cancel-versus-second-reserve-setup", {
      monthlyPoolId: linkedPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 3 }],
    })).status).toBe(200);
    const [linkedCancel, secondReserve] = await Promise.all([
      cancel(app, adminToken, linkedBooking, "cancel-versus-second-reserve", REASON),
      reserve(app, adminToken, linkedBooking, "cancel-versus-second-reserve-add", {
        monthlyPoolId: linkedPool,
        lines: [{ voyageId: voyageB, containerType: "40DC", quantity: 1 }],
      }),
    ]);
    expect(linkedCancel.status).toBe(200);
    expect(secondReserve.status).toBe(409);
    // Cancel and the second reserve lock the same booking. Either transaction can
    // commit first, and both 409s are the command's existing rejection.
    expect([RESERVE_BLOCKED, CANCELLED]).toContainEqual(secondReserve.body);
    expect(await prisma.allocation.count({ where: { spareBookingId: linkedBooking } })).toBe(1);

    const confirmPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 6 },
    ]);
    const confirmBooking = await createBooking(app, adminToken);
    const confirmReserved = await reserve(app, adminToken, confirmBooking, "cancel-versus-confirm-setup", {
      monthlyPoolId: confirmPool,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 2 },
        { voyageId: voyageB, containerType: "20GP", quantity: 1 },
      ],
    });
    const [confirmResult, cancelResult] = await Promise.all([
      confirm(app, adminToken, confirmBooking, "cancel-versus-confirm"),
      cancel(app, adminToken, confirmBooking, "cancel-versus-confirm-go", REASON),
    ]);
    const confirmRows = await prisma.allocation.findMany({ where: { spareBookingId: confirmBooking } });
    const confirmedEvents = await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: confirmBooking }, event: "confirmed" } });
    const releasedEvents = await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: confirmBooking }, event: "released" } });
    expect(confirmRows.every((row) => row.status === "confirmed") || confirmRows.every((row) => row.status === "released")).toBe(true);
    if (confirmResult.status === 200) {
      expect(cancelResult.status).toBe(409);
      expect(cancelResult.body).toEqual(NOT_RESERVED);
      expect(confirmedEvents).toBe(2);
      expect(releasedEvents).toBe(0);
      expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: confirmBooking } })).cancelledAt).toBeNull();
      expect(await prisma.idempotencyRecord.count({ where: { operation: "spare_booking_cancel", idempotencyKey: "cancel-versus-confirm-go" } })).toBe(0);
    } else {
      expect(cancelResult.status).toBe(200);
      expect(confirmResult.status).toBe(409);
      expect(confirmResult.body).toEqual(CANCELLED);
      expect(confirmedEvents).toBe(0);
      expect(releasedEvents).toBe(2);
      expect(await prisma.idempotencyRecord.count({ where: { operation: "confirm", idempotencyKey: "cancel-versus-confirm" } })).toBe(0);
    }
    expect(confirmReserved.body.allocations).toHaveLength(2);

    const releasePool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
      { containerType: "40DC", agreedQuantity: 5 },
    ]);
    const releaseBooking = await createBooking(app, adminToken);
    const releaseReserved = await reserve(app, adminToken, releaseBooking, "cancel-versus-release-setup", {
      monthlyPoolId: releasePool,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 2 },
        { voyageId: voyageB, containerType: "40DC", quantity: 1 },
      ],
    });
    const releaseTarget = releaseReserved.body.allocations.find((row: { containerType: string }) => row.containerType === "20GP");
    const [releaseResult, releaseCancel] = await Promise.all([
      release(app, adminToken, releaseTarget.id, "cancel-versus-release"),
      cancel(app, adminToken, releaseBooking, "cancel-versus-release-go", REASON),
    ]);
    const releaseRows = await prisma.allocation.findMany({ where: { spareBookingId: releaseBooking } });
    if (releaseCancel.status === 200) {
      expect(releaseResult.status).toBe(409);
      expect(releaseResult.body).toEqual(RELEASED);
      expect(releaseRows.every((row) => row.status === "released")).toBe(true);
      expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: releaseBooking }, event: "released", reason: REASON } })).toBe(2);
      expect(await prisma.idempotencyRecord.count({ where: { operation: "release", idempotencyKey: "cancel-versus-release" } })).toBe(0);
    } else {
      expect(releaseResult.status).toBe(200);
      expect(releaseCancel.status).toBe(409);
      expect(releaseCancel.body).toEqual(NOT_RESERVED);
      expect(releaseRows.filter((row) => row.status === "released")).toHaveLength(1);
      expect(releaseRows.filter((row) => row.status === "reserved")).toHaveLength(1);
      expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: releaseBooking } })).cancelledAt).toBeNull();
      expect(await prisma.idempotencyRecord.count({ where: { operation: "spare_booking_cancel", idempotencyKey: "cancel-versus-release-go" } })).toBe(0);
    }

    const racePool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const raceBooking = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, raceBooking, "cancel-race-setup", {
      monthlyPoolId: racePool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    })).status).toBe(200);
    const [firstCancel, secondCancel] = await Promise.all([
      cancel(app, adminToken, raceBooking, "cancel-race-a", "First reason"),
      cancel(app, adminToken, raceBooking, "cancel-race-b", "Second reason"),
    ]);
    const winners = [firstCancel, secondCancel].filter((response) => response.status === 200);
    const losers = [firstCancel, secondCancel].filter((response) => response.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers[0]?.body).toEqual(ALREADY);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: raceBooking }, event: "released" } })).toBe(1);
    expect([ "First reason", "Second reason" ]).toContain((await prisma.spareBooking.findUniqueOrThrow({ where: { id: raceBooking } })).cancelReason);

    const agreedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const agreedBooking = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, agreedBooking, "cancel-versus-agreed-setup", {
      monthlyPoolId: agreedPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 4 }],
    })).status).toBe(200);
    const beforeAgreed = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${agreedPool}`).set("Authorization", `Bearer ${adminToken}`);
    const [agreedCancel, agreedChange] = await Promise.all([
      cancel(app, adminToken, agreedBooking, "cancel-versus-agreed", REASON),
      request(app.getHttpServer())
        .post(`/api/v1/monthly-pools/${agreedPool}/agreed-quantity`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ version: beforeAgreed.body.version, reason: "Lower agreed", quantities: [{ containerType: "20GP", agreedQuantity: 1 }] }),
    ]);
    expect(agreedCancel.status).toBe(200);
    const afterAgreed = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${agreedPool}`).set("Authorization", `Bearer ${adminToken}`);
    if (agreedChange.status === 200) {
      expect(quantity(afterAgreed.body, "20GP")).toMatchObject({ agreedQuantity: 1, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 1 });
    } else {
      expect(agreedChange.status).toBe(409);
      expect(agreedChange.body).toEqual(BELOW_ACTIVE);
      expect(quantity(afterAgreed.body, "20GP")).toMatchObject({ agreedQuantity: 10, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 10 });
    }
  });

  it("replays one result when two cancellation requests share a key", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 3 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    expect((await reserve(app, adminToken, bookingId, "cancel-shared-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const [left, right] = await Promise.all([
      cancel(app, adminToken, bookingId, "cancel-shared", REASON),
      cancel(app, adminToken, bookingId, "cancel-shared", REASON),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body).toEqual(right.body);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: bookingId }, event: "released" } })).toBe(1);
    const pool = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP").availableQuantity).toBe(3);
  });
});

function cancel(app: NestExpressApplication, token: string, bookingId: string, key: string, body: unknown): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/cancel`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(typeof body === "string" ? { reason: body } : body as object);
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

function release(app: NestExpressApplication, token: string, allocationId: string, key: string): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/allocations/${allocationId}/release`)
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
  const email = `cancel-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `CN-${suffix()}`, name: "Cancel carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Cancel port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `CN${suffix()}`, vesselId });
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
