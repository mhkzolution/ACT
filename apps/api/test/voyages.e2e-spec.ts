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
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };

describe("voyages", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "voyage-password-value";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  let adminToken = "";
  let csToken = "";
  let docToken = "";
  let superToken = "";
  let adminId = "";
  let csUserId = "";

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
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
    superToken = await login(app, superAdmin.email, password);
  });

  afterAll(async () => {
    await deleteMasterFixtures({ voyages: voyageIds, vessels: vesselIds, carriers: carrierIds });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("normalizes the voyage number and rejects an invalid one", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const missing = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ vesselId: vessel.id });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe("Voyage number must be 1 to 16 letters or digits");
    const blank = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "   ", vesselId: vessel.id });
    expect(blank.status).toBe(400);
    const tooLong = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "A".repeat(17), vesselId: vessel.id });
    expect(tooLong.status).toBe(400);
    const punctuated = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "AB-1", vesselId: vessel.id });
    expect(punctuated.status).toBe(400);
    const spaced = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "01 2W", vesselId: vessel.id });
    expect(spaced.status).toBe(400);
    const one = await createVoyage(app, adminToken, { voyageNumber: " a ", vesselId: vessel.id });
    const sixteen = await createVoyage(app, adminToken, {
      voyageNumber: ` ${"b".repeat(16)} `,
      vesselId: vessel.id,
    });
    voyageIds.push(one.id, sixteen.id);
    expect(one.voyageNumber).toBe("A");
    expect(sixteen.voyageNumber).toBe("B".repeat(16));
    expect(one.etd).toBeNull();
  });

  it("keeps a number unique on one vessel, including an inactive voyage, and allows it on another", async () => {
    const first = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const second = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const created = await createVoyage(app, adminToken, { voyageNumber: " 012w ", vesselId: first.id });
    voyageIds.push(created.id);
    expect(created.voyageNumber).toBe("012W");
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "012w", vesselId: first.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Voyage number already exists");
    const other = await createVoyage(app, csToken, { voyageNumber: "012W", vesselId: second.id });
    voyageIds.push(other.id);
    expect(other.voyageNumber).toBe("012W");
    expect(other.vessel.id).toBe(second.id);
  });

  it("accepts one of two concurrent duplicate submissions on the same vessel", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/voyages")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ voyageNumber: "88E", vesselId: vessel.id }),
      request(app.getHttpServer())
        .post("/api/v1/voyages")
        .set("Authorization", `Bearer ${csToken}`)
        .send({ voyageNumber: " 88e ", vesselId: vessel.id }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const winner = first.status === 200 ? first : second;
    voyageIds.push(winner.body.id);
    expect(await prisma.voyage.count({ where: { vesselId: vessel.id, voyageNumber: "88E" } })).toBe(1);
  });

  it("rejects a missing, unknown, inactive, or inactive-carrier vessel", async () => {
    const missing = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "1A" });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe("Vessel is required");
    const unknown = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "1A", vesselId: "20000000-0000-4000-8000-000000000099" });
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe("Vessel not found");
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const closed = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${vessel.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Layup", version: vessel.version, confirm: true });
    expect(closed.status).toBe(200);
    const rejectedVessel = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "1B", vesselId: vessel.id });
    expect(rejectedVessel.status).toBe(409);
    expect(rejectedVessel.body.message).toBe("Vessel is inactive");
    const pausedCarrier = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const carrierClosed = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${pausedCarrier.carrierId}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Pause", version: 1, confirm: true });
    expect(carrierClosed.status).toBe(200);
    const rejectedCarrier = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "1C", vesselId: pausedCarrier.id });
    expect(rejectedCarrier.status).toBe(409);
    expect(rejectedCarrier.body.message).toBe("Carrier is inactive");
  });

  it("keeps the vessel fixed and does not cascade parent status", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const other = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const first = await createVoyage(app, adminToken, { voyageNumber: "21N", vesselId: vessel.id });
    const second = await createVoyage(app, csToken, { voyageNumber: "22N", vesselId: vessel.id });
    voyageIds.push(first.id, second.id);
    const moved = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${first.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ vesselId: other.id, reason: "Move", version: first.version });
    expect(moved.status).toBe(400);
    expect(moved.body.message).toBe("Vessel cannot be changed");
    expect((await prisma.voyage.findUniqueOrThrow({ where: { id: first.id } })).vesselId).toBe(vessel.id);
    const carrierStored = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${first.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ carrierId: vessel.carrierId, reason: "Store carrier", version: first.version });
    expect(carrierStored.status).toBe(400);
    const vesselInactive = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${vessel.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Layup", version: vessel.version, confirm: true });
    expect(vesselInactive.body.voyageCount).toBe(2);
    const stored = await prisma.voyage.findMany({ where: { vesselId: vessel.id } });
    expect(stored.every((row) => row.status === "active")).toBe(true);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/voyages/${first.id}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.vessel.status).toBe("inactive");
    expect(detail.body).not.toHaveProperty("carrierId");
    const carrierClosed = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${vessel.carrierId}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Pause carrier", version: 1, confirm: true });
    expect(carrierClosed.status).toBe(200);
    expect((await prisma.voyage.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("active");
    const carrierReopened = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${vessel.carrierId}/reactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Resume", version: carrierClosed.body.version });
    expect(carrierReopened.status).toBe(200);
    expect((await prisma.voyage.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("active");
    expect((await prisma.voyage.findUniqueOrThrow({ where: { id: first.id } })).vesselId).toBe(vessel.id);
  });

  it("stores ETD in UTC, preserves an omission, and clears it while no allocation exists", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const created = await createVoyage(app, adminToken, {
      voyageNumber: "30E",
      vesselId: vessel.id,
      etd: "2026-12-01T02:30:00.000Z",
    });
    voyageIds.push(created.id);
    expect(created.etd).toBe("2026-12-01T02:30:00.000Z");
    const before = Date.now();
    const kept = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ voyageNumber: "31E", reason: "Rename", version: created.version });
    expect(kept.status).toBe(200);
    expect(kept.body.etd).toBe("2026-12-01T02:30:00.000Z");
    const changed = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        etd: "2026-12-02T02:30:00.000Z",
        reason: "Revise ETD",
        version: kept.body.version,
      });
    expect(changed.status).toBe(200);
    expect(changed.body.etd).toBe("2026-12-02T02:30:00.000Z");
    expect(await prisma.allocation.count({ where: { voyageId: created.id } })).toBe(0);
    const cleared = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ etd: null, reason: "Clear ETD", version: changed.body.version });
    expect(cleared.status).toBe(200);
    expect(cleared.body.etd).toBeNull();
    const rows = await prisma.voyageFieldChange.findMany({ where: { voyageId: created.id } });
    const clearedEtd = rows.find((row) => row.fieldName === "etd" && row.newValue === null);
    expect(clearedEtd).toMatchObject({
      previousValue: "2026-12-02T02:30:00.000Z",
      actorUserId: adminId,
      reason: "Clear ETD",
    });
    expect(rows.find((row) => row.fieldName === "voyageNumber")?.actorUserId).toBe(csUserId);
    for (const row of rows) {
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    }
    const missingReason = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ voyageNumber: "32E", version: cleared.body.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
  });

  it("counts active and inactive voyages and serializes creation against vessel inactivation", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const active = await createVoyage(app, adminToken, { voyageNumber: "40A", vesselId: vessel.id });
    const paused = await createVoyage(app, adminToken, { voyageNumber: "40B", vesselId: vessel.id });
    voyageIds.push(active.id, paused.id);
    const voyageInactive = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${paused.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Pause", version: paused.version, confirm: true });
    expect(voyageInactive.status).toBe(200);
    const preview = await request(app.getHttpServer())
      .get(`/api/v1/vessels/${vessel.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ voyageCount: 2 });
    const denied = await request(app.getHttpServer())
      .get(`/api/v1/vessels/${vessel.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(denied.status).toBe(403);
    const closed = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${vessel.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Count both", version: vessel.version, confirm: true });
    expect(closed.body.voyageCount).toBe(2);
    expect(await prisma.voyage.count({ where: { vesselId: vessel.id, status: "active" } })).toBe(1);
    expect(await prisma.voyage.count({ where: { vesselId: vessel.id, status: "inactive" } })).toBe(1);

    const outcomes = new Set<string>();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const racing = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
      const [inactiveVessel, createdVoyage] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/vessels/${racing.id}/inactivate`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ reason: "Race", version: racing.version, confirm: true }),
        request(app.getHttpServer())
          .post("/api/v1/voyages")
          .set("Authorization", `Bearer ${csToken}`)
          .send({ voyageNumber: `9${attempt}`, vesselId: racing.id }),
      ]);
      expect(inactiveVessel.status).toBe(200);
      const stored = await prisma.voyage.findMany({ where: { vesselId: racing.id } });
      for (const row of stored) voyageIds.push(row.id);
      expect(inactiveVessel.body.voyageCount).toBe(stored.length);
      if (createdVoyage.status === 200) {
        outcomes.add("voyage-first");
        expect(stored.map((row) => row.id)).toContain(createdVoyage.body.id);
      } else {
        outcomes.add("inactivation-first");
        expect(createdVoyage.status).toBe(409);
        expect(createdVoyage.body.message).toBe("Vessel is inactive");
        expect(stored).toHaveLength(0);
      }
    }
    expect(outcomes.has("voyage-first") || outcomes.has("inactivation-first")).toBe(true);
  });

  it("enforces view, update, and history permissions for all four roles", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const created = await createVoyage(app, adminToken, { voyageNumber: "50P", vesselId: vessel.id });
    voyageIds.push(created.id);
    for (const role of [
      { token: superToken, history: 200 },
      { token: adminToken, history: 200 },
      { token: csToken, history: 403 },
      { token: docToken, history: 403 },
    ]) {
      expect((await request(app.getHttpServer()).get(`/api/v1/voyages/${created.id}`).set("Authorization", `Bearer ${role.token}`)).status).toBe(200);
      expect((await request(app.getHttpServer()).get("/api/v1/voyages").set("Authorization", `Bearer ${role.token}`)).status).toBe(200);
      const history = await request(app.getHttpServer())
        .get(`/api/v1/voyages/${created.id}/history`)
        .set("Authorization", `Bearer ${role.token}`);
      expect(history.status).toBe(role.history);
      if (role.history === 403) expect(history.body).toEqual(FORBIDDEN);
    }
    expect((await request(app.getHttpServer()).post("/api/v1/voyages").set("Authorization", `Bearer ${docToken}`).send({ voyageNumber: "50Q", vesselId: vessel.id })).status).toBe(403);
    expect((await request(app.getHttpServer()).patch(`/api/v1/voyages/${created.id}`).set("Authorization", `Bearer ${docToken}`).send({ voyageNumber: "50R", reason: "No", version: created.version })).status).toBe(403);
    expect((await request(app.getHttpServer()).post(`/api/v1/voyages/${created.id}/inactivate`).set("Authorization", `Bearer ${docToken}`).send({ reason: "No", version: created.version, confirm: true })).status).toBe(403);
    const superEdit = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${created.id}`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ voyageNumber: "50S", reason: "Super", version: created.version });
    expect(superEdit.status).toBe(200);
    expect((await request(app.getHttpServer()).get("/api/v1/voyages")).status).toBe(401);
  });

  it("requires a reason and one confirmation, and rejects history mutation", async () => {
    const vessel = await createReadyVessel(app, adminToken, carrierIds, vesselIds);
    const created = await createVoyage(app, adminToken, { voyageNumber: "60S", vesselId: vessel.id });
    voyageIds.push(created.id);
    const missingConfirm = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version });
    expect(missingConfirm.status).toBe(400);
    expect(missingConfirm.body.message).toBe("Confirmation is required");
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    expect(inactive.body).not.toHaveProperty("bookingCount");
    const missingReason = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: inactive.body.version });
    expect(missingReason.status).toBe(400);
    const active = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Start", version: inactive.body.version });
    expect(active.status).toBe(200);
    expect(active.body.vessel.id).toBe(vessel.id);
    const row = await prisma.voyageFieldChange.findFirstOrThrow({
      where: { voyageId: created.id, fieldName: "status", newValue: "inactive" },
    });
    expect(row).toMatchObject({ previousValue: "active", actorUserId: csUserId, reason: "Stop" });
    const owner = await ownerDb();
    await expect(
      owner.$executeRaw`UPDATE voyage_field_changes SET reason = 'rewritten' WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.$executeRaw`DELETE FROM voyage_field_changes WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    expect((await prisma.voyageFieldChange.findUniqueOrThrow({ where: { id: row.id } })).reason).toBe("Stop");
  });
});

function uniqueCode(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let index = 0; index < 6; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `VY-${suffix}`;
}

async function createReadyVessel(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
): Promise<{ id: string; version: number; carrierId: string }> {
  const carrier = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode(), name: "Voyage carrier" });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer())
    .post("/api/v1/vessels")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode(), name: "Voyage vessel", carrierId: carrier.body.id });
  expect(vessel.status).toBe(200);
  vesselIds.push(vessel.body.id);
  return { id: vessel.body.id, version: vessel.body.version, carrierId: carrier.body.id };
}

async function createVoyage(
  app: NestExpressApplication,
  token: string,
  body: { voyageNumber: string; vesselId: string; etd?: string },
): Promise<{
  id: string;
  voyageNumber: string;
  etd: string | null;
  version: number;
  vessel: { id: string };
}> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/voyages")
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
  const email = `voyage-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
