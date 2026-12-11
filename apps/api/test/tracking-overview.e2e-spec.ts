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

describe("tracking overview reads", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "tracking-overview-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const customerIds: string[] = [];
  let adminToken = "";
  let adminId = "";
  let csToken = "";
  let docToken = "";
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
      if (role === "ADMIN") {
        adminToken = token;
        adminId = user.id;
      }
      if (role === "CS") csToken = token;
      if (role === "DOC") docToken = token;
      if (role === "SUPER_ADMIN") superToken = token;
    }
  });

  afterAll(async () => {
    await setViewGrant("ADMIN", "view");
    await setViewGrant("CS", "view");
    await setViewGrant("DOC", "view");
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

  it("lets ADMIN, CS, and DOC read and denies a role whose tracking.view row is missing", async () => {
    const bookingNumber = uniqueCode("OV");
    const bookingId = await draftBooking(app, adminToken, bookingNumber, ["MSCU1000011"], carrierIds, vesselIds, voyageIds, customerIds);
    for (const token of [adminToken, csToken, docToken]) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/tracking?q=${bookingNumber}`)
        .set("Authorization", `Bearer ${token}`);
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toContain(bookingId);
    }
    await setViewGrant("CS", "missing");
    const denied = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${csToken}`);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    await setViewGrant("CS", "view");
  });

  it("lets SUPER_ADMIN read without a tracking.view grant", async () => {
    const owner = await ownerDb();
    const role = await owner.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
    const permission = await owner.permission.findUniqueOrThrow({ where: { key: "tracking.view" } });
    const grant = await owner.rolePermission.findUnique({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
    });
    expect(grant).toBeNull();
    const response = await request(app.getHttpServer())
      .get("/api/v1/tracking?page=1&limit=1")
      .set("Authorization", `Bearer ${superToken}`);
    expect(response.status).toBe(200);
  });

  it("returns Unknown, Incomplete, and the maximum ETA without writing tracking rows", async () => {
    const bookingNumber = uniqueCode("ETA");
    const bookingId = await draftBooking(
      app,
      adminToken,
      bookingNumber,
      ["MSCU2000017", "MSCU2000022"],
      carrierIds,
      vesselIds,
      voyageIds,
      customerIds,
    );
    const unknownBefore = await stamp(bookingId);
    const unknown = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(unknown.status).toBe(200);
    expect(unknown.body.bookingEta).toEqual({ eta: null, completeness: "Unknown" });
    expect(unknown.body.containers).toHaveLength(2);
    expect(await stamp(bookingId)).toBe(unknownBefore);

    const bareId = randomUUID();
    const bareNumber = uniqueCode("BARE");
    const owner = await ownerDb();
    await owner.$executeRaw`
      INSERT INTO containers (id, freight_booking_id, container_number_original, container_number_normalized)
      VALUES (${bareId}::uuid, ${bookingId}::uuid, ${bareNumber}, normalize_container_number(${bareNumber}))
    `;
    const missingBefore = await stamp(bookingId);
    const missingState = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(missingState.status).toBe(200);
    const bare = missingState.body.containers.find((container: { id: string }) => container.id === bareId);
    expect(bare).toMatchObject({ trackingStatus: null, eta: null, delayed: false });
    expect(missingState.body.bookingEta.completeness).toBe("Unknown");
    expect(await stamp(bookingId)).toBe(missingBefore);

    const early = new Date("2026-12-01T00:00:00.000Z");
    const late = new Date("2026-12-20T00:00:00.000Z");
    const withState = missingState.body.containers.filter((container: { id: string }) => container.id !== bareId);
    await owner.$executeRaw`UPDATE container_tracking_states SET eta = ${early} WHERE container_id = ${withState[0].id}::uuid`;
    const incompleteBefore = await stamp(bookingId);
    const incomplete = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(incomplete.body.bookingEta).toEqual({ eta: early.toISOString(), completeness: "Incomplete" });
    expect(await stamp(bookingId)).toBe(incompleteBefore);

    await owner.$executeRaw`UPDATE container_tracking_states SET eta = ${late} WHERE container_id = ${withState[1].id}::uuid`;
    await owner.$executeRaw`
      INSERT INTO container_tracking_states (container_id, eta)
      VALUES (${bareId}::uuid, ${early})
    `;
    const completeBefore = await stamp(bookingId);
    const complete = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(complete.body.bookingEta).toEqual({ eta: late.toISOString(), completeness: null });
    expect(await stamp(bookingId)).toBe(completeBefore);
  });

  it("returns the timeline in occurred time order and does not change events", async () => {
    const bookingNumber = uniqueCode("TL");
    const bookingId = await draftBooking(app, adminToken, bookingNumber, ["MSCU3000012"], carrierIds, vesselIds, voyageIds, customerIds);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${adminToken}`);
    const containerId = detail.body.containers[0].id as string;
    const owner = await ownerDb();
    const first = randomUUID();
    const second = randomUUID();
    await owner.$executeRaw`
      INSERT INTO tracking_events (id, container_id, source, occurred_at, received_at, payload, processing_status, actor_user_id)
      VALUES (${second}::uuid, ${containerId}::uuid, 'manual', ${new Date("2026-12-02T00:00:00.000Z")}, ${new Date("2026-12-03T00:00:00.000Z")}, '{"order":2}'::jsonb, 'Received', ${adminId}::uuid)
    `;
    await owner.$executeRaw`
      INSERT INTO tracking_events (id, container_id, source, occurred_at, received_at, payload, processing_status, actor_user_id)
      VALUES (${first}::uuid, ${containerId}::uuid, 'manual', ${new Date("2026-12-01T00:00:00.000Z")}, ${new Date("2026-12-04T00:00:00.000Z")}, '{"order":1}'::jsonb, 'Received', ${adminId}::uuid)
    `;
    const before = await eventCount(containerId);
    const timeline = await request(app.getHttpServer())
      .get(`/api/v1/containers/${containerId}/timeline`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(timeline.status).toBe(200);
    expect(timeline.body.events.map((event: { id: string }) => event.id)).toEqual([first, second]);
    expect(await eventCount(containerId)).toBe(before);
    const again = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${bookingId}/tracking`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(again.body.containers[0].events.map((event: { id: string }) => event.id)).toEqual([first, second]);
  });

  it("lets DOC read bookings with no destination assignment filter", async () => {
    const marker = uniqueCode("DOC");
    const first = await draftBooking(app, adminToken, `${marker}-A`, ["MSCU4000018"], carrierIds, vesselIds, voyageIds, customerIds);
    const second = await draftBooking(app, adminToken, `${marker}-B`, ["MSCU4000023"], carrierIds, vesselIds, voyageIds, customerIds);
    const response = await request(app.getHttpServer())
      .get(`/api/v1/tracking?q=${marker}&limit=20`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { id: string }) => item.id).sort()).toEqual([first, second].sort());
  });
});

async function stamp(bookingId: string): Promise<string> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ stamp: Date | null }>>`
    SELECT max(updated_at) AS stamp FROM (
      SELECT updated_at FROM containers WHERE freight_booking_id = ${bookingId}::uuid
      UNION ALL
      SELECT s.updated_at FROM container_tracking_states s
      JOIN containers c ON c.id = s.container_id
      WHERE c.freight_booking_id = ${bookingId}::uuid
      UNION ALL
      SELECT e.created_at FROM tracking_events e
      JOIN containers c ON c.id = e.container_id
      WHERE c.freight_booking_id = ${bookingId}::uuid
    ) AS rows
  `;
  return rows[0]?.stamp?.toISOString() ?? "";
}

async function eventCount(containerId: string): Promise<number> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM tracking_events WHERE container_id = ${containerId}::uuid
  `;
  return rows[0]?.count ?? 0;
}

async function draftBooking(
  app: NestExpressApplication,
  token: string,
  bookingNumber: string,
  containers: string[],
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
): Promise<string> {
  const carrier = await request(app.getHttpServer()).post("/api/v1/carriers").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("CR"),
    name: "Overview carrier",
  });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer()).post("/api/v1/vessels").set("Authorization", `Bearer ${token}`).send({
    code: uniqueCode("VS"),
    name: "Overview vessel",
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
    companyName: `Overview Customer ${uniqueCode("C")}`,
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
      bookingNumber,
      containers: containers.map((containerNumber) => ({ containerNumber })),
    });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function setViewGrant(roleCode: string, effect: "view" | "missing"): Promise<void> {
  const owner = await ownerDb();
  const role = await owner.role.findUniqueOrThrow({ where: { code: roleCode } });
  const permission = await owner.permission.findUniqueOrThrow({ where: { key: "tracking.view" } });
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
  const email = `tracking-overview-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}

function uniqueCode(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
