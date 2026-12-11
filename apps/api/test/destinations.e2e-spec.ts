import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  clearDestinationCodeReservations,
  deleteDestinationCodeReservation,
  deleteMasterFixtures,
  deleteUserByEmail,
  ownerDb,
  setDestinationSequence,
} from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const INVALID = { statusCode: 400, message: "Invalid request" };

describe("destinations", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "destination-password-value";
  const emails: string[] = [];
  const destinationIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let superToken = "";
  let adminId = "";
  let csUserId = "";
  let superUserId = "";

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
    csUserId = cs.id;
    superUserId = superAdmin.id;
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
  });

  afterAll(async () => {
    await deleteMasterFixtures({ destinations: destinationIds });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("issues DST-000001 on an empty sequence and then the next code", async () => {
    const existing = await prisma.destination.count();
    if (existing === 0) {
      await setDestinationSequence(1, false);
      await clearDestinationCodeReservations();
    }
    const first = await createDestination(app, adminToken, { name: "Los Angeles", country: "US" });
    destinationIds.push(first.id);
    if (existing === 0) {
      expect(first.code).toBe("DST-000001");
    }
    expect(first.code).toMatch(/^DST-\d{6}$/);
    const owner = await ownerDb();
    await owner.$executeRaw`
      DELETE FROM destination_code_reservations
      WHERE numeric_value = ${numeric(first.code) + 1}
        AND NOT EXISTS (
          SELECT 1 FROM destinations WHERE numeric_code = destination_code_reservations.numeric_value
        )
    `;
    const second = await createDestination(app, adminToken, { name: "Bangkok", country: "TH" });
    destinationIds.push(second.id);
    expect(numeric(second.code)).toBe(numeric(first.code) + 1);
  });

  it("skips a reserved future number and keeps an edited code reserved", async () => {
    const current = await createDestination(app, adminToken, { name: "Skip", country: "SG" });
    destinationIds.push(current.id);
    const owner = await ownerDb();
    const highest = await owner.$queryRaw<Array<{ max: number }>>`
      SELECT COALESCE(MAX(numeric_code), 0)::int AS max FROM destinations
    `;
    const future = Math.max(numeric(current.code) + 5, Number(highest[0]?.max ?? 0) + 5);
    await owner.$executeRaw`
      DELETE FROM destination_code_reservations
      WHERE numeric_value >= ${future}
        AND NOT EXISTS (
          SELECT 1 FROM destinations WHERE numeric_code = destination_code_reservations.numeric_value
        )
    `;
    await prisma.destinationCodeReservation.create({
      data: { numericValue: future, source: "manual" },
    });
    await setDestinationSequence(future - 1, true);
    const created = await createDestination(app, adminToken, { name: "After skip", country: "SG" });
    destinationIds.push(created.id);
    expect(numeric(created.code)).toBe(future + 1);

    const edited = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${current.id}/code`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: format(future + 20), reason: "Correct the code", version: current.version });
    expect(edited.status).toBe(200);
    expect(edited.body.code).toBe(format(future + 20));
    const oldReservation = await prisma.destinationCodeReservation.findUnique({
      where: { numericValue: numeric(current.code) },
    });
    const newReservation = await prisma.destinationCodeReservation.findUnique({
      where: { numericValue: future + 20 },
    });
    expect(oldReservation).not.toBeNull();
    expect(newReservation?.source).toBe("manual");
  });

  it("does not reuse a number from a failed create", async () => {
    const portCode = uniquePort("US");
    const owner = await createDestination(app, adminToken, {
      name: "Port owner",
      country: "US",
      portCode,
    });
    destinationIds.push(owner.id);
    const before = new Set(
      (await prisma.destinationCodeReservation.findMany({ select: { numericValue: true } })).map(
        (row) => row.numericValue,
      ),
    );
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/destinations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Duplicate port", country: "US", portCode: portCode.toLowerCase() });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Port code already exists");
    const consumed = (
      await prisma.destinationCodeReservation.findMany({ select: { numericValue: true } })
    )
      .map((row) => row.numericValue)
      .filter((value) => !before.has(value));
    expect(consumed).toHaveLength(1);
    const consumedNumber = consumed[0] ?? 0;
    expect(
      await prisma.destination.findUnique({ where: { numericCode: consumedNumber } }),
    ).toBeNull();
    const next = await createDestination(app, adminToken, { name: "After failure", country: "US" });
    destinationIds.push(next.id);
    expect(numeric(next.code)).not.toBe(consumedNumber);
    expect(numeric(next.code)).toBeGreaterThan(consumedNumber);
  });

  it("rejects a malformed code and blocks CS and DOC from editing it", async () => {
    const destination = await createDestination(app, csToken, { name: "Code guard", country: "JP" });
    destinationIds.push(destination.id);
    const malformed = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/code`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "ABC-000001", reason: "Bad prefix", version: destination.version });
    expect(malformed.status).toBe(400);
    const shortCode = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/code`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "DST-00001", reason: "Bad length", version: destination.version });
    expect(shortCode.status).toBe(400);
    const cs = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/code`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ code: format(numeric(destination.code) + 30), reason: "CS edit", version: destination.version });
    expect(cs.status).toBe(403);
    expect(cs.body).toEqual(FORBIDDEN);
    const doc = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/code`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ code: format(numeric(destination.code) + 31), reason: "DOC edit", version: destination.version });
    expect(doc.status).toBe(403);
    const stored = await prisma.destination.findUniqueOrThrow({ where: { id: destination.id } });
    expect(stored.code).toBe(destination.code);
  });

  it("normalizes port codes and blocks country and duplicate conflicts", async () => {
    const created = await createDestination(app, csToken, {
      name: "Laem Chabang",
      country: "th",
      portCode: " thlch ",
      portName: " Laem Chabang ",
    });
    destinationIds.push(created.id);
    expect(created).toMatchObject({ country: "TH", portCode: "THLCH", portName: "Laem Chabang" });
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/destinations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Same port", country: "TH", portCode: "thlch" });
    expect(duplicate.status).toBe(409);
    const mismatch = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({
        name: created.name,
        country: "US",
        portCode: created.portCode,
        portName: created.portName,
        reason: "Move country",
        version: created.version,
      });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.message).toBe("Port code does not match country");
    const cleared = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({
        name: created.name,
        country: "US",
        portCode: null,
        portName: created.portName,
        reason: "Remove the port before changing country",
        version: created.version,
      });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ country: "US", portCode: null });
  });

  it("enforces read, write, and history permissions", async () => {
    const destination = await createDestination(app, adminToken, { name: "Visible", country: "KR" });
    destinationIds.push(destination.id);
    for (const token of [adminToken, csToken, docToken, superToken]) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/destinations/${destination.id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(response.status).toBe(200);
    }
    const docCreate = await request(app.getHttpServer())
      .post("/api/v1/destinations")
      .set("Authorization", `Bearer ${docToken}`)
      .send({ name: "Denied", country: "KR" });
    expect(docCreate.status).toBe(403);
    const docUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${destination.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({
        name: "Denied",
        country: "KR",
        portCode: null,
        portName: null,
        reason: "DOC edit",
        version: destination.version,
      });
    expect(docUpdate.status).toBe(403);
    const csUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${destination.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({
        name: "Visible renamed",
        country: "KR",
        portCode: null,
        portName: null,
        reason: "Rename",
        version: destination.version,
      });
    expect(csUpdate.status).toBe(200);
    for (const token of [csToken, docToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/destinations/${destination.id}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(403);
    }
    const adminHistory = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/history`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminHistory.status).toBe(200);
    expect(adminHistory.body.items[0]).toMatchObject({
      fieldName: "name",
      previousValue: "Visible",
      newValue: "Visible renamed",
      actorUserId: expect.any(String),
      reason: "Rename",
    });
    const superHistory = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/history`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(superHistory.status).toBe(200);
  });

  it("inactivates with active and inactive pool references and keeps them", async () => {
    const destination = await createDestination(app, csToken, { name: "Pooled", country: "VN" });
    destinationIds.push(destination.id);
    const emptyPreview = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(emptyPreview.body).toEqual({ monthlyPoolCount: 0 });
    const missingConfirm = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "No longer used", version: destination.version });
    expect(missingConfirm.status).toBe(400);
    expect(missingConfirm.body).toEqual(INVALID);
    const zero = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "No pools yet", version: destination.version, confirm: true });
    expect(zero.status).toBe(200);
    expect(zero.body.monthlyPoolCount).toBe(0);
    const reactivated = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Needed again", version: zero.body.version });
    expect(reactivated.status).toBe(200);
    const activePool = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ status: "active" });
    const inactivePool = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "inactive" });
    expect(activePool.status).toBe(200);
    expect(inactivePool.status).toBe(200);
    const counted = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Close the destination", version: reactivated.body.version, confirm: true });
    expect(counted.status).toBe(200);
    expect(counted.body.monthlyPoolCount).toBe(2);
    expect(counted.body.status).toBe("inactive");
    const pools = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(pools.status).toBe(200);
    expect(pools.body.items).toHaveLength(2);
    expect(pools.body.items.map((item: { status: string }) => item.status).sort()).toEqual([
      "active",
      "inactive",
    ]);
    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "active" });
    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe("Destination is inactive");
    const renamed = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/reactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Restore", version: counted.body.version });
    expect(renamed.status).toBe(200);
    const edited = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${destination.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Pooled renamed",
        country: "VN",
        portCode: "VNSGN",
        portName: "Ho Chi Minh",
        reason: "Correct the display",
        version: renamed.body.version,
      });
    expect(edited.status).toBe(200);
    const live = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(live.body.items[0]).toMatchObject({
      destinationId: destination.id,
      destinationName: "Pooled renamed",
      country: "VN",
      portCode: "VNSGN",
      portName: "Ho Chi Minh",
    });
    const coded = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/code`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({
        code: format(numeric(destination.code) + 80),
        reason: "Renumber",
        version: edited.body.version,
      });
    expect(coded.status).toBe(200);
    const afterCode = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(afterCode.body.items[0].destinationId).toBe(destination.id);
    expect(afterCode.body.items[0].destinationCode).toBe(coded.body.code);
    const docReactivate = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/inactivate`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ reason: "DOC", version: coded.body.version, confirm: true });
    expect(docReactivate.status).toBe(403);
    const missingReason = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${destination.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: coded.body.version });
    expect(missingReason.status).toBe(400);
    expect(adminId).toBeTruthy();
  });

  it("allocates distinct codes for concurrent creates", async () => {
    const created = await Promise.all([
      createDestination(app, adminToken, { name: "Concurrent A", country: "ID" }),
      createDestination(app, csToken, { name: "Concurrent B", country: "ID" }),
    ]);
    destinationIds.push(created[0].id, created[1].id);
    expect(created[0].code).not.toBe(created[1].code);
  });

  it("searches by code, name, and port code", async () => {
    const destination = await createDestination(app, adminToken, {
      name: "Searchable Harbor",
      country: "MY",
      portCode: "MYPKG",
    });
    destinationIds.push(destination.id);
    for (const q of [destination.code, "searchable", "mypkg"]) {
      const response = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .query({ q, status: "active" })
        .set("Authorization", `Bearer ${docToken}`);
      expect(response.status).toBe(200);
      expect(response.body.items.some((item: { id: string }) => item.id === destination.id)).toBe(true);
    }
  });

  it("preserves an omitted port code and rejects an incompatible country change", async () => {
    const portCode = uniquePort("TH");
    const created = await createDestination(app, adminToken, {
      name: "Partial",
      country: "TH",
      portCode,
      portName: "Original port",
    });
    destinationIds.push(created.id);
    const rejected = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Partial",
        country: "US",
        reason: "Change country only",
        version: created.version,
      });
    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe("Port code does not match country");
    const unchanged = await prisma.destination.findUniqueOrThrow({ where: { id: created.id } });
    expect(unchanged).toMatchObject({
      name: "Partial",
      country: "TH",
      portCode,
      portName: "Original port",
      version: created.version,
    });
    const preserved = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({
        name: "Partial renamed",
        country: "TH",
        reason: "Rename without sending the port",
        version: created.version,
      });
    expect(preserved.status).toBe(200);
    expect(preserved.body).toMatchObject({
      name: "Partial renamed",
      country: "TH",
      portCode,
      portName: "Original port",
    });
    const removed = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Partial renamed",
        country: "US",
        portCode: null,
        reason: "Remove the port and change country",
        version: preserved.body.version,
      });
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({ country: "US", portCode: null, portName: "Original port" });
    const replaced = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Partial renamed",
        country: "SG",
        portCode: uniquePort("SG"),
        portName: "Singapore port",
        reason: "Set a matching port",
        version: removed.body.version,
      });
    expect(replaced.status).toBe(200);
    expect(replaced.body.country).toBe("SG");
    expect(replaced.body.portCode).toMatch(/^SG[A-Z0-9]{3}$/);
  });

  it("rejects one of two concurrent duplicate port submissions", async () => {
    const portCode = uniquePort("JP");
    const responses = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/destinations")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: "Concurrent port A", country: "JP", portCode }),
      request(app.getHttpServer())
        .post("/api/v1/destinations")
        .set("Authorization", `Bearer ${csToken}`)
        .send({ name: "Concurrent port B", country: "JP", portCode: portCode.toLowerCase() }),
    ]);
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 409]);
    const saved = responses.find((response) => response.status === 200);
    expect(saved?.body.portCode).toBe(portCode);
    if (saved) {
      destinationIds.push(saved.body.id as string);
    }
    expect(await prisma.destination.count({ where: { portCode } })).toBe(1);
    expect(responses.find((response) => response.status === 409)?.body.message).toBe(
      "Port code already exists",
    );
  });

  it("records every field change with the actor and timestamp", async () => {
    const created = await createDestination(app, csToken, {
      name: "History start",
      country: "KR",
      portCode: uniquePort("KR"),
      portName: "Old port",
    });
    destinationIds.push(created.id);
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "History renamed",
        country: "KR",
        portName: "New port",
        reason: "Correct the name and port name",
        version: created.version,
      });
    expect(renamed.status).toBe(200);
    const moved = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "History renamed",
        country: "VN",
        portCode: uniquePort("VN"),
        reason: "Move the port",
        version: renamed.body.version,
      });
    expect(moved.status).toBe(200);
    const reserved = new Set(
      (await prisma.destinationCodeReservation.findMany({ select: { numericValue: true } })).map(
        (row) => row.numericValue,
      ),
    );
    let replacement = numeric(created.code) + 1;
    while (reserved.has(replacement)) {
      replacement += 1;
    }
    const coded = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${created.id}/code`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({
        code: format(replacement),
        reason: "Renumber for history",
        version: moved.body.version,
      });
    expect(coded.status).toBe(200);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Close for history", version: coded.body.version, confirm: true });
    expect(inactive.status).toBe(200);
    const history = await request(app.getHttpServer())
      .get(`/api/v1/destinations/${created.id}/history`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(history.status).toBe(200);
    const items = history.body.items as Array<{
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
    expect(items.map((item) => item.fieldName).sort()).toEqual([
      "code",
      "country",
      "name",
      "portCode",
      "portName",
      "status",
    ]);
    const nameChange = items.find((item) => item.fieldName === "name");
    expect(nameChange).toMatchObject({
      previousValue: "History start",
      newValue: "History renamed",
      actorUserId: adminId,
      reason: "Correct the name and port name",
    });
    expect(items.find((item) => item.fieldName === "status")).toMatchObject({
      previousValue: "active",
      newValue: "inactive",
      actorUserId: csUserId,
      reason: "Close for history",
    });
    expect(items.find((item) => item.fieldName === "code")?.actorUserId).toBe(superUserId);
    for (const item of items) {
      const timestamp = new Date(item.createdAt).getTime();
      expect(Number.isNaN(timestamp)).toBe(false);
      expect(Math.abs(Date.now() - timestamp)).toBeLessThan(60_000);
    }
    const missingReason = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${created.id}/code`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: coded.body.code, version: inactive.body.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
  });

  it("rejects history updates and deletes in PostgreSQL", async () => {
    const created = await createDestination(app, adminToken, { name: "Trigger", country: "ID" });
    destinationIds.push(created.id);
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Trigger renamed",
        country: "ID",
        reason: "Create a history row",
        version: created.version,
      });
    expect(renamed.status).toBe(200);
    const row = await prisma.destinationFieldChange.findFirstOrThrow({
      where: { destinationId: created.id, fieldName: "name" },
    });
    const owner = await ownerDb();
    await expect(
      owner.$executeRaw`UPDATE destination_field_changes SET reason = 'rewritten' WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.$executeRaw`DELETE FROM destination_field_changes WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    const stored = await prisma.destinationFieldChange.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.reason).toBe("Create a history row");
    expect(stored.newValue).toBe("Trigger renamed");
  });

  it("stops creation when the destination code sequence is exhausted", async () => {
    const current = await prisma.$queryRaw<Array<{ last_value: number; is_called: boolean }>>`
      SELECT last_value, is_called FROM destination_code_seq
    `;
    const lastValue = Number(current[0]?.last_value);
    const isCalled = Boolean(current[0]?.is_called);
    try {
      await setDestinationSequence(999999, true);
      const response = await request(app.getHttpServer())
        .post("/api/v1/destinations")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: "Exhausted", country: "BN" });
      expect(response.status).toBe(409);
      expect(response.body.message).toBe("Destination codes are exhausted");
      expect(response.body.codeCapacityWarning).toBeUndefined();
    } finally {
      await setDestinationSequence(lastValue, isCalled);
    }
  });

  it("counts a reference created before inactivation and rejects one created after", async () => {
    const first = await createDestination(app, adminToken, { name: "Order reference", country: "PH" });
    destinationIds.push(first.id);
    const reference = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${first.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ status: "active" });
    expect(reference.status).toBe(200);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${first.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Reference won", version: first.version, confirm: true });
    expect(inactive.status).toBe(200);
    expect(inactive.body.monthlyPoolCount).toBe(1);
    const pools = await prisma.monthlyPoolReference.count({ where: { destinationId: first.id } });
    expect(pools).toBe(1);

    const second = await createDestination(app, adminToken, { name: "Order inactive", country: "PH" });
    destinationIds.push(second.id);
    const closed = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${second.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Inactivation won", version: second.version, confirm: true });
    expect(closed.status).toBe(200);
    expect(closed.body.monthlyPoolCount).toBe(0);
    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/destinations/${second.id}/monthly-pool-references`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ status: "active" });
    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe("Destination is inactive");
    expect(await prisma.monthlyPoolReference.count({ where: { destinationId: second.id } })).toBe(0);
  });

  it("serializes concurrent reference creation and inactivation", async () => {
    const outcomes = new Set<string>();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const destination = await createDestination(app, adminToken, {
        name: `Race ${attempt}`,
        country: "MM",
      });
      destinationIds.push(destination.id);
      const [inactive, reference] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/destinations/${destination.id}/inactivate`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ reason: "Race", version: destination.version, confirm: true }),
        request(app.getHttpServer())
          .post(`/api/v1/destinations/${destination.id}/monthly-pool-references`)
          .set("Authorization", `Bearer ${csToken}`)
          .send({ status: "inactive" }),
      ]);
      expect(inactive.status).toBe(200);
      expect(inactive.body.status).toBe("inactive");
      const stored = await prisma.monthlyPoolReference.findMany({
        where: { destinationId: destination.id },
      });
      expect(inactive.body.monthlyPoolCount).toBe(stored.length);
      if (reference.status === 200) {
        outcomes.add("reference-first");
        expect(stored.map((row) => row.id)).toContain(reference.body.id);
      } else {
        outcomes.add("inactivation-first");
        expect(reference.status).toBe(409);
        expect(reference.body.message).toBe("Destination is inactive");
        expect(stored).toHaveLength(0);
      }
      const row = await prisma.destination.findUniqueOrThrow({ where: { id: destination.id } });
      expect(row.status).toBe("inactive");
    }
    expect(outcomes.has("reference-first") || outcomes.has("inactivation-first")).toBe(true);
  });

  it("does not warn while more than 1,000 destination codes remain", async () => {
    expect(await availableCodes(prisma)).toBeGreaterThan(1000);
    const list = await request(app.getHttpServer())
      .get("/api/v1/destinations")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.codeCapacityWarning).toBeUndefined();
    const created = await createDestination(app, adminToken, { name: "Capacity open", country: "NZ" });
    destinationIds.push(created.id);
    expect(created).not.toHaveProperty("codeCapacityWarning");
  });

  it("does not warn when exactly 1,000 destination codes remain", async () => {
    const issued = await issuedForAvailable(prisma, 1000);
    await withSequence(prisma, issued, true, async () => {
      expect(await availableCodes(prisma)).toBe(1000);
      const list = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(list.status).toBe(200);
      expect(list.body.codeCapacityWarning).toBeUndefined();
      const superList = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${superToken}`);
      expect(superList.body.codeCapacityWarning).toBeUndefined();
    });
  });

  it("warns when a reserved future code leaves fewer than 1,000 numbers", async () => {
    const issued = await issuedForAvailable(prisma, 1000);
    const reserved = await freeCodeAbove(prisma, issued);
    await withSequence(prisma, issued, true, async () => {
      await prisma.destinationCodeReservation.create({
        data: { numericValue: reserved, source: "manual" },
      });
      try {
        expect(await availableCodes(prisma)).toBe(999);
        const list = await request(app.getHttpServer())
          .get("/api/v1/destinations")
          .set("Authorization", `Bearer ${adminToken}`);
        expect(list.body.codeCapacityWarning).toEqual({ remaining: 999 });
      } finally {
        await deleteDestinationCodeReservation(reserved);
      }
    });
  });

  it("warns administrators below 1,000 codes and hides the count from CS and DOC", async () => {
    const issued = await issuedForAvailable(prisma, 999);
    await withSequence(prisma, issued, true, async () => {
      const adminList = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(adminList.body.codeCapacityWarning).toEqual({ remaining: 999 });
      const superList = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${superToken}`);
      expect(superList.body.codeCapacityWarning).toEqual({ remaining: 999 });

      const csList = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${csToken}`);
      expect(csList.status).toBe(200);
      expect(csList.body.codeCapacityWarning).toBeUndefined();
      const docList = await request(app.getHttpServer())
        .get("/api/v1/destinations")
        .set("Authorization", `Bearer ${docToken}`);
      expect(docList.status).toBe(200);
      expect(docList.body.codeCapacityWarning).toBeUndefined();

      const csCreated = await createDestination(app, csToken, { name: "Capacity cs", country: "FJ" });
      destinationIds.push(csCreated.id);
      expect(csCreated).not.toHaveProperty("codeCapacityWarning");
      expect(csCreated.code).toMatch(/^DST-\d{6}$/);

      const adminCreated = await request(app.getHttpServer())
        .post("/api/v1/destinations")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: "Capacity admin", country: "FJ" });
      expect(adminCreated.status).toBe(200);
      destinationIds.push(adminCreated.body.id);
      expect(adminCreated.body.codeCapacityWarning).toEqual({ remaining: 997 });
    });
  });
});

function uniquePort(country: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let index = 0; index < 3; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${country}${suffix}`;
}

async function withSequence(
  prisma: PrismaService,
  lastValue: number,
  isCalled: boolean,
  run: () => Promise<void>,
): Promise<void> {
  const current = await prisma.$queryRaw<Array<{ last_value: number; is_called: boolean }>>`
    SELECT last_value, is_called FROM destination_code_seq
  `;
  const previous = Number(current[0]?.last_value);
  const previousCalled = Boolean(current[0]?.is_called);
  await setDestinationSequence(lastValue, isCalled);
  try {
    await run();
  } finally {
    await setDestinationSequence(previous, previousCalled);
  }
}

async function availableCodes(prisma: PrismaService): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ available: number }>>`
    WITH seq AS (
      SELECT CASE
        WHEN is_called THEN last_value
        ELSE last_value - 1
      END::int AS issued_through
      FROM destination_code_seq
    )
    SELECT GREATEST(
      0,
      999999 - seq.issued_through - (
        SELECT COUNT(*)::int
        FROM destination_code_reservations reserved
        WHERE reserved.numeric_value > seq.issued_through
          AND reserved.numeric_value <= 999999
      )
    )::int AS available
    FROM seq
  `;
  return Number(rows[0]?.available);
}

async function issuedForAvailable(prisma: PrismaService, target: number): Promise<number> {
  const rows = await prisma.destinationCodeReservation.findMany({
    where: { numericValue: { gt: 900000, lte: 999999 } },
    select: { numericValue: true },
  });
  const reserved = rows.map((row) => row.numericValue);
  for (let issued = 999998; issued >= 900000; issued -= 1) {
    const future = reserved.filter((value) => value > issued).length;
    if (999999 - issued - future === target) {
      return issued;
    }
  }
  throw new Error(`No sequence position leaves ${target} destination codes`);
}

async function freeCodeAbove(prisma: PrismaService, issued: number): Promise<number> {
  const rows = await prisma.destinationCodeReservation.findMany({
    where: { numericValue: { gt: issued, lte: 999999 } },
    select: { numericValue: true },
  });
  const taken = new Set(rows.map((row) => row.numericValue));
  for (let value = issued + 1; value <= 999999; value += 1) {
    if (!taken.has(value)) {
      return value;
    }
  }
  throw new Error("No unreserved future destination code");
}

function numeric(code: string): number {
  return Number(code.slice(4));
}

function format(value: number): string {
  return `DST-${String(value).padStart(6, "0")}`;
}

async function createDestination(
  app: NestExpressApplication,
  token: string,
  body: { name: string; country: string; portCode?: string; portName?: string },
): Promise<{ id: string; code: string; version: number; country: string; portCode: string | null; portName: string | null; name: string }> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/destinations")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
  expect(response.status).toBe(200);
  return response.body;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(
  prisma: PrismaService,
  label: string,
  roleCode: string,
  password: string,
): Promise<{ id: string; email: string }> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `dest-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      roleId: role.id,
      status: "active",
    },
  });
  return { id: user.id, email };
}
