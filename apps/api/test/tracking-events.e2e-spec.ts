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

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const INVALID = { statusCode: 400, message: "Invalid request" };
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };

describe("manual tracking events", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "tracking-password-value";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const customerIds: string[] = [];
  const contactIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let superToken = "";
  let adminEmail = "";
  let adminId = "";
  let csId = "";
  let docId = "";
  let superId = "";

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
    const admin = await createUser(prisma, "admin", "ADMIN", password);
    const cs = await createUser(prisma, "cs", "CS", password);
    const doc = await createUser(prisma, "doc", "DOC", password);
    const superAdmin = await createUser(prisma, "super", "SUPER_ADMIN", password);
    emails.push(admin.email, cs.email, doc.email, superAdmin.email);
    adminEmail = admin.email;
    adminId = admin.id;
    csId = cs.id;
    docId = doc.id;
    superId = superAdmin.id;
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
  });

  afterAll(async () => {
    await setTrackingGrant("ADMIN", "manage");
    await deleteMasterFixtures({
      voyages: voyageIds,
      vessels: vesselIds,
      carriers: carrierIds,
      customers: customerIds,
      contacts: contactIds,
    });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("lets every approved role create one manual event and keeps current tracking data unchanged", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const containerId = await insertContainer(bookingId, " ab cd ");
    await insertState(containerId);
    const before = await readState(containerId);
    const roles = [
      { token: superToken, id: superId },
      { token: adminToken, id: adminId },
      { token: csToken, id: csId },
      { token: docToken, id: docId },
    ];
    for (const role of roles) {
      const occurredAt = "2026-01-02T03:04:05.000Z";
      const response = await postEvent(app, role.token, `role-${role.id}`, {
        containerId,
        occurredAt,
        payload: { place: "Laem Chabang" },
      });
      expect(response.status).toBe(201);
      expect(response.body.source).toBe("manual");
      expect(response.body.processingStatus).toBe("Received");
      expect(response.body.actorUserId).toBe(role.id);
      expect(response.body.occurredAt).toBe(occurredAt);
      expect(response.body.receivedAt).not.toBe(occurredAt);
      expect(new Date(response.body.receivedAt).getTime()).toBeGreaterThan(new Date(occurredAt).getTime());
      expect(response.body.payload).toEqual({ place: "Laem Chabang" });
    }
    expect(await eventCount(containerId)).toBe(4);
    expect(await readState(containerId)).toEqual(before);
    const denied = await request(app.getHttpServer())
      .post("/api/v1/freight-bookings")
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", "doc-cannot-create-booking")
      .send({ customerId: customerIds[0], voyageId: voyageIds[0] });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
  });

  it("rejects a missing token, an unknown container, an external source, and an invalid payload", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const containerId = await insertContainer(bookingId, "MSCU1234567");
    const missing = await request(app.getHttpServer())
      .post("/api/v1/tracking-events")
      .set("Idempotency-Key", "missing-token")
      .send({ containerId, occurredAt: "2026-12-10T00:00:00.000Z", payload: {} });
    expect(missing.status).toBe(401);
    const unknown = await postEvent(app, adminToken, "unknown-container", {
      containerId: "22222222-2222-4222-8222-222222222222",
      occurredAt: "2026-12-10T00:00:00.000Z",
      payload: {},
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe("Container not found");
    expect(await receiptCount("unknown-container")).toBe(0);
    const external = await postEvent(app, adminToken, "external-source", {
      containerId,
      occurredAt: "2026-12-10T00:00:00.000Z",
      payload: {},
      source: "external",
    });
    expect(external.status).toBe(400);
    expect(external.body).toEqual(INVALID);
    const invalid = await postEvent(app, adminToken, "invalid-payload", {
      containerId,
      occurredAt: "2026-12-10T00:00:00.000Z",
      payload: "gate in",
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual(INVALID);
    expect(await eventCount(containerId)).toBe(0);
  });

  it("replays the same request, rejects a different payload, and does not duplicate a concurrent create", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const containerId = await insertContainer(bookingId, "TEMU0000001");
    const body = {
      containerId,
      occurredAt: "2026-06-01T00:00:00.000Z",
      payload: { event: "gate" },
    };
    const key = `same-${randomUUID()}`;
    const [first, second] = await Promise.all([
      postEvent(app, adminToken, key, body),
      postEvent(app, adminToken, key, body),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 201]);
    expect(first.body.id).toBe(second.body.id);
    expect(await eventCount(containerId)).toBe(1);
    const otherUser = await postEvent(app, csToken, key, body);
    expect(otherUser.status).toBe(201);
    expect(otherUser.body.id).not.toBe(first.body.id);
    const sameUser = await postEvent(app, adminToken, key, body);
    expect(sameUser.status).toBe(201);
    expect(sameUser.body.id).toBe(first.body.id);
    expect(await eventCount(containerId)).toBe(2);
    const mismatch = await postEvent(app, adminToken, key, { ...body, payload: { event: "other" } });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    const owner = await ownerDb();
    const receipts = await owner.$queryRaw<Array<{ operation: string }>>`
      SELECT operation FROM idempotency_records WHERE idempotency_key = ${key}
    `;
    expect(receipts).toHaveLength(2);
    expect(receipts.every((row) => row.operation === "tracking_event_create")).toBe(true);
  });

  it("stores an event on a cancelled booking and does not leave a receipt after failure", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${bookingId}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `cancel-${bookingId}`)
      .send({ version: 1, reason: "customer stopped" });
    expect(cancelled.status).toBe(200);
    const containerId = await insertContainer(bookingId, "CAIU7654321");
    const failedKey = `failed-${randomUUID()}`;
    const failed = await postEvent(app, adminToken, failedKey, {
      containerId: "33333333-3333-4333-8333-333333333333",
      occurredAt: "2026-07-01T00:00:00.000Z",
      payload: {},
    });
    expect(failed.status).toBe(404);
    expect(await receiptCount(failedKey)).toBe(0);
    const created = await postEvent(app, adminToken, failedKey, {
      containerId,
      occurredAt: "2026-07-01T00:00:00.000Z",
      payload: {},
    });
    expect(created.status).toBe(201);
    expect(await receiptCount(failedKey)).toBe(1);
  });

  it("returns 403 when tracking_event.create is missing, deny, or view, even if booking.update is manage", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const containerId = await insertContainer(bookingId, "OOLU1111111");
    const body = { containerId, occurredAt: "2026-08-01T00:00:00.000Z", payload: {} };
    try {
      for (const effect of ["missing", "deny", "view"] as const) {
        await setTrackingGrant("ADMIN", effect);
        const token = await login(app, adminEmail, password);
        const response = await postEvent(app, token, `grant-${effect}-${randomUUID()}`, body);
        expect(response.status).toBe(403);
        expect(response.body).toEqual(FORBIDDEN);
      }
    } finally {
      await setTrackingGrant("ADMIN", "manage");
    }
    expect(await eventCount(containerId)).toBe(0);
  });

  it("enforces the container claim, normalization, and event immutability rules", async () => {
    const bookingId = await draftBooking(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    const normalized = await owner.$queryRaw<Array<{ value: string }>>`
      SELECT normalize_container_number('  ab cd  ') AS value
    `;
    expect(normalized[0]?.value).toBe("ABCD");
    const spaced = await owner.$queryRaw<Array<{ value: string }>>`
      SELECT normalize_container_number(${" ab\tc "}) AS value
    `;
    expect(spaced[0]?.value).toBe("AB\tC");
    const first = await insertContainer(bookingId, "HLCU9999999");
    await expect(insertContainer(bookingId, "hlcu9999999")).rejects.toThrow();
    await owner.$executeRaw`
      UPDATE containers SET claim_released_at = clock_timestamp() WHERE id = ${first}::uuid
    `;
    const second = await insertContainer(bookingId, "hlcu9999999");
    expect(second).not.toBe(first);
    const created = await postEvent(app, adminToken, `immutable-${randomUUID()}`, {
      containerId: second,
      occurredAt: "2026-09-01T00:00:00.000Z",
      payload: { keep: true },
    });
    expect(created.status).toBe(201);
    await expect(owner.$executeRaw`
      UPDATE tracking_events SET payload = '{"keep":false}'::jsonb WHERE id = ${created.body.id}::uuid
    `).rejects.toThrow(/only processing_status/);
    await owner.$executeRaw`
      UPDATE tracking_events SET processing_status = 'Validating' WHERE id = ${created.body.id}::uuid
    `;
    const status = await owner.$queryRaw<Array<{ processing_status: string; payload: { keep: boolean } }>>`
      SELECT processing_status, payload FROM tracking_events WHERE id = ${created.body.id}::uuid
    `;
    expect(status[0]).toEqual({ processing_status: "Validating", payload: { keep: true } });
    await expect(owner.$executeRaw`
      DELETE FROM tracking_events WHERE id = ${created.body.id}::uuid
    `).rejects.toThrow(/immutable/);
    await expect(owner.$executeRaw`
      DELETE FROM containers WHERE id = ${second}::uuid
    `).rejects.toThrow();
    await expect(owner.$executeRaw`
      INSERT INTO container_tracking_states (container_id, tracking_status)
      VALUES (${second}::uuid, 'Completed')
    `).rejects.toThrow(/completed_at/);
    const definition = await owner.$queryRaw<Array<{ definition: string }>>`
      SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conname = 'idempotency_records_operation_check'
    `;
    expect(definition[0]?.definition).toContain("tracking_event_create");
    expect(definition[0]?.definition).toContain("freight_booking_create");
    expect(definition[0]?.definition).toContain("reserve");
    expect(definition[0]?.definition).not.toContain("tracking_manual_update");
  });
});

function postEvent(app: NestExpressApplication, token: string, key: string, body: unknown) {
  return request(app.getHttpServer())
    .post("/api/v1/tracking-events")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body);
}

async function draftBooking(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
): Promise<string> {
  const carrier = await request(app.getHttpServer()).post("/api/v1/carriers").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("CR"),
    name: "Tracking carrier",
  });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer()).post("/api/v1/vessels").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("VS"),
    name: "Tracking vessel",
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
  const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${token}`).send({
    companyName: `Tracking Customer ${uniqueCode("C")}`,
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
    .set("Idempotency-Key", `booking-${randomUUID()}`)
    .send({
      customerId: customer.body.id,
      voyageId: voyage.body.id,
      containers: [{ containerNumber: uniqueCode("CN") }],
    });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function insertContainer(bookingId: string, original: string): Promise<string> {
  const id = randomUUID();
  const owner = await ownerDb();
  await owner.$executeRaw`
    INSERT INTO containers (id, freight_booking_id, container_number_original, container_number_normalized)
    VALUES (${id}::uuid, ${bookingId}::uuid, ${original}, normalize_container_number(${original}))
  `;
  return id;
}

async function insertState(containerId: string): Promise<void> {
  const owner = await ownerDb();
  await owner.$executeRaw`
    INSERT INTO container_tracking_states (container_id)
    VALUES (${containerId}::uuid)
  `;
}

async function readState(containerId: string): Promise<{ tracking_status: string | null; eta: Date | null; location_text: string | null }> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ tracking_status: string | null; eta: Date | null; location_text: string | null }>>`
    SELECT tracking_status, eta, location_text
    FROM container_tracking_states
    WHERE container_id = ${containerId}::uuid
  `;
  const row = rows[0];
  if (!row) {
    throw new Error("Tracking state is missing");
  }
  return row;
}

async function eventCount(containerId: string): Promise<number> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM tracking_events WHERE container_id = ${containerId}::uuid
  `;
  return rows[0]?.count ?? 0;
}

async function receiptCount(key: string): Promise<number> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM idempotency_records WHERE idempotency_key = ${key}
  `;
  return rows[0]?.count ?? 0;
}

async function setTrackingGrant(roleCode: string, effect: "manage" | "view" | "deny" | "missing"): Promise<void> {
  const owner = await ownerDb();
  const role = await owner.role.findUniqueOrThrow({ where: { code: roleCode } });
  const permission = await owner.permission.findUniqueOrThrow({ where: { key: "tracking_event.create" } });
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
  const email = `tracking-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

function uniqueCode(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
