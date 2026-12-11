import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const INVALID = { statusCode: 400, message: "Invalid request" };
const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const NOT_FOUND = { statusCode: 404, message: "Container not found" };
const CANCELLED = { statusCode: 409, message: "Booking is cancelled" };
const MISSING_STATE = { statusCode: 409, message: "Tracking state is missing" };
const VERSION = { statusCode: 409, message: "Version conflict" };
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };

describe("manual tracking correction", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "tracking-correction-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const customerIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let docId = "";
  let superToken = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {})
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
    await redis.del(abuseIpKey("127.0.0.1"));
    for (const [label, role] of [["admin", "ADMIN"], ["cs", "CS"], ["doc", "DOC"], ["super", "SUPER_ADMIN"]] as const) {
      const user = await createUser(prisma, label, role, password);
      emails.push(user.email);
      const token = await login(app, user.email, password);
      if (role === "ADMIN") adminToken = token;
      if (role === "CS") csToken = token;
      if (role === "DOC") {
        docToken = token;
        docId = user.id;
      }
      if (role === "SUPER_ADMIN") superToken = token;
    }
  });

  afterAll(async () => {
    await setCorrectionGrant("ADMIN", "manage");
    await setCorrectionGrant("CS", "manage");
    await setCorrectionGrant("DOC", "manage");
    await deleteMasterFixtures({
      voyages: voyageIds,
      vessels: vesselIds,
      carriers: carrierIds,
      customers: customerIds,
    });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("lets ADMIN, CS, and DOC correct and denies a role whose grant is missing", async () => {
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    let version = 1;
    for (const [token, locationText] of [[adminToken, "A"], [csToken, "B"], [docToken, "C"]] as const) {
      const response = await correct(app, token, containerId, { version, reason: "Set the location", locationText });
      expect(response.status).toBe(200);
      expect(response.body.noOp).toBe(false);
      version = response.body.version as number;
    }
    await setCorrectionGrant("CS", "missing");
    try {
      const denied = await correct(app, csToken, containerId, { version: 4, reason: "Should fail", locationText: "D" });
      expect(denied.status).toBe(403);
      expect(denied.body).toEqual(FORBIDDEN);
      const readable = await request(app.getHttpServer())
        .get(`/api/v1/containers/${containerId}/timeline`)
        .set("Authorization", `Bearer ${csToken}`);
      expect(readable.status).toBe(200);
    } finally {
      await setCorrectionGrant("CS", "manage");
    }
  });

  it("lets SUPER_ADMIN correct without a grant row", async () => {
    const owner = await ownerDb();
    const role = await owner.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
    const permission = await owner.permission.findUniqueOrThrow({ where: { key: "tracking.current.update" } });
    const grant = await owner.rolePermission.findUnique({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
    });
    expect(grant).toBeNull();
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const response = await correct(app, superToken, containerId, { version: 1, reason: "Super Admin correction", locationText: "Super" });
    expect(response.status).toBe(200);
    expect(response.body.noOp).toBe(false);
    expect(response.body.version).toBe(2);
  });

  it("rejects tracking.view and booking.update when the correction grant is absent", async () => {
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    await setCorrectionGrant("ADMIN", "missing");
    try {
      const denied = await correct(app, adminToken, containerId, { version: 1, reason: "Booking update is not enough", eta: "2026-12-20T00:00:00.000Z" });
      expect(denied.status).toBe(403);
      expect(denied.body).toEqual(FORBIDDEN);
      const overview = await request(app.getHttpServer())
        .get(`/api/v1/containers/${containerId}/timeline`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(overview.status).toBe(200);
      expect(overview.body.version).toBe(1);
    } finally {
      await setCorrectionGrant("ADMIN", "manage");
    }
  });

  it("rejects an anonymous caller, an unknown container, a bad body, and a blank reason", async () => {
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const anonymous = await request(app.getHttpServer())
      .patch(`/api/v1/containers/${containerId}/tracking`)
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Missing token" });
    expect(anonymous.status).toBe(401);
    const badToken = await request(app.getHttpServer())
      .patch(`/api/v1/containers/${containerId}/tracking`)
      .set("Authorization", "Bearer not-a-token")
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Bad token" });
    expect(badToken.status).toBe(401);
    const missing = await correct(app, docToken, randomUUID(), { version: 1, reason: "Nobody" });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(NOT_FOUND);
    const unknownField = await correct(app, docToken, containerId, { version: 1, reason: "Extra", delaySince: "2026-12-20T00:00:00.000Z" });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body).toEqual(INVALID);
    const blank = await correct(app, docToken, containerId, { version: 1, reason: "   " });
    expect(blank.status).toBe(400);
    expect(blank.body).toEqual(INVALID);
    const badStatus = await correct(app, docToken, containerId, { version: 1, reason: "Bad status", trackingStatus: "Sailing" });
    expect(badStatus.status).toBe(400);
    const badDate = await correct(app, docToken, containerId, { version: 1, reason: "Bad date", eta: "tomorrow" });
    expect(badDate.status).toBe(400);
    const badId = await request(app.getHttpServer())
      .patch("/api/v1/containers/not-a-uuid/tracking")
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Bad id" });
    expect(badId.status).toBe(400);
    expect(await counts(containerId)).toMatchObject({ history: 0, audit: 0, events: 0, version: 1 });
  });

  it("rejects a cancelled booking and a container with no tracking state", async () => {
    const booking = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${booking.bookingId}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Cancel before correction" });
    expect(cancelled.status).toBe(200);
    const refused = await correct(app, docToken, booking.containerId, { version: 1, reason: "After cancel", locationText: "No" });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(CANCELLED);
    expect(await counts(booking.containerId)).toMatchObject({ history: 0, audit: 0, version: 1 });

    const bare = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    await owner.$executeRaw`DELETE FROM container_tracking_states WHERE container_id = ${bare.containerId}::uuid`;
    const missingState = await correct(app, adminToken, bare.containerId, { version: 1, reason: "No state row", locationText: "No" });
    expect(missingState.status).toBe(409);
    expect(missingState.body).toEqual(MISSING_STATE);
    const stillMissing = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM container_tracking_states WHERE container_id = ${bare.containerId}::uuid
    `;
    expect(stillMissing[0]?.count).toBe(0);
  });

  it("stores one history row per changed field, one audit row, and the new container version", async () => {
    const booking = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    const delaySince = new Date("2026-11-01T00:00:00.000Z");
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET delay_since = ${delaySince}, version = 4, tracking_status = 'Pending', eta = ${new Date("2026-12-01T00:00:00.000Z")}
      WHERE container_id = ${booking.containerId}::uuid
    `;
    const beforeEvents = (await counts(booking.containerId)).events;
    const response = await correct(app, docToken, booking.containerId, {
      version: 1,
      reason: "  Correct ETA and location  ",
      eta: "2026-12-20T00:00:00.000Z",
      locationText: "Laem Chabang",
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      noOp: false,
      id: booking.containerId,
      version: 2,
      eta: "2026-12-20T00:00:00.000Z",
      trackingStatus: "Pending",
      locationText: "Laem Chabang",
      vesselId: null,
      voyageId: null,
    });
    const history = await owner.$queryRaw<Array<{
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      reason: string;
      actorUserId: string;
      transactionId: string;
      trackingEventId: string | null;
    }>>`
      SELECT field_name AS "fieldName", previous_value AS "previousValue", new_value AS "newValue",
             reason, actor_user_id AS "actorUserId", transaction_id AS "transactionId",
             tracking_event_id AS "trackingEventId"
      FROM tracking_change_history
      WHERE container_id = ${booking.containerId}::uuid
      ORDER BY field_name
    `;
    expect(history).toHaveLength(2);
    expect(new Set(history.map((row) => row.transactionId)).size).toBe(1);
    expect(history.every((row) => row.actorUserId === docId)).toBe(true);
    expect(history).toEqual([
      expect.objectContaining({
        fieldName: "eta",
        previousValue: "2026-12-01T00:00:00.000Z",
        newValue: "2026-12-20T00:00:00.000Z",
        reason: "Correct ETA and location",
        actorUserId: expect.any(String),
        trackingEventId: null,
      }),
      expect.objectContaining({
        fieldName: "location_text",
        previousValue: null,
        newValue: "Laem Chabang",
        reason: "Correct ETA and location",
      }),
    ]);
    const audit = await owner.$queryRaw<Array<{ action: string; targetType: string; actorUserId: string }>>`
      SELECT action, target_type AS "targetType", actor_user_id AS "actorUserId"
      FROM security_audit_events
      WHERE target_type = 'container' AND target_id = ${booking.containerId}::uuid
    `;
    expect(audit).toEqual([{ action: "tracking.current.update", targetType: "container", actorUserId: docId }]);
    const stored = await counts(booking.containerId);
    expect(stored.events).toBe(beforeEvents);
    expect(stored.version).toBe(2);
    expect(stored.stateVersion).toBe(4);
    expect(stored.delaySince).toBeNull();
    expect(stored.completedAt).toBeNull();
    expect(stored.claimReleasedAt).toBeNull();
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${booking.bookingId}/tracking`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detail.body.containers[0]).toMatchObject({ id: booking.containerId, version: 2, eta: "2026-12-20T00:00:00.000Z" });
    const timeline = await request(app.getHttpServer())
      .get(`/api/v1/containers/${booking.containerId}/timeline`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(timeline.body.version).toBe(2);
    expect(timeline.body.events).toEqual([]);
    await expect(owner.$executeRaw`UPDATE tracking_change_history SET reason = 'rewritten' WHERE container_id = ${booking.containerId}::uuid`).rejects.toThrow(/append-only/);
    await expect(owner.$executeRaw`DELETE FROM tracking_change_history WHERE container_id = ${booking.containerId}::uuid`).rejects.toThrow(/append-only/);
    await expect(owner.$executeRaw`TRUNCATE tracking_change_history`).rejects.toThrow(/append-only/);
  });

  it("derives the vessel from a voyage and rejects a mismatched pair", async () => {
    const booking = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const other = await createVoyage(app, adminToken, carrierIds, vesselIds, voyageIds);
    const derived = await correct(app, csToken, booking.containerId, {
      version: 1,
      reason: "Move to the other voyage",
      voyageId: other.voyageId,
    });
    expect(derived.status).toBe(200);
    expect(derived.body).toMatchObject({ noOp: false, version: 2, vesselId: other.vesselId, voyageId: other.voyageId });
    const mismatched = await correct(app, csToken, booking.containerId, {
      version: 2,
      reason: "Wrong vessel",
      vesselId: booking.vesselId,
      voyageId: other.voyageId,
    });
    expect(mismatched.status).toBe(400);
    expect(mismatched.body).toEqual(INVALID);
    expect((await counts(booking.containerId)).version).toBe(2);
  });

  it("does not move a container into or out of Completed and does not touch claims", async () => {
    const booking = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const into = await correct(app, docToken, booking.containerId, { version: 1, reason: "Complete it", trackingStatus: "Completed" });
    expect(into.status).toBe(400);
    expect(into.body).toEqual(INVALID);
    const owner = await ownerDb();
    const completedAt = new Date("2026-12-02T00:00:00.000Z");
    await owner.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE container_tracking_states SET tracking_status = 'Completed' WHERE container_id = ${booking.containerId}::uuid
      `;
      await tx.$executeRaw`
        UPDATE containers SET completed_at = ${completedAt} WHERE id = ${booking.containerId}::uuid
      `;
    });
    const out = await correct(app, docToken, booking.containerId, { version: 1, reason: "Leave completed", trackingStatus: "In Transit" });
    expect(out.status).toBe(400);
    const cleared = await correct(app, docToken, booking.containerId, { version: 1, reason: "Clear completed", trackingStatus: null });
    expect(cleared.status).toBe(400);
    const eta = await correct(app, docToken, booking.containerId, { version: 1, reason: "ETA while completed", eta: "2026-12-25T00:00:00.000Z" });
    expect(eta.status).toBe(200);
    expect(eta.body).toMatchObject({ noOp: false, trackingStatus: "Completed", version: 2 });
    const stored = await counts(booking.containerId);
    expect(stored.trackingStatus).toBe("Completed");
    expect(stored.completedAt?.toISOString()).toBe(completedAt.toISOString());
    expect(stored.claimReleasedAt).toBeNull();
  });

  it("treats an unchanged body as a no-op and replays the same idempotency key", async () => {
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const key = randomUUID();
    const first = await correct(app, docToken, containerId, { version: 1, reason: "Same values", eta: null, locationText: null }, key);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ noOp: true, version: 1 });
    expect(await counts(containerId)).toMatchObject({ history: 0, audit: 0, version: 1 });
    const owner = await ownerDb();
    const receipts = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM idempotency_records
      WHERE operation = 'tracking_manual_update' AND idempotency_key = ${key}
    `;
    expect(receipts[0]?.count).toBe(1);
    const replay = await correct(app, docToken, containerId, { version: 1, reason: "Same values", eta: null, locationText: null }, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    const again = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM idempotency_records
      WHERE operation = 'tracking_manual_update' AND idempotency_key = ${key}
    `;
    expect(again[0]?.count).toBe(1);
    const mismatch = await correct(app, docToken, containerId, { version: 1, reason: "Different reason", eta: null }, key);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    expect((await counts(containerId)).version).toBe(1);
  });

  it("rejects a stale version and rolls back when history cannot be inserted", async () => {
    const containerId = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const stale = await correct(app, adminToken, containerId, { version: 9, reason: "Stale", locationText: "No" });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION);
    expect(await counts(containerId)).toMatchObject({ history: 0, audit: 0, version: 1 });
    const owner = await ownerDb();
    await owner.$executeRaw`REVOKE INSERT ON TABLE tracking_change_history FROM act_runtime`;
    try {
      const failed = await correct(app, adminToken, containerId, { version: 1, reason: "Rollback", locationText: "Should not stick" });
      expect(failed.status).toBeGreaterThanOrEqual(500);
    } finally {
      await owner.$executeRaw`GRANT INSERT ON TABLE tracking_change_history TO act_runtime`;
    }
    const stored = await counts(containerId);
    expect(stored).toMatchObject({ history: 0, audit: 0, version: 1, locationText: null });
    const receipts = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM idempotency_records
      WHERE operation = 'tracking_manual_update' AND resource_id = ${containerId}::uuid
    `;
    expect(receipts[0]?.count).toBe(0);
  });

  it("lets DOC correct containers on separate bookings with no destination assignment", async () => {
    const first = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const second = await container(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const left = await correct(app, docToken, first, { version: 1, reason: "First booking", trackingStatus: "In Transit" });
    const right = await correct(app, docToken, second, { version: 1, reason: "Second booking", trackingStatus: "Arrived" });
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body.trackingStatus).toBe("In Transit");
    expect(right.body.trackingStatus).toBe("Arrived");
  });
});

function correct(app: NestExpressApplication, token: string, containerId: string, body: unknown, key = randomUUID()) {
  return request(app.getHttpServer())
    .patch(`/api/v1/containers/${containerId}/tracking`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body);
}

type Stored = {
  version: number;
  stateVersion: number | null;
  trackingStatus: string | null;
  locationText: string | null;
  delaySince: Date | null;
  completedAt: Date | null;
  claimReleasedAt: Date | null;
  history: number;
  audit: number;
  events: number;
};

async function counts(containerId: string): Promise<Stored> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Stored[]>`
    SELECT c.version,
           s.version AS "stateVersion",
           s.tracking_status AS "trackingStatus",
           s.location_text AS "locationText",
           s.delay_since AS "delaySince",
           c.completed_at AS "completedAt",
           c.claim_released_at AS "claimReleasedAt",
           (SELECT count(*)::int FROM tracking_change_history h WHERE h.container_id = c.id) AS history,
           (SELECT count(*)::int FROM security_audit_events a WHERE a.target_type = 'container' AND a.target_id = c.id) AS audit,
           (SELECT count(*)::int FROM tracking_events e WHERE e.container_id = c.id) AS events
    FROM containers c
    LEFT JOIN container_tracking_states s ON s.container_id = c.id
    WHERE c.id = ${containerId}::uuid
  `;
  const row = rows[0];
  if (!row) {
    throw new Error("container snapshot missing");
  }
  return row;
}

async function container(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
): Promise<string> {
  const booking = await draft(app, token, carrierIds, vesselIds, voyageIds, customerIds);
  return booking.containerId;
}

async function draft(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
): Promise<{ bookingId: string; containerId: string; vesselId: string; voyageId: string }> {
  const voyage = await createVoyage(app, token, carrierIds, vesselIds, voyageIds);
  const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${token}`).send({
    companyName: `Correction Customer ${uniqueCode("C")}`,
    address: "1 Road",
    subDistrict: "Sub",
    district: "District",
    province: "Bangkok",
    postalCode: "10110",
    country: "th",
  });
  expect(customer.status).toBe(200);
  customerIds.push(customer.body.id);
  const created = await request(app.getHttpServer())
    .post("/api/v1/freight-bookings")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", randomUUID())
    .send({
      customerId: customer.body.id,
      voyageId: voyage.voyageId,
      bookingNumber: uniqueCode("CB"),
      containers: [{ containerNumber: containerNumber() }],
    });
  expect(created.status).toBe(201);
  const detail = await request(app.getHttpServer())
    .get(`/api/v1/freight-bookings/${created.body.id}/tracking`)
    .set("Authorization", `Bearer ${token}`);
  expect(detail.status).toBe(200);
  expect(detail.body.containers[0].version).toBe(1);
  return {
    bookingId: created.body.id as string,
    containerId: detail.body.containers[0].id as string,
    vesselId: voyage.vesselId,
    voyageId: voyage.voyageId,
  };
}

async function createVoyage(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
): Promise<{ vesselId: string; voyageId: string }> {
  const carrier = await request(app.getHttpServer()).post("/api/v1/carriers").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("CR"),
    name: "Correction carrier",
  });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer()).post("/api/v1/vessels").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("VS"),
    name: "Correction vessel",
    carrierId: carrier.body.id,
  });
  expect(vessel.status).toBe(200);
  vesselIds.push(vessel.body.id);
  const voyage = await request(app.getHttpServer()).post("/api/v1/voyages").set("Authorization", `Bearer ${token}`).send({
    voyageNumber: uniqueCode("VY"),
    vesselId: vessel.body.id,
  });
  expect(voyage.status).toBe(200);
  voyageIds.push(voyage.body.id);
  return { vesselId: vessel.body.id as string, voyageId: voyage.body.id as string };
}

async function setCorrectionGrant(roleCode: string, effect: "manage" | "missing"): Promise<void> {
  const owner = await ownerDb();
  const role = await owner.role.findUniqueOrThrow({ where: { code: roleCode } });
  const permission = await owner.permission.findUniqueOrThrow({ where: { key: "tracking.current.update" } });
  if (effect === "missing") {
    await owner.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: permission.id } });
    return;
  }
  await owner.rolePermission.upsert({
    where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
    create: { roleId: role.id, permissionId: permission.id, effect },
    update: { effect },
  });
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `tracking-correction-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

function containerNumber(): string {
  return `MSCU${Math.floor(Math.random() * 10_000_000).toString().padStart(7, "0")}`;
}

function uniqueCode(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
