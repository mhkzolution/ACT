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

describe("carriers", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "carrier-password-value";
  const emails: string[] = [];
  const carrierIds: string[] = [];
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
    await deleteMasterFixtures({ carriers: carrierIds });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await redis.quit();
    await app.close();
  });

  it("requires a carrier code and name", async () => {
    const missingCode = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Maersk" });
    expect(missingCode.status).toBe(400);
    expect(missingCode.body.message).toBe("Carrier code must be 1 to 32 letters, digits, or hyphens");
    const missingName = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "   " });
    expect(missingName.status).toBe(400);
    expect(missingName.body.message).toBe("Carrier name is required");
  });

  it("trims and uppercases the code and rejects a duplicate inactive code", async () => {
    const code = uniqueCode();
    const created = await createCarrier(app, adminToken, { code: ` ${code.toLowerCase()} `, name: "Ocean Line" });
    carrierIds.push(created.id);
    expect(created.code).toBe(code);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: code.toLowerCase(), name: "Another Ocean" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe("Carrier code already exists");
  });

  it("accepts one of two concurrent duplicate submissions", async () => {
    const code = uniqueCode();
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/carriers")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ code, name: "Race A" }),
      request(app.getHttpServer())
        .post("/api/v1/carriers")
        .set("Authorization", `Bearer ${csToken}`)
        .send({ code: ` ${code.toLowerCase()} `, name: "Race B" }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = first.status === 200 ? first : second;
    carrierIds.push(winner.body.id);
    expect(winner.body.code).toBe(code);
    const stored = await prisma.carrier.count({ where: { code } });
    expect(stored).toBe(1);
  });

  it("stores optional fields and validates SCAC, email, and phone", async () => {
    const created = await createCarrier(app, adminToken, {
      code: uniqueCode(),
      name: "Validated",
      scac: " ab12 ",
      email: "  ops@act.local ",
      phone: " +66 2-123 ",
      contactName: "  Ada ",
      address: "  Bangkok ",
    });
    carrierIds.push(created.id);
    expect(created.scac).toBe("AB12");
    expect(created.email).toBe("ops@act.local");
    expect(created.phone).toBe("+66 2-123");
    expect(created.contactName).toBe("Ada");
    expect(created.address).toBe("Bangkok");
    const badScac = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "Bad SCAC", scac: "ABC" });
    expect(badScac.status).toBe(400);
    expect(badScac.body.message).toBe("SCAC must be four letters or digits");
    const badEmail = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "Bad email", email: "not-an-email" });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.message).toBe("Email format is invalid");
  });

  it("preserves an omitted field and clears an explicit null", async () => {
    const created = await createCarrier(app, adminToken, {
      code: uniqueCode(),
      name: "Partial",
      scac: "ZZ99",
      email: "keep@act.local",
    });
    carrierIds.push(created.id);
    const preserved = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Partial renamed", reason: "Rename", version: created.version });
    expect(preserved.status).toBe(200);
    expect(preserved.body.scac).toBe("ZZ99");
    expect(preserved.body.email).toBe("keep@act.local");
    expect(preserved.body.version).toBe(created.version + 1);
    const cleared = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Partial renamed", scac: null, reason: "Remove SCAC", version: preserved.body.version });
    expect(cleared.status).toBe(200);
    expect(cleared.body.scac).toBeNull();
    expect(cleared.body.email).toBe("keep@act.local");
  });

  it("rejects a carrier code change after creation", async () => {
    const created = await createCarrier(app, adminToken, { code: uniqueCode(), name: "Fixed code" });
    carrierIds.push(created.id);
    const changed = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: uniqueCode(), name: "Fixed code", reason: "Change code", version: created.version });
    expect(changed.status).toBe(400);
    expect(changed.body.message).toBe("Carrier code cannot be changed");
    const stored = await prisma.carrier.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.code).toBe(created.code);
    expect(stored.version).toBe(1);
  });

  it("enforces view, update, status, and history permissions for all four roles", async () => {
    const created = await createCarrier(app, csToken, { code: uniqueCode(), name: "Shared" });
    carrierIds.push(created.id);
    for (const token of [adminToken, csToken, docToken, superToken]) {
      const viewed = await request(app.getHttpServer())
        .get(`/api/v1/carriers/${created.id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(viewed.status).toBe(200);
    }
    const docCreate = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${docToken}`)
      .send({ code: uniqueCode(), name: "Denied" });
    expect(docCreate.status).toBe(403);
    expect(docCreate.body).toEqual(FORBIDDEN);
    const docUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ name: "Denied", reason: "No", version: created.version });
    expect(docUpdate.status).toBe(403);
    const docInactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ reason: "No", version: created.version, confirm: true });
    expect(docInactive.status).toBe(403);
    const csInactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "CS stop", version: created.version, confirm: true });
    expect(csInactive.status).toBe(200);
    expect(csInactive.body.status).toBe("inactive");
    const docReactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ reason: "No", version: csInactive.body.version });
    expect(docReactive.status).toBe(403);
    const csReactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "CS start", version: csInactive.body.version });
    expect(csReactive.status).toBe(200);
    expect(csReactive.body.status).toBe("active");
    for (const token of [csToken, docToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/carriers/${created.id}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(403);
      expect(history.body).toEqual(FORBIDDEN);
    }
    for (const token of [adminToken, superToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/carriers/${created.id}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(200);
    }
  });

  it("records field and status history with actor, reason, and timestamp", async () => {
    const created = await createCarrier(app, adminToken, {
      code: uniqueCode(),
      name: "History",
      scac: "HH11",
      email: "old@act.local",
    });
    carrierIds.push(created.id);
    const before = Date.now();
    const missingReason = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "History renamed", version: created.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({
        name: "History renamed",
        scac: null,
        email: "new@act.local",
        phone: "021234567",
        contactName: "Bea",
        address: "Laem Chabang",
        reason: "Correct the record",
        version: created.version,
      });
    expect(renamed.status).toBe(200);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Pause", version: renamed.body.version, confirm: true });
    expect(inactive.status).toBe(200);
    const rows = await prisma.carrierFieldChange.findMany({
      where: { carrierId: created.id },
      orderBy: { fieldName: "asc" },
    });
    const byField = new Map(rows.map((row) => [row.fieldName, row]));
    expect(byField.get("name")).toMatchObject({
      previousValue: "History",
      newValue: "History renamed",
      actorUserId: csUserId,
      reason: "Correct the record",
    });
    expect(byField.get("scac")).toMatchObject({ previousValue: "HH11", newValue: null, actorUserId: csUserId });
    expect(byField.get("email")).toMatchObject({
      previousValue: "old@act.local",
      newValue: "new@act.local",
      actorUserId: csUserId,
    });
    expect(byField.get("phone")?.newValue).toBe("021234567");
    expect(byField.get("contactName")?.newValue).toBe("Bea");
    expect(byField.get("address")?.newValue).toBe("Laem Chabang");
    expect(byField.get("status")).toMatchObject({
      previousValue: "active",
      newValue: "inactive",
      actorUserId: adminId,
      reason: "Pause",
    });
    for (const row of rows) {
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    }
  });

  it("rejects history updates and deletes in PostgreSQL", async () => {
    const created = await createCarrier(app, adminToken, { code: uniqueCode(), name: "Trigger" });
    carrierIds.push(created.id);
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Trigger renamed", reason: "Create a history row", version: created.version });
    expect(renamed.status).toBe(200);
    const row = await prisma.carrierFieldChange.findFirstOrThrow({
      where: { carrierId: created.id, fieldName: "name" },
    });
    const owner = await ownerDb();
    await expect(
      owner.$executeRaw`UPDATE carrier_field_changes SET reason = 'rewritten' WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.$executeRaw`DELETE FROM carrier_field_changes WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    const stored = await prisma.carrierFieldChange.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.reason).toBe("Create a history row");
  });

  it("requires confirmation and a reason, and reactivation does not invent child changes", async () => {
    const created = await createCarrier(app, adminToken, { code: uniqueCode(), name: "Status" });
    carrierIds.push(created.id);
    const missingConfirm = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version });
    expect(missingConfirm.status).toBe(400);
    expect(missingConfirm.body.message).toBe("Confirmation is required");
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: created.version, confirm: true });
    expect(inactive.status).toBe(200);
    expect(inactive.body.vesselCount).toBe(0);
    expect(inactive.body).not.toHaveProperty("voyageCount");
    const missingReason = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ version: inactive.body.version });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.message).toBe("Reason is required");
    const active = await request(app.getHttpServer())
      .post(`/api/v1/carriers/${created.id}/reactivate`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ reason: "Start again", version: inactive.body.version });
    expect(active.status).toBe(200);
    expect(active.body.status).toBe("active");
    expect(active.body.name).toBe("Status");
    expect(active.body).not.toHaveProperty("vesselCount");
    const vessels = await prisma.$queryRaw<Array<{ name: string | null }>>`
      SELECT to_regclass('public.vessels')::text AS name
    `;
    expect(vessels[0]?.name).toBe("vessels");
  });

  it("searches by code, name, and SCAC", async () => {
    const code = uniqueCode();
    const created = await createCarrier(app, adminToken, {
      code,
      name: "Searchable Carrier",
      scac: "SRCH",
    });
    carrierIds.push(created.id);
    for (const q of [code, "searchable", "srch"]) {
      const list = await request(app.getHttpServer())
        .get("/api/v1/carriers")
        .query({ q, status: "active" })
        .set("Authorization", `Bearer ${docToken}`);
      expect(list.status).toBe(200);
      expect(list.body.items.map((item: { id: string }) => item.id)).toContain(created.id);
    }
  });
});

function uniqueCode(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let index = 0; index < 6; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `CR-${suffix}`;
}

async function createCarrier(
  app: NestExpressApplication,
  token: string,
  body: {
    code: string;
    name: string;
    scac?: string;
    email?: string;
    phone?: string;
    contactName?: string;
    address?: string;
  },
): Promise<{
  id: string;
  code: string;
  name: string;
  scac: string | null;
  email: string | null;
  phone: string | null;
  contactName: string | null;
  address: string | null;
  version: number;
  status: string;
}> {
  const response = await request(app.getHttpServer())
    .post("/api/v1/carriers")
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
  const email = `carrier-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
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
