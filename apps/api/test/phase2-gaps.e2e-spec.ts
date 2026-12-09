import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const poolIds: string[] = [];
const bookingIds: string[] = [];

describe("phase 2 remaining gaps", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "phase2-gap-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  let adminToken = "";
  let adminId = "";
  let carrierId = "";
  let destinationId = "";
  let voyageId = "";
  let secondVoyageId = "";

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
    emails.push(admin.email);
    adminId = admin.id;
    adminToken = await login(app, admin.email, password);
    carrierId = await createCarrier(app, adminToken);
    carrierIds.push(carrierId);
    destinationId = await createDestination(app, adminToken);
    destinationIds.push(destinationId);
    const vessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: `GP-${suffix()}`, name: "Gap vessel", carrierId });
    expect(vessel.status).toBe(200);
    vesselIds.push(vessel.body.id);
    voyageId = await createVoyage(app, adminToken, vessel.body.id);
    secondVoyageId = await createVoyage(app, adminToken, vessel.body.id);
    voyageIds.push(voyageId, secondVoyageId);
    await installFaultTriggers();
  });

  afterAll(async () => {
    await removeFaultTriggers();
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

  it("rolls back when the second actual booking update fails", async () => {
    const linked = await linkPair();
    const before = await capture(linked);
    await armFault("actual_booking_update", 1);
    try {
      const response = await cancelBooking(linked.firstId, "Fault after first booking");
      expect(response.status).toBe(500);
      expect(await capture(linked)).toEqual(before);
    } finally {
      await clearFault();
    }
  });

  it("rolls back when the first allocation release fails after both bookings were updated", async () => {
    const linked = await linkPair();
    const before = await capture(linked);
    await armFault("allocation_update", 0);
    try {
      const response = await cancelBooking(linked.firstId, "Fault before allocation release");
      expect(response.status).toBe(500);
      expect(await capture(linked)).toEqual(before);
    } finally {
      await clearFault();
    }
  });

  it("rolls back when the second allocation event fails", async () => {
    const linked = await linkPair();
    const before = await capture(linked);
    await armFault("allocation_event", 1);
    try {
      const response = await cancelBooking(linked.firstId, "Fault during release events");
      expect(response.status).toBe(500);
      expect(await capture(linked)).toEqual(before);
    } finally {
      await clearFault();
    }
  });

  it("rolls back when spare booking cancellation fails", async () => {
    const linked = await linkPair();
    const before = await capture(linked);
    await armFault("spare_booking_update", 0);
    try {
      const response = await cancelBooking(linked.firstId, "Fault before spare cancellation");
      expect(response.status).toBe(500);
      expect(await capture(linked)).toEqual(before);
    } finally {
      await clearFault();
    }
  });

  it("rolls back when the idempotency success row fails", async () => {
    const linked = await linkPair();
    const before = await capture(linked);
    await armFault("idempotency_insert", 0);
    try {
      const response = await cancelBooking(linked.firstId, "Fault before idempotency");
      expect(response.status).toBe(500);
      expect(await capture(linked)).toEqual(before);
    } finally {
      await clearFault();
    }
  });

  it("lets one cascade win when two actual bookings in the same spare booking are cancelled together", async () => {
    const linked = await linkPair();
    const [left, right] = await Promise.all([
      cancelBooking(linked.firstId, "First cascade"),
      cancelBooking(linked.secondId, "Second cascade"),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual([200, 409]);
    const bookings = await prisma.actualBooking.findMany({ where: { id: { in: [linked.firstId, linked.secondId] } } });
    expect(bookings.every((booking) => booking.status === "cancelled")).toBe(true);
    expect(bookings.map((booking) => booking.cancellationKind).sort()).toEqual(["system_cascade", "user"]);
    const allocations = await prisma.allocation.findMany({ where: { spareBookingId: linked.spareBookingId } });
    expect(allocations.every((allocation) => allocation.status === "released")).toBe(true);
    expect(await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: linked.spareBookingId }, event: "released" } })).toBe(2);
    const spare = await prisma.spareBooking.findUniqueOrThrow({ where: { id: linked.spareBookingId } });
    expect(spare.cancelledAt).toBeTruthy();
    const pool = await readPool(linked.poolId);
    expect(pool.quantities.find((row) => row.containerType === "40HC")?.availableQuantity).toBe(4);
  });

  it("does not link a released allocation or release an allocation twice", async () => {
    const poolId = await createPool(4);
    const spareBookingId = await createSpare();
    const reserved = await reserve(spareBookingId, key(), {
      monthlyPoolId: poolId,
      lines: [{ voyageId, containerType: "40HC", quantity: 2 }],
    });
    expect(reserved.status).toBe(200);
    expect((await confirm(spareBookingId)).status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const actualId = await createActual("40HC", 2);
    const [linked, released] = await Promise.all([
      link(allocationId, key(), actualId),
      release(allocationId, key()),
    ]);
    expect([200, 409]).toContain(linked.status);
    expect([200, 409]).toContain(released.status);
    const allocation = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    expect(await prisma.allocationEvent.count({ where: { allocationId, event: "released" } })).toBe(allocation.status === "released" ? 1 : 0);
    if (linked.status === 200) {
      expect(allocation.actualBookingId).toBe(actualId);
    } else {
      expect(allocation.status).toBe("released");
      expect(allocation.actualBookingId).toBeNull();
    }
    const pool = await readPool(poolId);
    const available = pool.quantities.find((row) => row.containerType === "40HC")?.availableQuantity;
    expect(available).toBe(allocation.status === "released" ? 4 : 2);
  });

  it("keeps the linked quantity when an edit races a cascade cancellation", async () => {
    const linked = await linkPair();
    const [edited, cancelled] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/actual-bookings/${linked.firstId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .set("Idempotency-Key", key())
        .send({ containerType: "40HC", quantity: 1 }),
      cancelBooking(linked.firstId, "Cancel during edit"),
    ]);
    expect(edited.status).toBe(409);
    expect(cancelled.status).toBe(200);
    const booking = await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.firstId } });
    expect(booking.status).toBe("cancelled");
    expect(booking.quantity).toBe(2);
    expect(await prisma.actualBookingEvent.count({ where: { actualBookingId: linked.firstId, event: "updated" } })).toBe(0);
    const allocations = await prisma.allocation.findMany({ where: { spareBookingId: linked.spareBookingId } });
    expect(allocations.every((allocation) => allocation.status === "released")).toBe(true);
  });

  it("rejects a reserve that would pass a concurrent agreed-quantity reduction", async () => {
    const poolId = await createPool(4);
    const spareBookingId = await createSpare();
    const current = await readPool(poolId);
    const [reserved, reduced] = await Promise.all([
      reserve(spareBookingId, key(), {
        monthlyPoolId: poolId,
        lines: [{ voyageId, containerType: "40HC", quantity: 3 }],
      }),
      request(app.getHttpServer())
        .post(`/api/v1/monthly-pools/${poolId}/agreed-quantity`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ version: current.version, reason: "Reduce", quantities: [{ containerType: "40HC", agreedQuantity: 2 }] }),
    ]);
    const pool = await readPool(poolId);
    const high = pool.quantities.find((row) => row.containerType === "40HC");
    expect((high?.availableQuantity ?? 0) >= 0).toBe(true);
    if (reserved.status === 200) {
      expect(reduced.status).toBe(409);
      expect(high).toMatchObject({ agreedQuantity: 4, reservedQuantity: 3, availableQuantity: 1 });
    } else {
      expect(reduced.status).toBe(200);
      expect(reserved.status).toBe(409);
      expect(high).toMatchObject({ agreedQuantity: 2, reservedQuantity: 0, availableQuantity: 2 });
      expect(await prisma.allocation.count({ where: { spareBookingId } })).toBe(0);
    }
  });

  it("deletes an untouched pool and keeps a pool after quantity history is written", async () => {
    const eligible = await createPool(0);
    expect(await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: eligible } })).toBe(0);
    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${eligible}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);
    expect(await prisma.monthlyPool.findUnique({ where: { id: eligible } })).toBeNull();

    const retained = await createPool(1);
    const changed = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${retained}/agreed-quantity`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: 1, reason: "Keep this history", quantities: [{ containerType: "20GP", agreedQuantity: 2 }] });
    expect(changed.status).toBe(200);
    const historyBefore = await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: retained } });
    expect(historyBefore).toBe(1);
    const blocked = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${retained}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toBe("Monthly Pool quantity history must be retained");
    expect(await prisma.monthlyPool.findUnique({ where: { id: retained } })).toBeTruthy();
    expect(await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: retained } })).toBe(historyBefore);
  });

  it("rejects deletion when a spare booking is linked, including when that booking has allocations", async () => {
    const linkedOnly = await createPool(1);
    const emptyBooking = await createSpare();
    const owner = await ownerDb();
    await owner.spareBooking.update({ where: { id: emptyBooking }, data: { monthlyPoolId: linkedOnly } });
    const withBooking = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${linkedOnly}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(withBooking.status).toBe(409);
    expect(withBooking.body.message).toBe("Monthly Pool is linked to a Spare Booking");
    expect(await prisma.allocation.count({ where: { monthlyPoolId: linkedOnly } })).toBe(0);
    expect(await prisma.monthlyPool.findUnique({ where: { id: linkedOnly } })).toBeTruthy();

    const allocated = await createPool(1);
    const spareBookingId = await createSpare();
    expect((await reserve(spareBookingId, key(), {
      monthlyPoolId: allocated,
      lines: [{ voyageId: secondVoyageId, containerType: "20GP", quantity: 1 }],
    })).status).toBe(200);
    const withAllocation = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${allocated}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(withAllocation.status).toBe(409);
    expect(withAllocation.body.message).toBe("Monthly Pool has allocations");
    expect(await prisma.allocation.count({ where: { monthlyPoolId: allocated } })).toBe(1);
    expect(await prisma.monthlyPool.findUnique({ where: { id: allocated } })).toBeTruthy();
  });

  it("does not delete a pool while a reserve is linking it", async () => {
    const poolId = await createPool(2);
    const spareBookingId = await createSpare();
    const historyBefore = await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: poolId } });
    const [deleted, reserved] = await Promise.all([
      request(app.getHttpServer()).delete(`/api/v1/monthly-pools/${poolId}`).set("Authorization", `Bearer ${adminToken}`),
      reserve(spareBookingId, key(), {
        monthlyPoolId: poolId,
        lines: [{ voyageId, containerType: "40DC", quantity: 1 }],
      }),
    ]);
    const pool = await prisma.monthlyPool.findUnique({ where: { id: poolId } });
    const allocations = await prisma.allocation.count({ where: { spareBookingId } });
    expect(await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: poolId } })).toBe(historyBefore);
    if (deleted.status === 200) {
      expect(reserved.status).toBe(404);
      expect(pool).toBeNull();
      expect(allocations).toBe(0);
    } else {
      expect(deleted.status).toBe(409);
      expect(reserved.status).toBe(200);
      expect(pool).toBeTruthy();
      expect(allocations).toBe(1);
    }
  });

  it("leaves an empty pool in place because the runtime role cannot delete it", async () => {
    const owner = await ownerDb();
    const pool = await owner.monthlyPool.create({
      data: { carrierId, destinationId, monthStart: new Date("2026-09-01T00:00:00.000Z"), createdByUserId: adminId },
    });
    poolIds.push(pool.id);
    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${pool.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);
    expect(await prisma.monthlyPool.findUnique({ where: { id: pool.id } })).toBeNull();
    const kept = await owner.monthlyPool.create({
      data: { carrierId, destinationId, monthStart: new Date("2026-09-01T00:00:00.000Z"), createdByUserId: adminId },
    });
    poolIds.push(kept.id);
    await expect(
      prisma.$executeRaw`DELETE FROM monthly_pools WHERE id = ${kept.id}::uuid`,
    ).rejects.toThrow(/42501|permission denied/);
    expect(await prisma.monthlyPool.findUnique({ where: { id: kept.id } })).toBeTruthy();
  });

  async function linkPair(): Promise<{ poolId: string; spareBookingId: string; firstId: string; secondId: string }> {
    const poolId = await createPool(4);
    const spareBookingId = await createSpare();
    const reserved = await reserve(spareBookingId, key(), {
      monthlyPoolId: poolId,
      lines: [
        { voyageId, containerType: "40HC", quantity: 2 },
        { voyageId: secondVoyageId, containerType: "20GP", quantity: 1 },
      ],
    });
    expect(reserved.status).toBe(200);
    expect((await confirm(spareBookingId)).status).toBe(200);
    const lines = reserved.body.allocations as Array<{ id: string; containerType: string }>;
    const firstId = await createActual("40HC", 2);
    const secondId = await createActual("20GP", 1);
    expect((await link(lines.find((line) => line.containerType === "40HC")!.id, key(), firstId)).status).toBe(200);
    expect((await link(lines.find((line) => line.containerType === "20GP")!.id, key(), secondId)).status).toBe(200);
    return { poolId, spareBookingId, firstId, secondId };
  }

  async function capture(linked: { poolId: string; spareBookingId: string; firstId: string; secondId: string }) {
    const bookings = await prisma.actualBooking.findMany({
      where: { id: { in: [linked.firstId, linked.secondId] } },
      orderBy: { id: "asc" },
      select: { id: true, status: true, quantity: true, cancelReason: true, cancellationKind: true },
    });
    const allocations = await prisma.allocation.findMany({
      where: { spareBookingId: linked.spareBookingId },
      orderBy: { id: "asc" },
      select: { id: true, status: true, actualBookingId: true, quantity: true },
    });
    const spare = await prisma.spareBooking.findUniqueOrThrow({
      where: { id: linked.spareBookingId },
      select: { cancelledAt: true, cancelReason: true },
    });
    const pool = await readPool(linked.poolId);
    return {
      bookings,
      allocations,
      spare: { cancelledAt: spare.cancelledAt?.toISOString() ?? null, cancelReason: spare.cancelReason },
      releasedEvents: await prisma.allocationEvent.count({ where: { allocation: { spareBookingId: linked.spareBookingId }, event: "released" } }),
      cancelledEvents: await prisma.actualBookingEvent.count({ where: { actualBookingId: { in: [linked.firstId, linked.secondId] }, event: "cancelled" } }),
      idempotency: await prisma.idempotencyRecord.count({ where: { resourceId: { in: [linked.firstId, linked.secondId] }, operation: "actual_booking_cancel" } }),
      available: pool.quantities.map((row) => ({ containerType: row.containerType, availableQuantity: row.availableQuantity })),
    };
  }

  function cancelBooking(id: string, reason: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/actual-bookings/${id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({ reason });
  }

  async function createPool(quantity: number): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/monthly-pools")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        carrierId,
        destinationId,
        month: "2026-09",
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

  async function createSpare(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/spare-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(response.status).toBe(200);
    bookingIds.push(response.body.id);
    return response.body.id as string;
  }

  function reserve(spareBookingId: string, idempotencyKey: string, body: unknown) {
    return request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${spareBookingId}/reserve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", idempotencyKey)
      .send(body as object);
  }

  function confirm(spareBookingId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${spareBookingId}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
  }

  function link(allocationId: string, idempotencyKey: string, actualBookingId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/allocations/${allocationId}/link`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ actualBookingId });
  }

  function release(allocationId: string, idempotencyKey: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/allocations/${allocationId}/release`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({});
  }

  async function createActual(containerType: string, quantity: number): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/actual-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ containerType, quantity });
    expect(response.status).toBe(200);
    return response.body.id as string;
  }

  async function readPool(id: string): Promise<{ version: number; quantities: Array<{ containerType: string; agreedQuantity: number; reservedQuantity: number; availableQuantity: number }> }> {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    return response.body;
  }
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function key(): string {
  return `gap-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `gap-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `GP-${suffix()}`, name: "Gap carrier" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Gap port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVoyage(app: NestExpressApplication, token: string, vesselId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: `GP${suffix()}`, vesselId, etd: "2026-09-01T00:00:00.000Z" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

const faultTriggers = [
  ["act_test_fault_actual_bookings", "actual_bookings", "UPDATE", "actual_booking_update"],
  ["act_test_fault_allocations", "allocations", "UPDATE", "allocation_update"],
  ["act_test_fault_allocation_events", "allocation_events", "INSERT", "allocation_event"],
  ["act_test_fault_spare_bookings", "spare_bookings", "UPDATE", "spare_booking_update"],
  ["act_test_fault_idempotency", "idempotency_records", "INSERT", "idempotency_insert"],
] as const;

async function installFaultTriggers(): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS act_test_faults (
      target text PRIMARY KEY,
      allow_count integer NOT NULL,
      seen integer NOT NULL DEFAULT 0
    )
  `);
  await owner.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION act_test_fault_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
    DECLARE next_seen integer; allowed integer;
    BEGIN
      UPDATE act_test_faults SET seen = seen + 1 WHERE target = TG_ARGV[0]
      RETURNING seen, allow_count INTO next_seen, allowed;
      IF next_seen IS NOT NULL AND next_seen > allowed THEN
        RAISE EXCEPTION 'act_test_fault' USING ERRCODE = 'P0001';
      END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END;
    $fn$
  `);
  for (const [trigger, table, timing, target] of faultTriggers) {
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "${table}"`);
    await owner.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE ${timing} ON "${table}" FOR EACH ROW EXECUTE FUNCTION act_test_fault_check('${target}')`,
    );
  }
}

async function armFault(target: string, allowCount: number): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRaw`DELETE FROM act_test_faults`;
  await owner.$executeRaw`INSERT INTO act_test_faults (target, allow_count, seen) VALUES (${target}, ${allowCount}, 0)`;
}

async function clearFault(): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRaw`DELETE FROM act_test_faults`;
}

async function removeFaultTriggers(): Promise<void> {
  const owner = await ownerDb();
  for (const [trigger, table] of faultTriggers) {
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "${table}"`);
  }
  await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS act_test_fault_check()`);
  await owner.$executeRawUnsafe(`DROP TABLE IF EXISTS act_test_faults`);
}
