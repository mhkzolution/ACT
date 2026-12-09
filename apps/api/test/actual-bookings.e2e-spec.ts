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

const INVALID = { statusCode: 400, message: "Invalid request" };
const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const ALREADY_CANCELLED = { statusCode: 409, message: "Actual Booking is already cancelled" };
const KEY_REUSED = { statusCode: 409, message: "Idempotency key was reused with a different request" };
const ALLOCATION_LOCK = { statusCode: 409, message: "Allocation lock timed out", code: "ALLOCATION_LOCK_TIMEOUT" };
const MISMATCH = { statusCode: 409, message: "Container type and quantity must match the Allocation" };
const NOT_ELIGIBLE = { statusCode: 409, message: "Allocation cannot be linked" };
const CARRIER = { statusCode: 409, message: "Voyage carrier does not match the Monthly Pool carrier" };
const HISTORY = { statusCode: 409, message: "Monthly Pool quantity history must be retained" };
const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("actual booking integration", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "actual-booking-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let superToken = "";
  let adminId = "";
  let superId = "";
  let csId = "";
  let carrierId = "";
  let otherCarrierId = "";
  let destinationId = "";
  let voyageId = "";
  let otherVoyageId = "";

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
    adminId = admin.id;
    csId = cs.id;
    superId = superAdmin.id;
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
    carrierId = await createCarrier(app, adminToken, "AB");
    otherCarrierId = await createCarrier(app, adminToken, "AC");
    carrierIds.push(carrierId, otherCarrierId);
    destinationId = await createDestination(app, adminToken);
    destinationIds.push(destinationId);
    const vessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: `AB-${suffix()}`, name: "Actual vessel", carrierId });
    expect(vessel.status).toBe(200);
    vesselIds.push(vessel.body.id);
    const otherVessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: `AC-${suffix()}`, name: "Other vessel", carrierId: otherCarrierId });
    expect(otherVessel.status).toBe(200);
    vesselIds.push(otherVessel.body.id);
    voyageId = await createVoyage(app, adminToken, vessel.body.id);
    otherVoyageId = await createVoyage(app, adminToken, otherVessel.body.id);
    voyageIds.push(voyageId, otherVoyageId);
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

  it("rejects a voyage whose carrier does not match the monthly pool", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 2);
    const booking = await createSpare(app, adminToken);
    const response = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [{ voyageId: otherVoyageId, containerType: "40HC", quantity: 1 }],
    });
    expect(response.status).toBe(409);
    expect(response.body).toEqual(CARRIER);
    expect(await prisma.allocation.count({ where: { spareBookingId: booking } })).toBe(0);
  });

  it("links only an exact confirmed match and rejects later quantity edits", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 2);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [{ voyageId, containerType: "40HC", quantity: 2 }],
    });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const actual = await request(app.getHttpServer())
      .post("/api/v1/actual-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ containerType: "40HC", quantity: 2 });
    expect(actual.status).toBe(200);
    const tooSmall = await request(app.getHttpServer())
      .post("/api/v1/actual-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ containerType: "40HC", quantity: 1 });
    expect(tooSmall.status).toBe(200);
    const early = await link(app, adminToken, allocationId, key(), actual.body.id);
    expect(early.status).toBe(409);
    expect(early.body).toEqual(NOT_ELIGIBLE);
    const confirmed = await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${booking}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
    expect(confirmed.status).toBe(200);
    const mismatch = await link(app, adminToken, allocationId, key(), tooSmall.body.id);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    expect(await prisma.allocation.findUnique({ where: { id: allocationId } })).toMatchObject({
      actualBookingId: null,
      status: "confirmed",
    });
    const linked = await link(app, csToken, allocationId, key(), actual.body.id);
    expect(linked.status).toBe(200);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/spare-bookings/${booking}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.allocations[0].actualBookingId).toBe(actual.body.id);
    expect(detail.body.allocations[0].etd).toBeTruthy();
    const denied = await link(app, docToken, allocationId, key(), tooSmall.body.id);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const edited = await request(app.getHttpServer())
      .patch(`/api/v1/actual-bookings/${actual.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({ containerType: "40HC", quantity: 1 });
    expect(edited.status).toBe(409);
    expect(edited.body).toEqual(MISMATCH);
    const stored = await prisma.actualBooking.findUniqueOrThrow({ where: { id: actual.body.id } });
    expect(stored.quantity).toBe(2);
    const again = await link(app, adminToken, allocationId, key(), tooSmall.body.id);
    expect(again.status).toBe(409);
    expect(again.body).toEqual(NOT_ELIGIBLE);
  });

  it("cascades cancellation across every allocation and actual booking on the spare booking", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 4);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [
        { voyageId, containerType: "40HC", quantity: 2 },
        { voyageId, containerType: "20GP", quantity: 1 },
      ],
    });
    expect(reserved.status).toBe(200);
    await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${booking}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
    const first = await createActual(app, adminToken, "40HC", 2);
    const second = await createActual(app, adminToken, "20GP", 1);
    const lines = reserved.body.allocations as Array<{ id: string; containerType: string }>;
    await link(app, adminToken, lines.find((line) => line.containerType === "40HC")!.id, key(), first);
    await link(app, adminToken, lines.find((line) => line.containerType === "20GP")!.id, key(), second);
    const blank = await request(app.getHttpServer())
      .post(`/api/v1/actual-bookings/${first}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({ reason: "   " });
    expect(blank.status).toBe(400);
    expect(blank.body).toEqual(INVALID);
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/actual-bookings/${first}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({ reason: " Customer cancelled " });
    expect(cancelled.status).toBe(200);
    const bookings = await prisma.actualBooking.findMany({ where: { id: { in: [first, second] } } });
    expect(bookings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first, status: "cancelled", cancellationKind: "user", cancelReason: "Customer cancelled" }),
      expect.objectContaining({ id: second, status: "cancelled", cancellationKind: "system_cascade", cancelReason: "Customer cancelled", initiatedByActualBookingId: first }),
    ]));
    const allocations = await prisma.allocation.findMany({ where: { spareBookingId: booking } });
    expect(allocations.every((allocation) => allocation.status === "released")).toBe(true);
    const spare = await prisma.spareBooking.findUniqueOrThrow({ where: { id: booking } });
    expect(spare.cancelledAt).toBeTruthy();
    const events = await prisma.actualBookingEvent.findMany({ where: { actualBookingId: second, event: "cancelled" } });
    expect(events[0]?.cancellationKind).toBe("system_cascade");
    const poolAfter = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${pool}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(poolAfter.body.quantities.find((row: { containerType: string }) => row.containerType === "40HC").availableQuantity).toBe(4);
  });

  it("lets SUPER_ADMIN, ADMIN, and CS cancel and rejects DOC without changing data", async () => {
    const callers = [
      { token: superToken, userId: superId },
      { token: adminToken, userId: adminId },
      { token: csToken, userId: csId },
    ];
    for (const caller of callers) {
      const id = await createActual(app, caller.token, "20GP", 1);
      const started = new Date();
      const cancelled = await cancelActual(app, caller.token, id, key(), "Customer cancelled");
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toMatchObject({ actualBookingId: id, spareBookingId: null, cancellationKind: "user", reason: "Customer cancelled", allocations: [] });
      const stored = await prisma.actualBooking.findUniqueOrThrow({ where: { id } });
      expect(stored.status).toBe("cancelled");
      expect(stored.cancelReason).toBe("Customer cancelled");
      expect(stored.cancelledByUserId).toBe(caller.userId);
      expect(stored.cancelledAt && stored.cancelledAt >= started).toBe(true);
      const events = await prisma.actualBookingEvent.findMany({ where: { actualBookingId: id, event: "cancelled" } });
      expect(events).toHaveLength(1);
      expect(events[0]?.actorUserId).toBe(caller.userId);
      expect(events[0]?.createdAt >= started).toBe(true);
    }
    const readable = await createActual(app, adminToken, "40DC", 1);
    const beforeBooking = await prisma.actualBooking.findUniqueOrThrow({ where: { id: readable } });
    const beforeEvents = await prisma.actualBookingEvent.count({ where: { actualBookingId: readable } });
    const denied = await cancelActual(app, docToken, readable, "actual-doc-deny", "Customer cancelled");
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const afterBooking = await prisma.actualBooking.findUniqueOrThrow({ where: { id: readable } });
    expect(afterBooking).toMatchObject({ status: beforeBooking.status, cancelReason: beforeBooking.cancelReason, cancelledAt: beforeBooking.cancelledAt, version: beforeBooking.version });
    expect(await prisma.actualBookingEvent.count({ where: { actualBookingId: readable } })).toBe(beforeEvents);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey: "actual-doc-deny" } })).toBe(0);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/actual-bookings/${readable}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.status).toBe("active");
  });

  it("rejects a missing reason, replays the same key, and rejects a changed reason or a second cancel", async () => {
    const id = await createActual(app, adminToken, "40HC", 1);
    const missing = await request(app.getHttpServer())
      .post(`/api/v1/actual-bookings/${id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual(INVALID);
    const blank = await cancelActual(app, adminToken, id, key(), "   ");
    expect(blank.status).toBe(400);
    expect(blank.body).toEqual(INVALID);
    const idempotencyKey = key();
    const first = await cancelActual(app, adminToken, id, idempotencyKey, " Customer cancelled ");
    expect(first.status).toBe(200);
    const replay = await cancelActual(app, adminToken, id, idempotencyKey, "Customer cancelled");
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.actualBookingEvent.count({ where: { actualBookingId: id, event: "cancelled" } })).toBe(1);
    const changed = await cancelActual(app, adminToken, id, idempotencyKey, "A different reason");
    expect(changed.status).toBe(409);
    expect(changed.body).toEqual(KEY_REUSED);
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id } })).cancelReason).toBe("Customer cancelled");
    const again = await cancelActual(app, adminToken, id, key(), "Customer cancelled");
    expect(again.status).toBe(409);
    expect(again.body).toEqual(ALREADY_CANCELLED);
    expect(await prisma.actualBookingEvent.count({ where: { actualBookingId: id, event: "cancelled" } })).toBe(1);
  });

  it("rolls back a linked cancellation when the allocation lock times out", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 1);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [{ voyageId, containerType: "40HC", quantity: 1 }],
    });
    expect(reserved.status).toBe(200);
    await request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${booking}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
    const actual = await createActual(app, adminToken, "40HC", 1);
    const allocationId = reserved.body.allocations[0].id as string;
    expect((await link(app, adminToken, allocationId, key(), actual)).status).toBe(200);
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    await holder.query("BEGIN");
    await holder.query(`SELECT id FROM allocations WHERE id = $1::uuid FOR UPDATE`, [allocationId]);
    const idempotencyKey = key();
    try {
      const response = await cancelActual(app, adminToken, actual, idempotencyKey, "Customer cancelled");
      expect(response.status).toBe(409);
      expect(response.body).toEqual(ALLOCATION_LOCK);
    } finally {
      await holder.query("ROLLBACK");
      await holder.end();
    }
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: actual } })).status).toBe("active");
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } })).status).toBe("confirmed");
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: booking } })).cancelledAt).toBeNull();
    expect(await prisma.actualBookingEvent.count({ where: { actualBookingId: actual, event: "cancelled" } })).toBe(0);
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { idempotencyKey } })).toBe(0);
  });

  it("keeps allocations when voyage ETD changes and refuses pool deletion while history exists", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 1);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [{ voyageId, containerType: "40DC", quantity: 1 }],
    });
    expect(reserved.status).toBe(200);
    const before = await prisma.allocation.findUniqueOrThrow({ where: { id: reserved.body.allocations[0].id } });
    const current = await request(app.getHttpServer())
      .get(`/api/v1/voyages/${voyageId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    const cleared = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${voyageId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ etd: null, reason: "Clear ETD", version: current.body.version });
    expect(cleared.status).toBe(200);
    const after = await prisma.allocation.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.status).toBe(before.status);
    expect(after.quantity).toBe(before.quantity);
    expect(after.voyageId).toBe(before.voyageId);
    const linked = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${pool}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(linked.status).toBe(409);
    expect(linked.body).toEqual({ statusCode: 409, message: "Monthly Pool has allocations" });
    const empty = await createPool(app, adminToken, carrierId, destinationId, 0);
    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${empty}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);
    expect(await prisma.monthlyPool.findUnique({ where: { id: empty } })).toBeNull();
    const retained = await createPool(app, adminToken, carrierId, destinationId, 1);
    const changed = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${retained}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 1, reason: "Keep history", quantities: [{ containerType: "20GP", agreedQuantity: 2 }] });
    expect(changed.status).toBe(200);
    const blocked = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${retained}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toEqual(HISTORY);
    expect(await prisma.monthlyPool.findUnique({ where: { id: pool } })).toBeTruthy();
  });

  it("reduces a matched quantity and then reduces the latest quantity only", async () => {
    const linked = await linkConfirmed(app, adminToken, carrierId, destinationId, voyageId, 10);
    const first = await reduce(app, csToken, linked.actualId, key(), { newQuantity: 6, reason: "First cut", version: 1, confirmZero: false });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      previousQuantity: 10,
      newQuantity: 6,
      returnedQuantity: 4,
      reasonKind: "reduction",
      allocationStatus: "confirmed",
      actualBookingStatus: "active",
      containerType: "40HC",
      version: 2,
    });
    expect(await available(app, docToken, linked.poolId, "40HC")).toBe(4);
    const stored = await prisma.allocation.findUniqueOrThrow({ where: { id: linked.allocationId } });
    expect(stored).toMatchObject({ quantity: 6, status: "confirmed", containerType: "40HC", actualBookingId: linked.actualId });
    const second = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 4, reason: "Second cut", version: 2, confirmZero: false });
    expect(second.status).toBe(200);
    expect(second.body.returnedQuantity).toBe(2);
    expect(second.body.previousQuantity).toBe(6);
    expect(await available(app, docToken, linked.poolId, "40HC")).toBe(6);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/actual-bookings/${linked.actualId}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(history.status).toBe(200);
    expect(history.body.reductions.map((row: { previousQuantity: number }) => row.previousQuantity)).toEqual([6, 10]);
    const replayKey = key();
    const replay = await reduce(app, superToken, linked.actualId, replayKey, { newQuantity: 1, reason: "Final cut", version: 3, confirmZero: false });
    expect(replay.status).toBe(200);
    const again = await reduce(app, superToken, linked.actualId, replayKey, { newQuantity: 1, reason: "Final cut", version: 3, confirmZero: false });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(replay.body);
    expect(await prisma.actualBookingReduction.count({ where: { actualBookingId: linked.actualId, newQuantity: 1 } })).toBe(1);
    const changed = await reduce(app, superToken, linked.actualId, replayKey, { newQuantity: 0, reason: "Final cut", version: 3, confirmZero: true });
    expect(changed.status).toBe(409);
    expect(changed.body).toEqual(KEY_REUSED);
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualId } })).quantity).toBe(1);
  });

  it("cancels only the selected booking when quantity becomes zero", async () => {
    const pool = await createPool(app, adminToken, carrierId, destinationId, 10);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [
        { voyageId, containerType: "40HC", quantity: 5 },
        { voyageId, containerType: "20GP", quantity: 2 },
      ],
    });
    expect(reserved.status).toBe(200);
    await confirmSpare(app, adminToken, booking);
    const lines = reserved.body.allocations as Array<{ id: string; containerType: string }>;
    const selectedAllocation = lines.find((line) => line.containerType === "40HC")!.id;
    const siblingAllocation = lines.find((line) => line.containerType === "20GP")!.id;
    const selected = await createActual(app, adminToken, "40HC", 5);
    const sibling = await createActual(app, adminToken, "20GP", 2);
    expect((await link(app, adminToken, selectedAllocation, key(), selected)).status).toBe(200);
    expect((await link(app, adminToken, siblingAllocation, key(), sibling)).status).toBe(200);
    const declined = await reduce(app, adminToken, selected, key(), { newQuantity: 0, reason: "Stop", version: 1, confirmZero: false });
    expect(declined.status).toBe(400);
    expect(declined.body).toEqual(INVALID);
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: selected } })).status).toBe("active");
    expect(await prisma.actualBookingReduction.count({ where: { actualBookingId: selected } })).toBe(0);
    const zero = await reduce(app, csToken, selected, key(), { newQuantity: 0, reason: "Stop this booking", version: 1, confirmZero: true });
    expect(zero.status).toBe(200);
    expect(zero.body).toMatchObject({
      previousQuantity: 5,
      newQuantity: 0,
      returnedQuantity: 5,
      reasonKind: "cancellation",
      allocationStatus: "released",
      actualBookingStatus: "cancelled",
    });
    expect(await prisma.actualBooking.findUniqueOrThrow({ where: { id: selected } })).toMatchObject({
      status: "cancelled",
      quantity: 0,
      cancellationKind: "reduction",
      cancelReason: "Stop this booking",
    });
    expect(await prisma.actualBooking.findUniqueOrThrow({ where: { id: sibling } })).toMatchObject({ status: "active", quantity: 2, cancellationKind: null });
    expect(await prisma.allocation.findUniqueOrThrow({ where: { id: selectedAllocation } })).toMatchObject({
      status: "released",
      quantity: 5,
      actualBookingId: selected,
    });
    expect(await prisma.allocation.findUniqueOrThrow({ where: { id: siblingAllocation } })).toMatchObject({ status: "confirmed", quantity: 2 });
    expect((await prisma.spareBooking.findUniqueOrThrow({ where: { id: booking } })).cancelledAt).toBeNull();
    expect(await available(app, docToken, pool, "40HC")).toBe(10);
    expect(await available(app, docToken, pool, "20GP")).toBe(8);
    const detail = await request(app.getHttpServer()).get(`/api/v1/actual-bookings/${selected}`).set("Authorization", `Bearer ${docToken}`);
    expect(detail.body.reductions).toHaveLength(1);
    expect(detail.body.reductions[0].returnedQuantity).toBe(5);
    const denied = await reduce(app, docToken, sibling, key(), { newQuantity: 1, reason: "Doc", version: 1, confirmZero: false });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: sibling } })).quantity).toBe(2);
  });

  it("rejects a mismatched quantity, a non-reducing quantity, a stale version, and a blank reason", async () => {
    const linked = await linkConfirmed(app, adminToken, carrierId, destinationId, voyageId, 8);
    await prisma.allocation.update({ where: { id: linked.allocationId }, data: { quantity: 6 } });
    const mismatch = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 4, reason: "Mismatch", version: 1, confirmZero: false });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual({ statusCode: 409, message: "Actual Booking quantity and Allocation quantity must match before reduction" });
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualId } })).quantity).toBe(8);
    await prisma.allocation.update({ where: { id: linked.allocationId }, data: { quantity: 8 } });
    const same = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 8, reason: "Same", version: 1, confirmZero: false });
    expect(same.status).toBe(409);
    expect(same.body).toEqual({ statusCode: 409, message: "New quantity must be lower than the current quantity" });
    const negative = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: -1, reason: "Negative", version: 1, confirmZero: false });
    expect(negative.status).toBe(400);
    const blank = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 3, reason: "   ", version: 1, confirmZero: false });
    expect(blank.status).toBe(400);
    const typed = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 3, reason: "Typed", version: 1, confirmZero: false, containerType: "20GP" });
    expect(typed.status).toBe(400);
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: linked.allocationId } })).containerType).toBe("40HC");
    const reduced = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 3, reason: "Typed", version: 1, confirmZero: false });
    expect(reduced.status).toBe(200);
    const stale = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 1, reason: "Stale", version: 1, confirmZero: false });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ statusCode: 409, message: "Actual Booking changed before the command completed" });
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualId } })).quantity).toBe(3);
  });

  it("rolls back a reduction when history cannot be stored", async () => {
    const linked = await linkConfirmed(app, adminToken, carrierId, destinationId, voyageId, 4);
    const owner = await ownerDb();
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS fd_s18_fail_reduction ON actual_booking_reductions`);
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS fd_s18_fail_reduction()`);
    await owner.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION fd_s18_fail_reduction() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'forced reduction failure';
      END;
      $$
    `);
    await owner.$executeRawUnsafe(`
      CREATE TRIGGER fd_s18_fail_reduction
      BEFORE INSERT ON actual_booking_reductions
      FOR EACH ROW EXECUTE FUNCTION fd_s18_fail_reduction()
    `);
    try {
      const failed = await reduce(app, adminToken, linked.actualId, key(), { newQuantity: 2, reason: "Fail", version: 1, confirmZero: false });
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualId } })).quantity).toBe(4);
      expect((await prisma.allocation.findUniqueOrThrow({ where: { id: linked.allocationId } })).quantity).toBe(4);
      expect(await prisma.actualBookingReduction.count({ where: { actualBookingId: linked.actualId } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { resourceId: linked.actualId, operation: "actual_booking_reduce" } })).toBe(0);
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS fd_s18_fail_reduction ON actual_booking_reductions`);
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS fd_s18_fail_reduction()`);
    }
  });

  it("lets one concurrent reduction win and keeps a full cancellation race consistent", async () => {
    const linked = await linkConfirmed(app, adminToken, carrierId, destinationId, voyageId, 9);
    const firstKey = key();
    const secondKey = key();
    const [left, right] = await Promise.all([
      reduce(app, adminToken, linked.actualId, firstKey, { newQuantity: 5, reason: "Race", version: 1, confirmZero: false }),
      reduce(app, csToken, linked.actualId, secondKey, { newQuantity: 5, reason: "Race", version: 1, confirmZero: false }),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect((await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualId } })).quantity).toBe(5);
    expect(await prisma.actualBookingReduction.count({ where: { actualBookingId: linked.actualId } })).toBe(1);
    expect(await available(app, adminToken, linked.poolId, "40HC")).toBe(4);

    const pool = await createPool(app, adminToken, carrierId, destinationId, 8);
    const booking = await createSpare(app, adminToken);
    const reserved = await reserve(app, adminToken, booking, key(), {
      monthlyPoolId: pool,
      lines: [
        { voyageId, containerType: "40HC", quantity: 3 },
        { voyageId, containerType: "20GP", quantity: 1 },
      ],
    });
    await confirmSpare(app, adminToken, booking);
    const lines = reserved.body.allocations as Array<{ id: string; containerType: string }>;
    const selected = await createActual(app, adminToken, "40HC", 3);
    const sibling = await createActual(app, adminToken, "20GP", 1);
    await link(app, adminToken, lines.find((line) => line.containerType === "40HC")!.id, key(), selected);
    await link(app, adminToken, lines.find((line) => line.containerType === "20GP")!.id, key(), sibling);
    const [reduced, cancelled] = await Promise.all([
      reduce(app, adminToken, selected, key(), { newQuantity: 0, reason: "Zero race", version: 1, confirmZero: true }),
      cancelActual(app, csToken, selected, key(), "Full cancel"),
    ]);
    const selectedRow = await prisma.actualBooking.findUniqueOrThrow({ where: { id: selected } });
    const siblingRow = await prisma.actualBooking.findUniqueOrThrow({ where: { id: sibling } });
    const spare = await prisma.spareBooking.findUniqueOrThrow({ where: { id: booking } });
    const reductionCount = await prisma.actualBookingReduction.count({ where: { actualBookingId: selected } });
    if (selectedRow.cancellationKind === "reduction") {
      expect(reduced.status).toBe(200);
      expect(cancelled.status).toBe(409);
      expect(siblingRow.status).toBe("active");
      expect(spare.cancelledAt).toBeNull();
      expect(reductionCount).toBe(1);
    } else {
      expect(cancelled.status).toBe(200);
      expect(reduced.status).toBe(409);
      expect(selectedRow.cancellationKind).toBe("user");
      expect(siblingRow).toMatchObject({ status: "cancelled", cancellationKind: "system_cascade" });
      expect(spare.cancelledAt).not.toBeNull();
      expect(reductionCount).toBe(0);
    }
    expect(await available(app, adminToken, pool, "40HC")).toBe(8);
  });
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function key(): string {
  return `ab-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `actual-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string, prefix: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `${prefix}-${suffix()}`, name: "Actual carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Actual port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `VY${suffix()}`, vesselId, etd: "2026-07-01T00:00:00.000Z" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createPool(app: NestExpressApplication, token: string, carrierId: string, destinationId: string, quantity: number): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/monthly-pools")
    .set("Authorization", `Bearer ${token}`)
    .send({
      carrierId,
      destinationId,
      month: "2026-08",
      quantities: [
        { containerType: "20GP", agreedQuantity: quantity },
        { containerType: "40DC", agreedQuantity: quantity },
        { containerType: "40HC", agreedQuantity: quantity },
      ],
    });
  expect(response.status).toBe(200);
  poolIds.push(response.body.id);
  return response.body.id as string;
}

async function createSpare(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/spare-bookings")
    .set("Authorization", `Bearer ${token}`)
    .send({});
  expect(response.status).toBe(200);
  bookingIds.push(response.body.id);
  return response.body.id as string;
}

function reserve(app: NestExpressApplication, token: string, bookingId: string, idempotencyKey: string, body: unknown) {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/reserve`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", idempotencyKey)
    .send(body as object);
}

function link(app: NestExpressApplication, token: string, allocationId: string, idempotencyKey: string, actualBookingId: string) {
  return request(app.getHttpServer())
    .post(`/api/v1/allocations/${allocationId}/link`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", idempotencyKey)
    .send({ actualBookingId });
}

function confirmSpare(app: NestExpressApplication, token: string, bookingId: string) {
  return request(app.getHttpServer())
    .post(`/api/v1/spare-bookings/${bookingId}/confirm`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key())
    .send({});
}

function reduce(
  app: NestExpressApplication,
  token: string,
  id: string,
  idempotencyKey: string,
  body: { newQuantity: number; reason: string; version: number; confirmZero: boolean; containerType?: string },
) {
  return request(app.getHttpServer())
    .post(`/api/v1/actual-bookings/${id}/reduce`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", idempotencyKey)
    .send(body);
}

async function available(app: NestExpressApplication, token: string, poolId: string, containerType: string): Promise<number> {
  const response = await request(app.getHttpServer())
    .get(`/api/v1/monthly-pools/${poolId}`)
    .set("Authorization", `Bearer ${token}`);
  expect(response.status).toBe(200);
  const row = response.body.quantities.find((item: { containerType: string }) => item.containerType === containerType);
  return row.availableQuantity as number;
}

async function linkConfirmed(
  app: NestExpressApplication,
  token: string,
  carrierId: string,
  destinationId: string,
  voyageId: string,
  quantity: number,
): Promise<{ poolId: string; bookingId: string; actualId: string; allocationId: string }> {
  const poolId = await createPool(app, token, carrierId, destinationId, quantity);
  const bookingId = await createSpare(app, token);
  const reserved = await reserve(app, token, bookingId, key(), {
    monthlyPoolId: poolId,
    lines: [{ voyageId, containerType: "40HC", quantity }],
  });
  expect(reserved.status).toBe(200);
  expect((await confirmSpare(app, token, bookingId)).status).toBe(200);
  const allocationId = reserved.body.allocations[0].id as string;
  const actualId = await createActual(app, token, "40HC", quantity);
  expect((await link(app, token, allocationId, key(), actualId)).status).toBe(200);
  return { poolId, bookingId, actualId, allocationId };
}

function cancelActual(app: NestExpressApplication, token: string, id: string, idempotencyKey: string, reason: string) {
  return request(app.getHttpServer())
    .post(`/api/v1/actual-bookings/${id}/cancel`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", idempotencyKey)
    .send({ reason });
}

async function createActual(app: NestExpressApplication, token: string, containerType: string, quantity: number): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/actual-bookings")
    .set("Authorization", `Bearer ${token}`)
    .send({ containerType, quantity });
  expect(response.status).toBe(200);
  return response.body.id as string;
}
