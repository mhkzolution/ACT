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

describe("freight bookings", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "freight-password-value";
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
  let adminId = "";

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
    adminId = admin.id;
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
  });

  afterAll(async () => {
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

  it("expects ADMIN and CS to hold doc_task.manage after the reconciliation migration", async () => {
    expect(await permissionEffect(prisma, "ADMIN", "doc_task.manage")).toBe("manage");
    expect(await permissionEffect(prisma, "CS", "doc_task.manage")).toBe("manage");
    expect(await permissionEffect(prisma, "DOC", "doc_task.manage")).toBe("manage");
    expect(await permissionEffect(prisma, "SUPER_ADMIN", "doc_task.manage")).toBe("manage");
  });

  it("creates a draft from customer and voyage, keeps a second null number, and rejects a duplicate number", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const first = await createBooking(app, adminToken, { customerId: fixture.customerId, voyageId: fixture.voyageId });
    expect(first.status).toBe(201);
    expect(first.body.bookingNumber).toBeNull();
    expect(first.body.status).toBe("draft");
    expect(first.body.tasks.map((task: { taskType: string }) => task.taskType).sort()).toEqual(["bl", "si", "vgm"]);
    const second = await createBooking(app, csToken, { customerId: fixture.customerId, voyageId: fixture.voyageId });
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    const numbered = await createBooking(app, superToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      bookingNumber: fixture.number,
      customerContactId: fixture.contactId,
    });
    expect(numbered.status).toBe(201);
    expect(numbered.body.customerContactName).toBe("Ada");
    expect(numbered.body.customerContactEmail).toBe(fixture.email);
    expect(numbered.body.customerContactPhone).toBe("021111111");
    const duplicate = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      bookingNumber: fixture.number,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Booking number is already in use");
  });

  it("stores contact snapshots and leaves them unchanged when the contact master changes", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const created = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      customerContactId: fixture.contactId,
      shipperId: null,
      consigneeId: null,
    });
    expect(created.status).toBe(201);
    const edited = await request(app.getHttpServer())
      .patch(`/api/v1/contacts/${fixture.contactId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ contactName: "Ada Later", email: `later-${fixture.email}`, phone: "029999999", reason: "Master edit", version: 1 });
    expect(edited.status).toBe(200);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${created.body.id}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.customerContactName).toBe("Ada");
    expect(detail.body.customerContactEmail).toBe(fixture.email);
    expect(detail.body.customerContactPhone).toBe("021111111");
  });

  it("edits a draft, cancels it with a reason, refuses a reopen, and lets the number be reused on a new record", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const created = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      bookingNumber: fixture.number,
    });
    const edited = await request(app.getHttpServer())
      .patch(`/api/v1/freight-bookings/${created.body.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .set("Idempotency-Key", `edit-${fixture.number}`)
      .send({ bookingNumber: `${fixture.number}-B`, reason: "Number correction", version: 1 });
    expect(edited.status).toBe(200);
    expect(edited.body.bookingNumber).toBe(`${fixture.number}-B`);
    expect(edited.body.status).toBe("draft");
    const before = await spareFingerprint();
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `cancel-${fixture.number}`)
      .send({ reason: "Customer withdrew", version: edited.body.version });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
    expect(cancelled.body.cancelReason).toBe("Customer withdrew");
    expect(cancelled.body.cancelledByUserId).toBe(adminId);
    expect(cancelled.body.cancelledAt).toEqual(expect.any(String));
    expect(cancelled.body.tasks.every((task: { status: string }) => task.status === "cancelled")).toBe(true);
    expect(await spareFingerprint()).toEqual(before);
    const replay = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `cancel-${fixture.number}`)
      .send({ reason: "Customer withdrew", version: edited.body.version });
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(created.body.id);
    const again = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${superToken}`)
      .set("Idempotency-Key", `cancel-again-${fixture.number}`)
      .send({ reason: "Again", version: cancelled.body.version });
    expect(again.status).toBe(409);
    expect(again.body.message).toBe("Booking is already cancelled");
    const reopen = await request(app.getHttpServer())
      .patch(`/api/v1/freight-bookings/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `reopen-${fixture.number}`)
      .send({ bookingNumber: fixture.number, reason: "Reopen", version: cancelled.body.version });
    expect(reopen.status).toBe(409);
    expect(reopen.body.message).toBe("Booking is cancelled");
    const reused = await createBooking(app, csToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      bookingNumber: `${fixture.number}-B`,
    });
    expect(reused.status).toBe(201);
    expect(reused.body.id).not.toBe(created.body.id);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${created.body.id}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(history.status).toBe(200);
    expect(history.body.items.some((item: { fieldName: string; newValue: string }) => item.fieldName === "status" && item.newValue === "cancelled")).toBe(true);
    const owner = await ownerDb();
    await expect(owner.$executeRaw`UPDATE freight_booking_field_changes SET reason = 'rewritten' WHERE freight_booking_id = ${created.body.id}::uuid`).rejects.toThrow(/append-only/);
    await expect(owner.$executeRaw`DELETE FROM freight_booking_field_changes WHERE freight_booking_id = ${created.body.id}::uuid`).rejects.toThrow(/append-only/);
  });

  it("lets every granted role manage a task without changing the booking, and denies DOC booking writes", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const created = await createBooking(app, adminToken, { customerId: fixture.customerId, voyageId: fixture.voyageId });
    const denied = await createBooking(app, docToken, { customerId: fixture.customerId, voyageId: fixture.voyageId });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const docPatch = await request(app.getHttpServer())
      .patch(`/api/v1/freight-bookings/${created.body.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", `doc-edit-${fixture.number}`)
      .send({ bookingNumber: "DOC-1", reason: "No", version: 1 });
    expect(docPatch.status).toBe(403);
    const docCancel = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", `doc-cancel-${fixture.number}`)
      .send({ reason: "No", version: 1 });
    expect(docCancel.status).toBe(403);
    const task = created.body.tasks.find((item: { taskType: string }) => item.taskType === "si");
    for (const token of [superToken, adminToken, csToken, docToken]) {
      const viewed = await request(app.getHttpServer()).get(`/api/v1/doc-tasks/${task.id}`).set("Authorization", `Bearer ${token}`);
      expect(viewed.status).toBe(200);
    }
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/doc-tasks/${task.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", `task-${fixture.number}`)
      .send({ version: 1, reason: "SI received", status: "completed", documentNumber: "SI-100", completedOn: "2026-12-06" });
    expect(updated.status).toBe(200);
    expect(updated.body.status).toBe("completed");
    const booking = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(booking.body.status).toBe("draft");
    expect(booking.body.version).toBe(1);
    const rejected = await request(app.getHttpServer())
      .patch(`/api/v1/doc-tasks/${task.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", `task-cancel-${fixture.number}`)
      .send({ version: updated.body.version, reason: "No", status: "cancelled" });
    expect(rejected.status).toBe(400);
    expect(rejected.body.message).toBe("Invalid request");
    expect(await permissionEffect(prisma, "DOC", "booking.update")).toBe("deny");
    expect(await permissionEffect(prisma, "ADMIN", "booking.update")).toBe("manage");
    expect(await permissionEffect(prisma, "CS", "booking.update")).toBe("manage");
    expect(await permissionEffect(prisma, "SUPER_ADMIN", "booking.update")).toBe("manage");
  });

  it("requires a container on a new draft, stores the original number, and keeps one empty tracking state", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const missing = await request(app.getHttpServer())
      .post("/api/v1/freight-bookings")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `missing-containers-${fixture.number}`)
      .send({ customerId: fixture.customerId, voyageId: fixture.voyageId });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe("Invalid request");
    const empty = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [],
    });
    expect(empty.status).toBe(400);
    const blank = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: "   " }],
    });
    expect(blank.status).toBe(400);
    expect(await receiptCount(`missing-containers-${fixture.number}`)).toBe(0);
    const created = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: " ab cd " }, { containerNumber: " ab\tc " }],
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("draft");
    expect(created.body.tasks).toHaveLength(3);
    const containers = await readContainers(created.body.id);
    expect(containers).toEqual(expect.arrayContaining([
      expect.objectContaining({ original: " ab cd ", normalized: "ABCD", claim_released_at: null, tracking_status: null, eta: null }),
      expect.objectContaining({ original: " ab\tc ", normalized: "AB\tC", claim_released_at: null, tracking_status: null, eta: null }),
    ]));
    expect(containers).toHaveLength(2);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${created.body.id}/history`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(history.status).toBe(200);
    expect(history.body.items.length).toBeGreaterThan(0);
    const historicalId = randomUUID();
    const owner = await ownerDb();
    await owner.$executeRaw`
      INSERT INTO freight_bookings (id, status, customer_id, voyage_id, created_by_user_id)
      VALUES (${historicalId}::uuid, 'draft', ${fixture.customerId}::uuid, ${fixture.voyageId}::uuid, ${adminId}::uuid)
    `;
    const historical = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${historicalId}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(historical.status).toBe(200);
    expect(historical.body.status).toBe("draft");
    expect(await readContainers(historical.body.id)).toEqual([]);
  });

  it("rejects a duplicate claim, replays the same create, and lets a released number be claimed again", async () => {
    const fixture = await readyFixture(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds, contactIds);
    const duplicate = await createBooking(app, adminToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: "HLCU9999999" }, { containerNumber: "hlcu9999999" }],
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Container number is already claimed");
    expect(await heldClaims("HLCU9999999")).toBe(0);
    const number = "TEMU0000001";
    const key = `claim-${fixture.number}`;
    const body = {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: ` ${number.toLowerCase()} ` }],
    };
    const [first, second] = await Promise.all([
      postBooking(app, adminToken, key, body),
      postBooking(app, adminToken, key, body),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 201]);
    expect(first.body.id).toBe(second.body.id);
    expect(await heldClaims(number)).toBe(1);
    const mismatch = await postBooking(app, adminToken, key, {
      ...body,
      containers: [{ containerNumber: "OTHER0000001" }],
    });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.message).toBe("Idempotency key was reused with a different request");
    const conflict = await createBooking(app, csToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: number }],
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.message).toBe("Container number is already claimed");
    expect(await heldClaims(number)).toBe(1);
    const raced = uniqueCode("RC");
    const [left, right] = await Promise.all([
      createBooking(app, adminToken, {
        customerId: fixture.customerId,
        voyageId: fixture.voyageId,
        containers: [{ containerNumber: raced }],
      }),
      createBooking(app, csToken, {
        customerId: fixture.customerId,
        voyageId: fixture.voyageId,
        containers: [{ containerNumber: raced }],
      }),
    ]);
    expect([left.status, right.status].sort()).toEqual([201, 409]);
    expect(await heldClaims(raced)).toBe(1);
    const stored = await readContainers(first.body.id);
    expect(stored[0]?.original).toBe(` ${number.toLowerCase()} `);
    expect(stored[0]?.normalized).toBe(number);
    const wrongVersion = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${first.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `bad-cancel-${fixture.number}`)
      .send({ reason: "too soon", version: 99 });
    expect(wrongVersion.status).toBe(409);
    expect((await readContainers(first.body.id))[0]?.claim_released_at).toBeNull();
    const event = await request(app.getHttpServer())
      .post("/api/v1/tracking-events")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `event-${fixture.number}`)
      .send({
        containerId: stored[0]?.id,
        occurredAt: "2026-03-01T00:00:00.000Z",
        payload: { place: "Bangkok" },
      });
    expect(event.status).toBe(201);
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${first.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `release-${fixture.number}`)
      .send({ reason: "Customer withdrew", version: 1 });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
    const released = await readContainers(first.body.id);
    expect(released[0]?.claim_released_at).toEqual(expect.any(Date));
    expect(released[0]?.tracking_status).toBeNull();
    expect(released[0]?.completed_at).toBeNull();
    const owner = await ownerDb();
    const events = await owner.$queryRaw<Array<{ payload: { place: string } }>>`
      SELECT payload FROM tracking_events WHERE container_id = ${stored[0]?.id}::uuid
    `;
    expect(events).toEqual([{ payload: { place: "Bangkok" } }]);
    const replay = await request(app.getHttpServer())
      .post(`/api/v1/freight-bookings/${first.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `release-${fixture.number}`)
      .send({ reason: "Customer withdrew", version: 1 });
    expect(replay.status).toBe(200);
    const reclaimed = await createBooking(app, csToken, {
      customerId: fixture.customerId,
      voyageId: fixture.voyageId,
      containers: [{ containerNumber: number }],
    });
    expect(reclaimed.status).toBe(201);
    expect(await heldClaims(number)).toBe(1);
  });
});

async function spareFingerprint(): Promise<string> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ fingerprint: string }>>`
    SELECT md5(concat_ws('|',
      (SELECT count(*)::text || coalesce(md5(string_agg(id::text || status || quantity::text || coalesce(released_at::text, ''), ',' ORDER BY id)), '') FROM allocations),
      (SELECT count(*)::text || coalesce(md5(string_agg(id::text || coalesce(cancelled_at::text, '') || version::text || coalesce(monthly_pool_id::text, ''), ',' ORDER BY id)), '') FROM spare_bookings),
      (SELECT count(*)::text || coalesce(md5(string_agg(monthly_pool_id::text || container_type || agreed_quantity::text, ',' ORDER BY monthly_pool_id, container_type)), '') FROM monthly_pool_quantities),
      (SELECT count(*)::text || coalesce(md5(string_agg(id::text || status || quantity::text || version::text || coalesce(cancelled_at::text, ''), ',' ORDER BY id)), '') FROM actual_bookings)
    )) AS fingerprint
  `;
  return rows[0]?.fingerprint ?? "";
}

async function permissionEffect(prisma: PrismaService, roleCode: string, key: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<Array<{ effect: string }>>`
    SELECT rp.effect::text AS effect
    FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE r.code = ${roleCode} AND p.key = ${key}
  `;
  return rows[0]?.effect ?? null;
}

async function createBooking(
  app: NestExpressApplication,
  token: string,
  body: {
    customerId: string;
    voyageId: string;
    bookingNumber?: string;
    customerContactId?: string;
    shipperId?: null;
    consigneeId?: null;
    containers?: Array<{ containerNumber: string }>;
  },
) {
  const containers = body.containers ?? [{ containerNumber: uniqueCode("CN") }];
  return postBooking(app, token, `create-${body.bookingNumber ?? "blank"}-${Math.random().toString(16).slice(2)}`, {
    ...body,
    containers,
  });
}

function postBooking(app: NestExpressApplication, token: string, key: string, body: unknown) {
  return request(app.getHttpServer())
    .post("/api/v1/freight-bookings")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body);
}

async function readContainers(bookingId: string): Promise<Array<{
  id: string;
  original: string;
  normalized: string;
  claim_released_at: Date | null;
  completed_at: Date | null;
  tracking_status: string | null;
  eta: Date | null;
}>> {
  const owner = await ownerDb();
  return owner.$queryRaw`
    SELECT c.id, c.container_number_original AS original, c.container_number_normalized AS normalized,
           c.claim_released_at, c.completed_at, s.tracking_status, s.eta
    FROM containers c
    LEFT JOIN container_tracking_states s ON s.container_id = c.id
    WHERE c.freight_booking_id = ${bookingId}::uuid
    ORDER BY c.container_number_original
  `;
}

async function heldClaims(normalized: string): Promise<number> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count
    FROM containers
    WHERE container_number_normalized = ${normalized} AND claim_released_at IS NULL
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

async function readyFixture(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
  contactIds: string[],
): Promise<{ customerId: string; voyageId: string; contactId: string; number: string; email: string }> {
  const carrier = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode("CR"), name: "Freight carrier" });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer())
    .post("/api/v1/vessels")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode("VS"), name: "Freight vessel", carrierId: carrier.body.id });
  expect(vessel.status).toBe(200);
  vesselIds.push(vessel.body.id);
  const voyage = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: uniqueCode("VY"), vesselId: vessel.body.id });
  expect(voyage.status).toBe(200);
  voyageIds.push(voyage.body.id);
  const customer = await request(app.getHttpServer())
    .post("/api/v1/customers")
    .set("Authorization", `Bearer ${token}`)
    .send(party(`Freight Customer ${uniqueCode("C")}`));
  expect(customer.status).toBe(200);
  customerIds.push(customer.body.id);
  const email = `ada-${uniqueCode("E").toLowerCase()}@act.local`;
  const contact = await request(app.getHttpServer())
    .post("/api/v1/contacts")
    .set("Authorization", `Bearer ${token}`)
    .send({
      parentType: "customer",
      parentId: customer.body.id,
      contactName: "Ada",
      email,
      phone: "021111111",
    });
  expect(contact.status).toBe(200);
  contactIds.push(contact.body.id);
  return { customerId: customer.body.id, voyageId: voyage.body.id, contactId: contact.body.id, number: uniqueCode("FB"), email };
}

function party(companyName: string) {
  return {
    companyName,
    address: "1 Road",
    subDistrict: "Sub",
    district: "District",
    province: "Bangkok",
    postalCode: "10110",
    country: "th",
  };
}

function uniqueCode(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `freight-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
