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

describe("voyage replacement and eligible pool deletion", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "voyage-replacement-password";
  const emails: string[] = [];
  const roleIds: string[] = [];
  const carrierIds: string[] = [];
  const destinationIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const poolIds: string[] = [];
  const bookingIds: string[] = [];
  let adminToken = "";
  let docToken = "";
  let voyageOnlyToken = "";
  let spaceOnlyToken = "";
  let carrierId = "";
  let otherCarrierId = "";
  let destinationId = "";
  let vesselId = "";
  let otherVesselId = "";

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
    voyageOnlyToken = await userMissing("voyage", "spare_space.update");
    spaceOnlyToken = await userMissing("space", "voyage.create_update");
    carrierId = await createCarrier(app, adminToken, "Replacement carrier");
    otherCarrierId = await createCarrier(app, adminToken, "Other carrier");
    carrierIds.push(carrierId, otherCarrierId);
    destinationId = await createDestination(app, adminToken);
    destinationIds.push(destinationId);
    vesselId = await createVessel(app, adminToken, carrierId);
    otherVesselId = await createVessel(app, adminToken, otherCarrierId);
    vesselIds.push(vesselId, otherVesselId);
    await installFaults();
  });

  afterAll(async () => {
    await removeFaults();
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
    const owner = await ownerDb();
    for (const roleId of roleIds) {
      await owner.rolePermission.deleteMany({ where: { roleId } });
      await owner.role.delete({ where: { id: roleId } });
    }
    await app.close();
  });

  it("moves reserved, confirmed, linked, and released allocations without changing available quantity", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const reservedPool = await createPool(4);
    const confirmedPool = await createPool(4);
    const releasedPool = await createPool(4);
    const reservedBooking = await createSpare();
    const confirmedBooking = await createSpare();
    const releasedBooking = await createSpare();
    const reserved = await reserve(reservedBooking, { monthlyPoolId: reservedPool, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    const confirmed = await reserve(confirmedBooking, { monthlyPoolId: confirmedPool, lines: [{ voyageId: source, containerType: "40DC", quantity: 2 }] });
    const releasedLine = await reserve(releasedBooking, { monthlyPoolId: releasedPool, lines: [{ voyageId: source, containerType: "40HC", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    expect(confirmed.status).toBe(200);
    expect(releasedLine.status).toBe(200);
    const reservedId = reserved.body.allocations[0].id as string;
    const confirmedId = confirmed.body.allocations[0].id as string;
    const releasedId = releasedLine.body.allocations[0].id as string;
    expect((await confirm(confirmedBooking)).status).toBe(200);
    const actualBookingId = await createActual("40DC", 2);
    expect((await link(confirmedId, actualBookingId)).status).toBe(200);
    const released = await release(releasedId);
    expect(released.status).toBe(200);
    const releasedAt = (await prisma.allocation.findUniqueOrThrow({ where: { id: releasedId } })).releasedAt;
    const before = await Promise.all([reservedPool, confirmedPool, releasedPool].map((id) => readPool(id)));
    const moved = await replace(source, target, 1, "Move every status");
    expect(moved.status).toBe(200);
    expect(moved.body.allocations).toHaveLength(3);
    const after = await Promise.all([reservedPool, confirmedPool, releasedPool].map((id) => readPool(id)));
    expect(after).toEqual(before);
    const rows = await prisma.allocation.findMany({ where: { id: { in: [reservedId, confirmedId, releasedId] } } });
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.voyageId).toBe(target);
    }
    expect(rows.find((row) => row.id === reservedId)?.monthlyPoolId).toBe(reservedPool);
    expect(rows.find((row) => row.id === confirmedId)?.monthlyPoolId).toBe(confirmedPool);
    expect(rows.find((row) => row.id === releasedId)?.monthlyPoolId).toBe(releasedPool);
    expect(rows.find((row) => row.id === reservedId)).toMatchObject({ status: "reserved", quantity: 1, actualBookingId: null, releasedAt: null });
    expect(rows.find((row) => row.id === confirmedId)).toMatchObject({ status: "confirmed", quantity: 2, actualBookingId });
    expect(rows.find((row) => row.id === releasedId)?.releasedAt?.toISOString()).toBe(releasedAt?.toISOString());
    expect(rows.find((row) => row.id === releasedId)?.status).toBe("released");
    expect(await historyCount(source)).toBe(3);
    const voyage = await prisma.voyage.findUniqueOrThrow({ where: { id: source } });
    expect(voyage.version).toBe(1);
    const history = await prisma.$queryRaw<Array<{ previous_voyage_id: string; new_voyage_id: string }>>`
      SELECT previous_voyage_id, new_voyage_id FROM allocation_voyage_replacements WHERE allocation_id = ${reservedId}::uuid
    `;
    expect(history).toEqual([{ previous_voyage_id: source, new_voyage_id: target }]);
  });

  it("moves allocations from more than one pool and allows an inactive target and source", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const firstPool = await createPool(2);
    const secondPool = await createPool(2);
    const firstBooking = await createSpare();
    const secondBooking = await createSpare();
    expect((await reserve(firstBooking, { monthlyPoolId: firstPool, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] })).status).toBe(200);
    expect((await reserve(secondBooking, { monthlyPoolId: secondPool, lines: [{ voyageId: source, containerType: "40HC", quantity: 1 }] })).status).toBe(200);
    const inactiveTarget = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${target}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Target may be inactive", version: 1, confirm: true });
    expect(inactiveTarget.status).toBe(200);
    const moved = await replace(source, target, 1, "Inactive target");
    expect(moved.status).toBe(200);
    expect(await prisma.allocation.count({ where: { voyageId: target, monthlyPoolId: { in: [firstPool, secondPool] } } })).toBe(2);

    const inactiveSource = await createVoyage(vesselId);
    const laterTarget = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    expect((await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: inactiveSource, containerType: "20GP", quantity: 1 }] })).status).toBe(200);
    const inactivated = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${inactiveSource}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Source may be inactive", version: 1, confirm: true });
    expect(inactivated.status).toBe(200);
    expect((await replace(inactiveSource, laterTarget, inactivated.body.version, "Inactive source")).status).toBe(200);
    expect(await prisma.allocation.count({ where: { voyageId: laterTarget, monthlyPoolId: poolId } })).toBe(1);
  });

  it("rejects a carrier mismatch, a target collision, an empty source, and a stale version without writing history", async () => {
    const source = await createVoyage(vesselId);
    const foreign = await createVoyage(otherVesselId);
    const poolId = await createPool(4);
    const bookingId = await createSpare();
    const occupied = await createVoyage(vesselId);
    const reserved = await reserve(bookingId, {
      monthlyPoolId: poolId,
      lines: [
        { voyageId: source, containerType: "20GP", quantity: 1 },
        { voyageId: source, containerType: "40DC", quantity: 1 },
        { voyageId: occupied, containerType: "20GP", quantity: 1 },
      ],
    });
    expect(reserved.status).toBe(200);
    const mismatch = await replace(source, foreign, 1, "Wrong carrier");
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.message).toBe("Voyage carrier does not match the Monthly Pool carrier");
    expect(await prisma.allocation.count({ where: { voyageId: source, monthlyPoolId: poolId } })).toBe(2);
    expect(await historyCount(source)).toBe(0);
    const collision = await replace(source, occupied, 1, "Would collide");
    expect(collision.status).toBe(409);
    expect(collision.body.message).toBe("Allocation already exists for the target voyage");
    expect(await prisma.allocation.count({ where: { voyageId: source, monthlyPoolId: poolId } })).toBe(2);
    expect(await prisma.allocation.count({ where: { voyageId: occupied, monthlyPoolId: poolId } })).toBe(1);
    expect(await historyCount(source)).toBe(0);

    const empty = await createVoyage(vesselId);
    const emptyKey = key();
    const missingAllocations = await replace(empty, occupied, 1, "Nothing to move", emptyKey);
    expect(missingAllocations.status).toBe(409);
    expect(missingAllocations.body.message).toBe("Voyage has no allocations");
    expect(await idempotencyCount(emptyKey)).toBe(0);
    const repeatedEmpty = await replace(empty, occupied, 1, "Nothing to move", emptyKey);
    expect(repeatedEmpty.status).toBe(409);
    expect(await idempotencyCount(emptyKey)).toBe(0);

    const revised = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${source}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ etd: "2026-10-02T00:00:00.000Z", reason: "Revise ETD", version: 1 });
    expect(revised.status).toBe(200);
    const stale = await replace(source, await createVoyage(vesselId), 1, "Stale version");
    expect(stale.status).toBe(409);
    expect(stale.body.message).toBe("Version conflict");
    expect(await prisma.allocation.count({ where: { voyageId: source } })).toBe(2);
  });

  it("replays the same key and rejects a different fingerprint, a matching voyage, and a missing voyage", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const other = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    expect((await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] })).status).toBe(200);
    const idempotencyKey = key();
    const first = await replace(source, target, 1, "Move once", idempotencyKey);
    expect(first.status).toBe(200);
    const replay = await replace(source, target, 1, "Move once", idempotencyKey);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await historyCount(source)).toBe(1);
    const changed = await replace(source, other, 1, "Different target", idempotencyKey);
    expect(changed.status).toBe(409);
    expect(changed.body.message).toBe("Idempotency key was reused with a different request");
    expect(await prisma.allocation.count({ where: { voyageId: target, monthlyPoolId: poolId } })).toBe(1);
    expect(await historyCount(source)).toBe(1);
    const same = await replace(target, target, 1, "Same voyage");
    expect(same.status).toBe(400);
    expect(same.body.message).toBe("Source and target voyage must differ");
    const missing = await replace(source, "10000000-0000-4000-8000-000000000099", 1, "Missing target");
    expect(missing.status).toBe(404);
  });

  it("requires both manage permissions and still rejects a vessel change", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(1);
    const bookingId = await createSpare();
    expect((await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] })).status).toBe(200);
    for (const token of [docToken, voyageOnlyToken, spaceOnlyToken]) {
      const denied = await replace(source, target, 1, "Not allowed", key(), token);
      expect(denied.status).toBe(403);
    }
    expect(await prisma.allocation.count({ where: { voyageId: source } })).toBe(1);
    const vesselChange = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${source}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ vesselId: otherVesselId, reason: "Change vessel", version: 1 });
    expect(vesselChange.status).toBe(400);
    expect(vesselChange.body.message).toBe("Vessel cannot be changed");
  });

  it("rolls back a replacement when the allocation update or the idempotency insert fails", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    const reserved = await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    await arm("allocation_update");
    const updateFailed = await replace(source, target, 1, "Fail after update");
    expect(updateFailed.status).toBe(500);
    await disarm("allocation_update");
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } })).voyageId).toBe(source);
    expect(await historyCount(source)).toBe(0);

    await arm("idempotency_insert");
    const insertFailed = await replace(source, target, 1, "Fail before idempotency");
    expect(insertFailed.status).toBe(500);
    await disarm("idempotency_insert");
    expect((await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } })).voyageId).toBe(source);
    expect(await historyCount(source)).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { operation: "voyage_replacement", resourceId: source } })).toBe(0);
  });

  it("keeps replacement history append-only for the runtime role and the table owner", async () => {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(1);
    const bookingId = await createSpare();
    expect((await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] })).status).toBe(200);
    expect((await replace(source, target, 1, "Keep history")).status).toBe(200);
    await expect(
      prisma.$executeRaw`UPDATE allocation_voyage_replacements SET reason = 'rewritten' WHERE previous_voyage_id = ${source}::uuid`,
    ).rejects.toThrow(/42501|append-only|permission denied/i);
    await expect(
      prisma.$executeRaw`DELETE FROM allocation_voyage_replacements WHERE previous_voyage_id = ${source}::uuid`,
    ).rejects.toThrow(/42501|append-only|permission denied/i);
    await expect(prisma.$executeRaw`TRUNCATE allocation_voyage_replacements`).rejects.toThrow(/42501|append-only|permission denied/i);
    const owner = await ownerDb();
    await expect(
      owner.$executeRaw`UPDATE allocation_voyage_replacements SET reason = 'rewritten' WHERE previous_voyage_id = ${source}::uuid`,
    ).rejects.toThrow(/append-only/i);
    expect(await historyCount(source)).toBe(1);
  });

  it("serializes replacement with reserve, confirm, release, link, edit, and cancellation", async () => {
    const reserved = await raceReserve();
    expect(reserved.consistent).toBe(true);
    const confirmed = await raceStatus("confirm");
    expect(confirmed.voyageId).toBe(confirmed.target);
    expect(confirmed.status).toBe("confirmed");
    const released = await raceStatus("release");
    expect(released.voyageId).toBe(released.target);
    expect(released.status).toBe("released");
    const linked = await raceLink();
    expect(linked.voyageId).toBe(linked.target);
    expect(linked.actualBookingId).toBeTruthy();
    const edited = await raceEdit();
    expect(edited.voyageId).toBe(edited.target);
    expect(edited.quantity).toBe(1);
    const cancelled = await raceCancel();
    expect(cancelled.voyageId).toBe(cancelled.target);
    expect(cancelled.status).toBe("released");
    expect(cancelled.actualBookingId).toBeTruthy();
  });

  it("lets one replacement win when two commands share a source or a target identity", async () => {
    const source = await createVoyage(vesselId);
    const firstTarget = await createVoyage(vesselId);
    const secondTarget = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    const reserved = await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const winnerKey = key();
    const [first, second] = await Promise.all([
      replace(source, firstTarget, 1, "First command", winnerKey),
      replace(source, secondTarget, 1, "Second command"),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const row = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    expect([firstTarget, secondTarget]).toContain(row.voyageId);
    expect(await historyCount(source)).toBe(1);
    const replay = await replace(source, first.status === 200 ? firstTarget : secondTarget, 1, "First command", winnerKey);
    if (first.status === 200) {
      expect(replay.status).toBe(200);
    }

    const left = await createVoyage(vesselId);
    const right = await createVoyage(vesselId);
    const shared = await createVoyage(vesselId);
    const sharedPool = await createPool(2);
    const sharedBooking = await createSpare();
    expect((await reserve(sharedBooking, {
      monthlyPoolId: sharedPool,
      lines: [
        { voyageId: left, containerType: "40DC", quantity: 1 },
        { voyageId: right, containerType: "40DC", quantity: 1 },
      ],
    })).status).toBe(200);
    const [leftMove, rightMove] = await Promise.all([
      replace(left, shared, 1, "Left identity"),
      replace(right, shared, 1, "Right identity"),
    ]);
    expect([leftMove.status, rightMove.status].sort()).toEqual([200, 409]);
    expect(await prisma.allocation.count({ where: { voyageId: shared, monthlyPoolId: sharedPool, containerType: "40DC" } })).toBe(1);
    const quantities = await prisma.allocation.findMany({
      where: { monthlyPoolId: sharedPool, containerType: "40DC" },
      select: { quantity: true },
    });
    expect(quantities.map((row) => row.quantity).sort()).toEqual([1, 1]);
  });

  it("deletes only an eligible pool and keeps direct DELETE revoked", async () => {
    const columns = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'monthly_pools' AND column_name = 'status'
    `;
    expect(columns).toHaveLength(0);
    const eligible = await createPool(2);
    expect(await prisma.monthlyPoolQuantity.count({ where: { monthlyPoolId: eligible } })).toBe(3);
    expect(await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: eligible } })).toBe(0);
    const removed = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${eligible}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(removed.status).toBe(200);
    expect(await prisma.monthlyPool.findUnique({ where: { id: eligible } })).toBeNull();

    const releasedPool = await createPool(1);
    const bookingId = await createSpare();
    const reserved = await reserve(bookingId, { monthlyPoolId: releasedPool, lines: [{ voyageId: await createVoyage(vesselId), containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    expect((await release(reserved.body.allocations[0].id)).status).toBe(200);
    const blocked = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${releasedPool}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toBe("Monthly Pool has allocations");

    const owner = await ownerDb();
    const privileges = await owner.$queryRaw<Array<{ runtime_execute: boolean; runtime_delete: boolean; acl: string | null }>>`
      SELECT has_function_privilege('act_runtime', 'public.delete_monthly_pool_if_eligible(uuid)', 'EXECUTE') AS runtime_execute,
             has_table_privilege('act_runtime', 'public.monthly_pools', 'DELETE') AS runtime_delete,
             proacl::text AS acl
      FROM pg_proc
      WHERE proname = 'delete_monthly_pool_if_eligible'
    `;
    expect(privileges[0]?.runtime_execute).toBe(true);
    expect(privileges[0]?.runtime_delete).toBe(false);
    expect(privileges[0]?.acl ?? "").not.toMatch(/(?:^\{|,)=X\//);
    const untouched = await createPool(0);
    await expect(
      owner.$queryRaw`SELECT public.delete_monthly_pool_if_eligible(${untouched}::uuid)`,
    ).rejects.toThrow(/42501|insufficient_privilege/);
    expect(await prisma.monthlyPool.findUnique({ where: { id: untouched } })).toBeTruthy();
    await expect(
      prisma.$executeRaw`DELETE FROM monthly_pools WHERE id = ${untouched}::uuid`,
    ).rejects.toThrow(/42501|permission denied/);

    await arm("pool_delete");
    const failed = await request(app.getHttpServer())
      .delete(`/api/v1/monthly-pools/${untouched}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(failed.status).toBe(500);
    await disarm("pool_delete");
    expect(await prisma.monthlyPool.findUnique({ where: { id: untouched } })).toBeTruthy();
    expect(await prisma.monthlyPoolQuantityChange.count({ where: { monthlyPoolId: untouched } })).toBe(0);
  });

  async function raceReserve(): Promise<{ consistent: boolean }> {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(4);
    const firstBooking = await createSpare();
    const secondBooking = await createSpare();
    const reserved = await reserve(firstBooking, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const [moved, added] = await Promise.all([
      replace(source, target, 1, "Race reserve"),
      reserve(secondBooking, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "40DC", quantity: 1 }] }),
    ]);
    const original = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    const history = await historyCount(source);
    const addedCount = await prisma.allocation.count({ where: { spareBookingId: secondBooking } });
    const movedCleanly = moved.status === 200 && original.voyageId === target && history === 1;
    const stayed = moved.status !== 200 && original.voyageId === source && history === 0;
    return { consistent: (movedCleanly || stayed) && (added.status === 200 ? addedCount === 1 : addedCount === 0) };
  }

  async function raceStatus(kind: "confirm" | "release"): Promise<{ voyageId: string; status: string; target: string }> {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    const reserved = await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    const other = kind === "confirm"
      ? confirm(bookingId)
      : release(allocationId);
    const [moved] = await Promise.all([replace(source, target, 1, `Race ${kind}`), other]);
    expect(moved.status).toBe(200);
    const row = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    return { voyageId: row.voyageId, status: row.status, target };
  }

  async function raceLink(): Promise<{ voyageId: string; actualBookingId: string | null; target: string }> {
    const source = await createVoyage(vesselId);
    const target = await createVoyage(vesselId);
    const poolId = await createPool(2);
    const bookingId = await createSpare();
    const reserved = await reserve(bookingId, { monthlyPoolId: poolId, lines: [{ voyageId: source, containerType: "20GP", quantity: 1 }] });
    expect(reserved.status).toBe(200);
    const allocationId = reserved.body.allocations[0].id as string;
    expect((await confirm(bookingId)).status).toBe(200);
    const actualBookingId = await createActual("20GP", 1);
    const [moved, linked] = await Promise.all([
      replace(source, target, 1, "Race link"),
      link(allocationId, actualBookingId),
    ]);
    expect(moved.status).toBe(200);
    expect(linked.status).toBe(200);
    const row = await prisma.allocation.findUniqueOrThrow({ where: { id: allocationId } });
    return { voyageId: row.voyageId, actualBookingId: row.actualBookingId, target };
  }

  async function raceEdit(): Promise<{ voyageId: string; quantity: number; target: string }> {
    const linked = await raceLink();
    const row = await prisma.allocation.findFirstOrThrow({ where: { voyageId: linked.target, actualBookingId: linked.actualBookingId } });
    const source = linked.target;
    const next = await createVoyage(vesselId);
    const booking = await prisma.actualBooking.findUniqueOrThrow({ where: { id: linked.actualBookingId ?? "" } });
    const [moved, edited] = await Promise.all([
      replace(source, next, 1, "Race edit"),
      request(app.getHttpServer())
        .patch(`/api/v1/actual-bookings/${booking.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .set("Idempotency-Key", key())
        .send({ containerType: booking.containerType, quantity: booking.quantity }),
    ]);
    expect(moved.status).toBe(200);
    expect(edited.status).toBe(200);
    const after = await prisma.allocation.findUniqueOrThrow({ where: { id: row.id } });
    return { voyageId: after.voyageId, quantity: after.quantity, target: next };
  }

  async function raceCancel(): Promise<{ voyageId: string; status: string; actualBookingId: string | null; target: string }> {
    const linked = await raceLink();
    const row = await prisma.allocation.findFirstOrThrow({ where: { actualBookingId: linked.actualBookingId } });
    const next = await createVoyage(vesselId);
    const [moved, cancelled] = await Promise.all([
      replace(linked.target, next, 1, "Race cancellation"),
      request(app.getHttpServer())
        .post(`/api/v1/actual-bookings/${linked.actualBookingId}/cancel`)
        .set("Authorization", `Bearer ${adminToken}`)
        .set("Idempotency-Key", key())
        .send({ reason: "Cancel during replacement" }),
    ]);
    expect(moved.status).toBe(200);
    expect(cancelled.status).toBe(200);
    const after = await prisma.allocation.findUniqueOrThrow({ where: { id: row.id } });
    return { voyageId: after.voyageId, status: after.status, actualBookingId: after.actualBookingId, target: next };
  }

  async function userMissing(label: string, deniedKey: string): Promise<string> {
    const owner = await ownerDb();
    const adminRole = await owner.role.findUniqueOrThrow({
      where: { code: "ADMIN" },
      include: { rolePermissions: true },
    });
    const denied = await owner.permission.findUniqueOrThrow({ where: { key: deniedKey } });
    const role = await owner.role.create({
      data: { code: `R${label}${Math.random().toString(36).slice(2, 7)}`.toUpperCase(), name: `Replacement ${label}` },
    });
    roleIds.push(role.id);
    await owner.rolePermission.createMany({
      data: adminRole.rolePermissions.map((row) => ({
        roleId: role.id,
        permissionId: row.permissionId,
        effect: row.permissionId === denied.id ? "deny" : row.effect,
      })),
    });
    const email = `ss10-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
    await owner.user.create({
      data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
    });
    emails.push(email);
    return login(app, email, password);
  }

  function replace(source: string, target: string, version: number, reason: string, idempotencyKey = key(), token = adminToken) {
    return request(app.getHttpServer())
      .post(`/api/v1/voyages/${source}/replacement`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ targetVoyageId: target, reason, version });
  }

  function reserve(spareBookingId: string, body: unknown) {
    return request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${spareBookingId}/reserve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send(body as object);
  }

  function confirm(spareBookingId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/spare-bookings/${spareBookingId}/confirm`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({});
  }

  function link(allocationId: string, actualBookingId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/allocations/${allocationId}/link`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
      .send({ actualBookingId });
  }

  function release(allocationId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/allocations/${allocationId}/release`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key())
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

  async function createPool(quantity: number): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/monthly-pools")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        carrierId,
        destinationId,
        month: "2026-11",
        quantities: ["20GP", "40DC", "40HC"].map((containerType) => ({ containerType, agreedQuantity: quantity })),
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

  async function createVoyage(selectedVesselId: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: `SS${suffix()}`, vesselId: selectedVesselId, etd: "2026-11-01T00:00:00.000Z" });
    expect(response.status).toBe(200);
    voyageIds.push(response.body.id);
    return response.body.id as string;
  }

  async function readPool(id: string) {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/monthly-pools/${id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    return response.body as { quantities: unknown[] };
  }

  async function historyCount(sourceVoyageId: string): Promise<number> {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM allocation_voyage_replacements WHERE previous_voyage_id = ${sourceVoyageId}::uuid
    `;
    return Number(rows[0]?.count ?? 0);
  }

  async function idempotencyCount(idempotencyKey: string): Promise<number> {
    return prisma.idempotencyRecord.count({ where: { operation: "voyage_replacement", idempotencyKey } });
  }
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function key(): string {
  return `replace-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `ss10-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

async function createCarrier(app: NestExpressApplication, token: string, name: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `SS${suffix()}`, name });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createDestination(app: NestExpressApplication, token: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Replacement port ${suffix()}`, country: "TH" });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function createVessel(app: NestExpressApplication, token: string, carrierId: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/vessels")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: `SV${suffix()}`, name: "Replacement vessel", carrierId });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

async function installFaults(): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS act_ss10_faults (
      target text PRIMARY KEY,
      allow_count integer NOT NULL,
      seen integer NOT NULL DEFAULT 0
    );
    CREATE OR REPLACE FUNCTION act_ss10_fault_check(p_target text) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog
    AS $$
    DECLARE
      v_allow integer;
      v_seen integer;
    BEGIN
      UPDATE public.act_ss10_faults
      SET seen = seen + 1
      WHERE target = p_target
      RETURNING allow_count, seen INTO v_allow, v_seen;
      IF FOUND AND v_seen > v_allow THEN
        RAISE EXCEPTION 'act_ss10_fault' USING ERRCODE = 'P0001';
      END IF;
    END;
    $$;
    CREATE OR REPLACE FUNCTION act_ss10_fault_allocation() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM public.act_ss10_fault_check('allocation_update'::text);
      RETURN NEW;
    END;
    $$;
    CREATE OR REPLACE FUNCTION act_ss10_fault_idempotency() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.operation = 'voyage_replacement' THEN
        PERFORM public.act_ss10_fault_check('idempotency_insert'::text);
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE OR REPLACE FUNCTION act_ss10_fault_pool() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM public.act_ss10_fault_check('pool_delete'::text);
      RETURN OLD;
    END;
    $$;
    DROP TRIGGER IF EXISTS act_ss10_fault_allocation_update ON allocations;
    CREATE TRIGGER act_ss10_fault_allocation_update
    AFTER UPDATE ON allocations
    FOR EACH ROW EXECUTE FUNCTION act_ss10_fault_allocation();
    DROP TRIGGER IF EXISTS act_ss10_fault_idempotency_insert ON idempotency_records;
    CREATE TRIGGER act_ss10_fault_idempotency_insert
    BEFORE INSERT ON idempotency_records
    FOR EACH ROW EXECUTE FUNCTION act_ss10_fault_idempotency();
    DROP TRIGGER IF EXISTS act_ss10_fault_pool_delete ON monthly_pools;
    CREATE TRIGGER act_ss10_fault_pool_delete
    BEFORE DELETE ON monthly_pools
    FOR EACH ROW EXECUTE FUNCTION act_ss10_fault_pool();
  `);
}

async function removeFaults(): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRawUnsafe(`
    DROP TRIGGER IF EXISTS act_ss10_fault_allocation_update ON allocations;
    DROP TRIGGER IF EXISTS act_ss10_fault_idempotency_insert ON idempotency_records;
    DROP TRIGGER IF EXISTS act_ss10_fault_pool_delete ON monthly_pools;
    DROP FUNCTION IF EXISTS act_ss10_fault_allocation();
    DROP FUNCTION IF EXISTS act_ss10_fault_idempotency();
    DROP FUNCTION IF EXISTS act_ss10_fault_pool();
    DROP FUNCTION IF EXISTS act_ss10_fault_check(text);
    DROP TABLE IF EXISTS act_ss10_faults;
  `);
}

async function arm(target: string): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRaw`
    INSERT INTO act_ss10_faults (target, allow_count, seen)
    VALUES (${target}, 0, 0)
    ON CONFLICT (target) DO UPDATE SET allow_count = 0, seen = 0
  `;
}

async function disarm(target: string): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRaw`DELETE FROM act_ss10_faults WHERE target = ${target}`;
}
