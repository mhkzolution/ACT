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

describe("vessels", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "vessel-password-value";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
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
    await deleteMasterFixtures({ vessels: vesselIds, carriers: carrierIds });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("requires a vessel code, name, and carrier", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const missingCode = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Pacific", carrierId: carrier.id });
    expect(missingCode.status).toBe(400);
    expect(missingCode.body.message).toBe("Vessel code must be 1 to 32 letters, digits, or hyphens");
    const missingName = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "   ", carrierId: carrier.id });
    expect(missingName.status).toBe(400);
    expect(missingName.body.message).toBe("Vessel name is required");
    const missingCarrier = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "Pacific" });
    expect(missingCarrier.status).toBe(400);
    expect(missingCarrier.body.message).toBe("Carrier is required");
  });

  it("rejects a missing carrier and an inactive carrier", async () => {
    const missing = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        code: uniqueCode(),
        name: "No carrier",
        carrierId: "20000000-0000-4000-8000-000000000099",
      });
    expect(missing.status).toBe(404);
    expect(missing.body.message).toBe("Carrier not found");
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${carrier.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: carrier.version, confirm: true });
    expect(inactive.status).toBe(200);
    const rejected = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "Too late", carrierId: carrier.id });
    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe("Carrier is inactive");
  });

  it("trims and uppercases the code and rejects a duplicate inactive code", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const code = uniqueCode();
    const created = await createVessel(app, adminToken, {
      code: ` ${code.toLowerCase()} `,
      name: "Pacific Star",
      carrierId: carrier.id,
    });
    vesselIds.push(created.id);
    expect(created.code).toBe(code);
    expect(created.carrier.id).toBe(carrier.id);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: code.toLowerCase(), name: "Another", carrierId: carrier.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Vessel code already exists");
  });

  it("accepts one of two concurrent duplicate submissions", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const code = uniqueCode();
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/vessels")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ code, name: "Race A", carrierId: carrier.id }),
      request(app.getHttpServer())
        .post("/api/v1/vessels")
        .set("Authorization", `Bearer ${csToken}`)
        .send({ code: ` ${code.toLowerCase()} `, name: "Race B", carrierId: carrier.id }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = first.status === 200 ? first : second;
    vesselIds.push(winner.body.id);
    expect(winner.body.code).toBe(code);
    expect(await prisma.vessel.count({ where: { code } })).toBe(1);
  });

  it("keeps one carrier on many vessels and does not cascade status", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const first = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "First",
      carrierId: carrier.id,
    });
    const second = await createVessel(app, csToken, {
      code: uniqueCode(),
      name: "Second",
      carrierId: carrier.id,
    });
    vesselIds.push(first.id, second.id);
    expect(first.carrier.id).toBe(carrier.id);
    expect(second.carrier.id).toBe(carrier.id);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${carrier.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Pause carrier", version: carrier.version, confirm: true });
    expect(inactive.status).toBe(200);
    expect(inactive.body.vesselCount).toBe(2);
    const storedFirst = await prisma.vessel.findUniqueOrThrow({ where: { id: first.id } });
    const storedSecond = await prisma.vessel.findUniqueOrThrow({ where: { id: second.id } });
    expect(storedFirst.status).toBe("active");
    expect(storedSecond.status).toBe("active");
    expect(storedFirst.carrierId).toBe(carrier.id);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/vessels/${first.id}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.carrier).toMatchObject({ id: carrier.id, status: "inactive" });
    const reactivated = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${carrier.id}/reactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Resume carrier", version: inactive.body.version });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body).not.toHaveProperty("vesselCount");
    const after = await prisma.vessel.findUniqueOrThrow({ where: { id: first.id } });
    expect(after.status).toBe("active");
    expect(after.name).toBe("First");
  });

  it("counts active and inactive vessels and serializes creation against inactivation", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const active = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Still active",
      carrierId: carrier.id,
    });
    const paused = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Paused",
      carrierId: carrier.id,
    });
    vesselIds.push(active.id, paused.id);
    const vesselInactive = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${paused.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Layup", version: paused.version, confirm: true });
    expect(vesselInactive.status).toBe(200);
    expect(vesselInactive.body.voyageCount).toBe(0);
    const preview = await request(app.getHttpServer())
      .get(`/api/v1/carriers/${carrier.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${csToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ vesselCount: 2 });
    const denied = await request(app.getHttpServer())
      .get(`/api/v1/carriers/${carrier.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(denied.status).toBe(403);
    const closed = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${carrier.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Count both", version: carrier.version, confirm: true });
    expect(closed.body.vesselCount).toBe(2);
    expect(await prisma.vessel.count({ where: { carrierId: carrier.id } })).toBe(2);

    const outcomes = new Set<string>();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const racing = await createCarrier(app, adminToken);
      carrierIds.push(racing.id);
      const [inactiveCarrier, createdVessel] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/carriers/${racing.id}/inactivate`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ reason: "Race", version: racing.version, confirm: true }),
        request(app.getHttpServer())
          .post("/api/v1/vessels")
          .set("Authorization", `Bearer ${csToken}`)
          .send({ code: uniqueCode(), name: `Race ${attempt}`, carrierId: racing.id }),
      ]);
      expect(inactiveCarrier.status).toBe(200);
      const stored = await prisma.vessel.findMany({ where: { carrierId: racing.id } });
      for (const row of stored) {
        vesselIds.push(row.id);
      }
      expect(inactiveCarrier.body.vesselCount).toBe(stored.length);
      if (createdVessel.status === 200) {
        outcomes.add("vessel-first");
        expect(stored.map((row) => row.id)).toContain(createdVessel.body.id);
        expect(createdVessel.body.status).toBe("active");
      } else {
        outcomes.add("inactivation-first");
        expect(createdVessel.status).toBe(409);
        expect(createdVessel.body.message).toBe("Carrier is inactive");
        expect(stored).toHaveLength(0);
      }
      expect(stored.every((row) => row.status === "active" || stored.length === 0)).toBe(true);
    }
    expect(outcomes.has("vessel-first") || outcomes.has("inactivation-first")).toBe(true);
  });

  it("edits the code and name, and rejects a carrier change", async () => {
    const carrier = await createCarrier(app, adminToken);
    const other = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id, other.id);
    const created = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Original",
      carrierId: carrier.id,
    });
    vesselIds.push(created.id);
    const before = Date.now();
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ name: "Renamed", reason: "Correct the name", version: created.version });
    expect(renamed.status).toBe(200);
    expect(renamed.body.code).toBe(created.code);
    expect(renamed.body.name).toBe("Renamed");
    const nextCode = uniqueCode();
    const recoded = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        code: ` ${nextCode.toLowerCase()} `,
        name: "Renamed",
        reason: "Correct the code",
        version: renamed.body.version,
      });
    expect(recoded.status).toBe(200);
    expect(recoded.body.code).toBe(nextCode);
    const moved = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Renamed",
        carrierId: other.id,
        reason: "Move",
        version: recoded.body.version,
      });
    expect(moved.status).toBe(400);
    expect(moved.body.message).toBe("Carrier cannot be changed");
    const stored = await prisma.vessel.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.carrierId).toBe(carrier.id);
    const rows = await prisma.vesselFieldChange.findMany({ where: { vesselId: created.id } });
    const byField = new Map(rows.map((row) => [row.fieldName, row]));
    expect(byField.get("name")).toMatchObject({
      previousValue: "Original",
      newValue: "Renamed",
      actorUserId: csUserId,
      reason: "Correct the name",
    });
    expect(byField.get("code")).toMatchObject({
      previousValue: created.code,
      newValue: nextCode,
      actorUserId: adminId,
      reason: "Correct the code",
    });
    for (const row of rows) {
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    }
    const missingReason = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Again", version: recoded.body.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
  });

  it("enforces view, update, and history permissions for all four roles", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const created = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Guarded",
      carrierId: carrier.id,
    });
    vesselIds.push(created.id);
    const roles = [
      { token: superToken, update: 200, history: 200 },
      { token: adminToken, update: 200, history: 200 },
      { token: csToken, update: 200, history: 403 },
      { token: docToken, update: 403, history: 403 },
    ];
    for (const role of roles) {
      const viewed = await request(app.getHttpServer())
        .get(`/api/v1/vessels/${created.id}`)
        .set("Authorization", `Bearer ${role.token}`);
      expect(viewed.status).toBe(200);
      const listed = await request(app.getHttpServer())
        .get("/api/v1/vessels")
        .set("Authorization", `Bearer ${role.token}`);
      expect(listed.status).toBe(200);
      const history = await request(app.getHttpServer())
        .get(`/api/v1/vessels/${created.id}/history`)
        .set("Authorization", `Bearer ${role.token}`);
      expect(history.status).toBe(role.history);
      if (role.history === 403) {
        expect(history.body).toEqual(FORBIDDEN);
      }
    }
    const docCreate = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${docToken}`)
      .send({ code: uniqueCode(), name: "Denied", carrierId: carrier.id });
    expect(docCreate.status).toBe(403);
    const docUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ name: "Denied", reason: "No", version: created.version });
    expect(docUpdate.status).toBe(403);
    const docInactive = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ reason: "No", version: created.version, confirm: true });
    expect(docInactive.status).toBe(403);
    const anonymous = await request(app.getHttpServer()).get("/api/v1/vessels");
    expect(anonymous.status).toBe(401);
  });

  it("requires a reason to inactivate and reactivate, and counts zero voyages when none exist", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const created = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Status",
      carrierId: carrier.id,
    });
    vesselIds.push(created.id);
    const missingConfirm = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version });
    expect(missingConfirm.status).toBe(400);
    expect(missingConfirm.body.message).toBe("Confirmation is required");
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    expect(inactive.body.status).toBe("inactive");
    expect(inactive.body.voyageCount).toBe(0);
    expect(inactive.body.carrier.id).toBe(carrier.id);
    const missingReason = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: inactive.body.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
    const active = await request(app.getHttpServer())
      .post(`/api/v1/vessels/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Start", version: inactive.body.version });
    expect(active.status).toBe(200);
    expect(active.body.status).toBe("active");
    const voyages = await prisma.$queryRaw<Array<{ name: string | null }>>`
      SELECT to_regclass('public.voyages')::text AS name
    `;
    expect(voyages[0]?.name).toBe("voyages");
    expect(active.body).not.toHaveProperty("voyageCount");
    const history = await prisma.vesselFieldChange.findFirstOrThrow({
      where: { vesselId: created.id, fieldName: "status" },
    });
    expect(history).toMatchObject({
      previousValue: "active",
      newValue: "inactive",
      actorUserId: csUserId,
      reason: "Stop",
    });
  });

  it("rejects history updates and deletes in PostgreSQL", async () => {
    const carrier = await createCarrier(app, adminToken);
    carrierIds.push(carrier.id);
    const created = await createVessel(app, adminToken, {
      code: uniqueCode(),
      name: "Trigger",
      carrierId: carrier.id,
    });
    vesselIds.push(created.id);
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Trigger renamed", reason: "Create a history row", version: created.version });
    expect(renamed.status).toBe(200);
    const row = await prisma.vesselFieldChange.findFirstOrThrow({
      where: { vesselId: created.id, fieldName: "name" },
    });
    const owner = await ownerDb();
    await expect(
      owner.$executeRaw`UPDATE vessel_field_changes SET reason = 'rewritten' WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.$executeRaw`DELETE FROM vessel_field_changes WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    const stored = await prisma.vesselFieldChange.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.reason).toBe("Create a history row");
  });
});

function uniqueCode(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let index = 0; index < 6; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `VS-${suffix}`;
}

async function createCarrier(
  app: NestExpressApplication,
  token: string,
): Promise<{ id: string; version: number }> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode(), name: "Vessel carrier" });
  expect(response.status).toBe(200);
  return response.body;
}

async function createVessel(
  app: NestExpressApplication,
  token: string,
  body: { code: string; name: string; carrierId: string },
): Promise<{
  id: string;
  code: string;
  name: string;
  version: number;
  status: string;
  carrier: { id: string; status: string };
}> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/vessels")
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
  const email = `vessel-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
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
