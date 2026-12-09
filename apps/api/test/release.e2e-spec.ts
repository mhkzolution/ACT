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
const MISSING = { statusCode: 404, message: "Allocation not found" };
const ALREADY = { statusCode: 409, message: "Allocation is already released" };
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };
const RESERVE_BLOCKED = { statusCode: 409, message: "Spare Booking already has allocations" };
const NOT_RESERVED = { statusCode: 409, message: "Spare Booking has allocations that are not reserved" };
const BELOW_ACTIVE = { statusCode: 409, message: "Agreed quantity is below active allocations" };
const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("explicit release workflow", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "release-password";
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
      .send({ code: `RL-${suffix()}`, name: "Release vessel", carrierId });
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

  it("releases one reserved allocation and leaves the other unchanged", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
      { containerType: "40HC", agreedQuantity: 6 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-reserved-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
        { voyageId: voyageB, containerType: "40HC", quantity: 2 },
      ],
    });
    expect(reserved.status).toBe(200);
    const target = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "20GP");
    const sibling = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "40HC");
    const before = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    const released = await release(app, adminToken, target.id, "release-reserved");
    expect(released.status).toBe(200);
    expect(released.body).toMatchObject({
      id: target.id,
      spareBookingId: bookingId,
      monthlyPoolId: poolId,
      voyageId: voyageA,
      containerType: "20GP",
      quantity: 4,
      status: "released",
    });
    expect(quantity(released.body, "20GP")).toMatchObject({
      agreedQuantity: 10,
      reservedQuantity: 0,
      confirmedQuantity: 0,
      availableQuantity: quantity(before.body, "20GP").availableQuantity + 4,
    });
    expect(quantity(released.body, "40HC")).toMatchObject({
      reservedQuantity: 2,
      confirmedQuantity: 0,
      availableQuantity: quantity(before.body, "40HC").availableQuantity,
    });
    const storedTarget = await prisma.allocation.findUniqueOrThrow({ where: { id: target.id } });
    const storedSibling = await prisma.allocation.findUniqueOrThrow({ where: { id: sibling.id } });
    expect(storedTarget).toMatchObject({
      voyageId: voyageA,
      containerType: "20GP",
      quantity: 4,
      status: "released",
      actualBookingId: null,
      monthlyPoolId: poolId,
      spareBookingId: bookingId,
    });
    expect(storedTarget.releasedAt).toBeInstanceOf(Date);
    expect(storedSibling).toMatchObject({ voyageId: voyageB, containerType: "40HC", quantity: 2, status: "reserved", actualBookingId: null });
    const history = await request(app.getHttpServer())
      .get(`/api/v1/allocations/${target.id}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(history.body.items.filter((item: { event: string }) => item.event === "released")).toEqual([
      expect.objectContaining({ quantity: 4, containerType: "20GP", reason: null }),
    ]);
    const repeated = await release(app, adminToken, target.id, "release-reserved-again");
    expect(repeated.status).toBe(409);
    expect(repeated.body).toEqual(ALREADY);
    expect(await prisma.allocationEvent.count({ where: { allocationId: target.id, event: "released" } })).toBe(1);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-reserved-again" } })).toBe(0);
    const after = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(after.body, "20GP").availableQuantity).toBe(quantity(before.body, "20GP").availableQuantity + 4);
  });

  it("releases a confirmed allocation without changing the actual booking id", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 8 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-confirmed-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 3 }],
    });
    expect((await confirm(app, adminToken, bookingId, "release-confirmed-confirm")).status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const actual = await prisma.actualBooking.create({
      data: { containerType: "20GP", quantity: 3, createdByUserId: adminId },
    });
    const actualBookingId = actual.id;
    await prisma.allocation.update({ where: { id: allocationId }, data: { actualBookingId } });
    const before = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    const released = await release(app, adminToken, allocationId, "release-confirmed");
    expect(released.status).toBe(200);
    expect(released.body).toMatchObject({ id: allocationId, quantity: 3, status: "released", voyageId: voyageA, containerType: "20GP" });
    expect(quantity(released.body, "20GP")).toMatchObject({
      reservedQuantity: 0,
      confirmedQuantity: 0,
      availableQuantity: quantity(before.body, "20GP").availableQuantity + 3,
    });
    const stored = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    expect(stored.actualBookingId).toBe(actualBookingId);
    expect(stored.quantity).toBe(3);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(1);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(1);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "confirmed" } })).toBe(1);
  });

  it("rejects a partial body, a missing allocation, and an already released allocation", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-reject-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const allocationId = reserved.body.allocations[0].id as string;
    const partial = await release(app, adminToken, allocationId, "release-partial", { quantity: 1 });
    expect(partial.status).toBe(400);
    expect(partial.body).toEqual(INVALID);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-partial" } })).toBe(0);
    const missing = await release(app, adminToken, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "release-missing");
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(MISSING);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-missing" } })).toBe(0);
    expect((await release(app, adminToken, allocationId, "release-once")).status).toBe(200);
    const again = await release(app, adminToken, allocationId, "release-twice");
    expect(again.status).toBe(409);
    expect(again.body).toEqual(ALREADY);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(1);
    const stored = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    expect(stored.status).toBe("released");
  });

  it("replays the same key and keeps reserve, confirm, and release scopes separate", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 5 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const otherId = await createBooking(app, adminToken);
    const key = "release-shared-scope";
    expect((await reserve(app, adminToken, bookingId, key, {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 2 }],
    })).status).toBe(200);
    expect((await confirm(app, adminToken, bookingId, key)).status).toBe(200);
    const allocationId = (await prisma.allocation.findFirstOrThrow({ where: { spareBookingId: bookingId } })).id;
    const other = await reserve(app, adminToken, otherId, "release-other-setup", {
      monthlyPoolId: (await createPool(app, adminToken, carrierId, destinationId, [
        { containerType: "40DC", agreedQuantity: 2 },
      ])),
      lines: [{ voyageId: voyageB, containerType: "40DC", quantity: 1 }],
    });
    const first = await release(app, adminToken, allocationId, key);
    expect(first.status).toBe(200);
    const replay = await release(app, adminToken, allocationId, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(1);
    const pool = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP").availableQuantity).toBe(5);
    const mismatch = await release(app, adminToken, other.body.allocations[0].id, key);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: other.body.allocations[0].id } })).status).toBe("reserved");
    expect(await prisma.idempotencyRecord.count({ where: { userId: adminId, idempotencyKey: key } })).toBe(3);
  });

  it("lets SUPER_ADMIN, ADMIN, and CS release and rejects DOC", async () => {
    for (const token of [superToken, adminToken, csToken]) {
      const poolId = await createPool(app, adminToken, carrierId, destinationId, [
        { containerType: "20GP", agreedQuantity: 2 },
      ]);
      const bookingId = await createBooking(app, adminToken);
      const reserved = await reserve(app, adminToken, bookingId, `release-role-${token.slice(-6)}`, {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
      });
      expect((await release(app, token, reserved.body.allocations[0].id, `release-role-go-${token.slice(-6)}`)).status).toBe(200);
    }
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 2 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-doc-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const denied = await release(app, docToken, reserved.body.allocations[0].id, "release-doc");
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: reserved.body.allocations[0].id } })).status).toBe("reserved");
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-doc" } })).toBe(0);
  });

  it("waits ten seconds for the same release key", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 2 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-wait-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const key = "release-wait";
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    await holder.query(`SELECT pg_advisory_lock(hashtextextended($1::text, 0::bigint))`, [
      idempotencyScope(adminId, "release", key),
    ]);
    const started = Date.now();
    try {
      const response = await release(app, adminToken, reserved.body.allocations[0].id, key);
      expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
      expect((await prisma.allocation.findUniqueOrThrow({ where: { id: reserved.body.allocations[0].id } })).status).toBe("reserved");
      expect(await prisma.idempotencyRecord.count({ where: { operation: "release", idempotencyKey: key } })).toBe(0);
    } finally {
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0::bigint))`, [
        idempotencyScope(adminId, "release", key),
      ]);
      await holder.end();
    }
  }, 20_000);

  it("uses quantity and allocation lock timeout codes", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 2 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-lock-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const allocationId = reserved.body.allocations[0].id as string;
    const quantityHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await quantityHolder.connect();
    await quantityHolder.query("BEGIN");
    await quantityHolder.query(
      `SELECT container_type FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid AND container_type = '20GP' FOR UPDATE`,
      [poolId],
    );
    try {
      const response = await release(app, adminToken, allocationId, "release-quantity-lock");
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("QUANTITY_LOCK_TIMEOUT");
      expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-quantity-lock" } })).toBe(0);
    } finally {
      await quantityHolder.query("ROLLBACK");
      await quantityHolder.end();
    }
    const allocationHolder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await allocationHolder.connect();
    await allocationHolder.query("BEGIN");
    await allocationHolder.query(`SELECT id FROM allocations WHERE id = $1::uuid FOR UPDATE`, [allocationId]);
    try {
      const response = await release(app, adminToken, allocationId, "release-allocation-lock");
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("ALLOCATION_LOCK_TIMEOUT");
      expect((await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } })).status).toBe("reserved");
    } finally {
      await allocationHolder.query("ROLLBACK");
      await allocationHolder.end();
    }
  }, 15_000);

  it("coordinates with reserve, confirm, a second release, and agreed quantity", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
      { containerType: "40DC", agreedQuantity: 4 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-race-setup", {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 4 },
        { voyageId: voyageB, containerType: "40DC", quantity: 1 },
      ],
    });
    const target = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "20GP");
    const sibling = reserved.body.allocations.find((row: { containerType: string }) => row.containerType === "40DC");
    const [released, secondReserve] = await Promise.all([
      release(app, adminToken, target.id, "release-versus-reserve"),
      reserve(app, adminToken, bookingId, "release-versus-reserve-add", {
        monthlyPoolId: poolId,
        lines: [{ voyageId: voyageA, containerType: "40HC", quantity: 1 }],
      }),
    ]);
    expect(released.status).toBe(200);
    expect(secondReserve.status).toBe(409);
    expect(secondReserve.body).toEqual(RESERVE_BLOCKED);
    expect(await prisma.allocation.count({ where: { spareBookingId: bookingId } })).toBe(2);
    expect(await prisma.allocationEvent.count({ where: { allocationId: target.id, event: "released" } })).toBe(1);

    const confirmPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 6 },
    ]);
    const confirmBooking = await createBooking(app, adminToken);
    const confirmReserved = await reserve(app, adminToken, confirmBooking, "release-versus-confirm-setup", {
      monthlyPoolId: confirmPool,
      lines: [
        { voyageId: voyageA, containerType: "20GP", quantity: 2 },
        { voyageId: voyageB, containerType: "20GP", quantity: 1 },
      ],
    });
    const confirmTarget = confirmReserved.body.allocations.find((row: { quantity: number }) => row.quantity === 2);
    const confirmSibling = confirmReserved.body.allocations.find((row: { quantity: number }) => row.quantity === 1);
    const [confirmResult, releaseResult] = await Promise.all([
      confirm(app, adminToken, confirmBooking, "release-versus-confirm"),
      release(app, adminToken, confirmTarget.id, "release-versus-confirm-go"),
    ]);
    expect(releaseResult.status).toBe(200);
    expect(await prisma.allocationEvent.count({ where: { allocationId: confirmTarget.id, event: "released" } })).toBe(1);
    const targetRow = await prisma.allocation.findUniqueOrThrow({ where: { id: confirmTarget.id } });
    const siblingRow = await prisma.allocation.findUniqueOrThrow({ where: { id: confirmSibling.id } });
    expect(targetRow).toMatchObject({ status: "released", quantity: 2, voyageId: voyageA, containerType: "20GP" });
    expect(siblingRow.quantity).toBe(1);
    if (confirmResult.status === 200) {
      expect(siblingRow.status).toBe("confirmed");
      expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: confirmBooking }, event: "confirmed" } })).toBe(2);
    } else {
      expect(confirmResult.status).toBe(409);
      expect(confirmResult.body).toEqual(NOT_RESERVED);
      expect(siblingRow.status).toBe("reserved");
      expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: confirmBooking }, event: "confirmed" } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { operation: "confirm", idempotencyKey: "release-versus-confirm" } })).toBe(0);
    }
    const confirmPoolAfter = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${confirmPool}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(confirmPoolAfter.body, "20GP").availableQuantity).toBe(6 - (siblingRow.status === "reserved" || siblingRow.status === "confirmed" ? 1 : 0));

    const [firstRelease, secondRelease] = await Promise.all([
      release(app, adminToken, sibling.id, "release-compete-a"),
      release(app, adminToken, sibling.id, "release-compete-b"),
    ]);
    const winners = [firstRelease, secondRelease].filter((response) => response.status === 200);
    const losers = [firstRelease, secondRelease].filter((response) => response.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]?.body).toEqual(ALREADY);
    expect(await prisma.allocationEvent.count({ where: { allocationId: sibling.id, event: "released" } })).toBe(1);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-compete-a", httpStatus: 200 } })
      + await prisma.idempotencyRecord.count({ where: { idempotencyKey: "release-compete-b", httpStatus: 200 } })).toBe(1);
    const siblingPool = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(siblingPool.body, "40DC")).toMatchObject({ reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 4 });

    const agreedPool = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 10 },
    ]);
    const agreedBooking = await createBooking(app, adminToken);
    const agreedReserved = await reserve(app, adminToken, agreedBooking, "release-versus-agreed-setup", {
      monthlyPoolId: agreedPool,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 4 }],
    });
    const beforeAgreed = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${agreedPool}`).set("Authorization", `Bearer ${adminToken}`);
    const [agreedRelease, agreedChange] = await Promise.all([
      release(app, adminToken, agreedReserved.body.allocations[0].id, "release-versus-agreed"),
      request(app.getHttpServer())
        .post(`/api/v1/monthly-pools/${agreedPool}/agreed-quantity`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ version: beforeAgreed.body.version, reason: "Lower agreed", quantities: [{ containerType: "20GP", agreedQuantity: 1 }] }),
    ]);
    expect(agreedRelease.status).toBe(200);
    const afterAgreed = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${agreedPool}`).set("Authorization", `Bearer ${adminToken}`);
    expect(await prisma.allocationEvent.count({ where: { allocationId: agreedReserved.body.allocations[0].id, event: "released" } })).toBe(1);
    if (agreedChange.status === 200) {
      expect(quantity(afterAgreed.body, "20GP")).toMatchObject({ agreedQuantity: 1, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 1 });
    } else {
      expect(agreedChange.status).toBe(409);
      expect(agreedChange.body).toEqual(BELOW_ACTIVE);
      expect(quantity(afterAgreed.body, "20GP")).toMatchObject({ agreedQuantity: 10, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 10 });
    }
  });

  it("replays one result when two release requests share a key", async () => {
    const poolId = await createPool(app, adminToken, carrierId, destinationId, [
      { containerType: "20GP", agreedQuantity: 3 },
    ]);
    const bookingId = await createBooking(app, adminToken);
    const reserved = await reserve(app, adminToken, bookingId, "release-shared-setup", {
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 1 }],
    });
    const allocationId = reserved.body.allocations[0].id as string;
    const [left, right] = await Promise.all([
      release(app, adminToken, allocationId, "release-shared"),
      release(app, adminToken, allocationId, "release-shared"),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body).toEqual(right.body);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(1);
    const pool = await request(app.getHttpServer()).get(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(quantity(pool.body, "20GP").availableQuantity).toBe(3);
  });
});

function release(app: NestExpressApplication, token: string, allocationId: string, key: string, body: unknown = {}): Promise<request.Response> {
  return request(app.getHttpServer())
    .post(`/api/v1/allocations/${allocationId}/release`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body as object);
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
  const email = `release-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `RL-${suffix()}`, name: "Release carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Release port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `RL${suffix()}`, vesselId });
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
