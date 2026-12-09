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

describe("cut-offs", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const password = "cutoff-password-value";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  let adminToken = "";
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
      db: Number(process.env.REDIS_DB ?? 0),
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

  it("allows two records of the same type and rejects a caller-supplied source", async () => {
    const voyage = await readyVoyage(app, adminToken, carrierIds, vesselIds, voyageIds);
    const first = await createCutoff(app, adminToken, voyage.id, "cy");
    const second = await createCutoff(app, docToken, voyage.id, "cy");
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    const sourced = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${voyage.id}/cut-offs`)
      .set("Authorization", `Bearer ${csToken}`)
      .set("Idempotency-Key", `source-${voyage.id}`)
      .send({ cutoffType: "vgm", cutoffAt: "2026-12-20T10:00:00.000Z", reason: "Carrier notice", source: "SYSTEM" });
    expect(sourced.status).toBe(400);
    expect(sourced.body.message).toBe("Invalid request");
    const owner = await ownerDb();
    const history = await owner.$queryRaw<Array<{ source: string; field_name: string }>>`
      SELECT source::text AS source, field_name
      FROM voyage_cutoff_field_changes
      WHERE voyage_cutoff_id = ${first.body.id}::uuid
    `;
    expect(history.every((row) => row.source === "manual")).toBe(true);
    expect(history.map((row) => row.field_name).sort()).toEqual(["cutoffAt", "cutoffType"]);
  });

  it("lets every role read an inactive voyage and rejects create, update, and delete", async () => {
    const voyage = await readyVoyage(app, adminToken, carrierIds, vesselIds, voyageIds);
    const created = await createCutoff(app, superToken, voyage.id, "si_esi");
    expect(created.status).toBe(201);
    const paused = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${voyage.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop", version: voyage.version, confirm: true });
    expect(paused.status).toBe(200);
    for (const token of [superToken, adminToken, csToken, docToken]) {
      const listed = await request(app.getHttpServer())
        .get(`/api/v1/voyages/${voyage.id}/cut-offs`)
        .set("Authorization", `Bearer ${token}`);
      expect(listed.status).toBe(200);
      expect(listed.body.items).toHaveLength(1);
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/cut-offs/${created.body.id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(detail.status).toBe(200);
    }
    const historyOwner = await ownerDb();
    const beforeCount = await historyOwner.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM voyage_cutoff_field_changes WHERE voyage_cutoff_id = ${created.body.id}::uuid
    `;
    const deniedCreate = await createCutoff(app, docToken, voyage.id, "vgm");
    expect(deniedCreate.status).toBe(409);
    expect(deniedCreate.body.message).toBe("Voyage is inactive");
    const deniedUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/cut-offs/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", `inactive-update-${created.body.id}`)
      .send({ cutoffType: "vgm", cutoffAt: "2026-12-22T10:00:00.000Z", reason: "Move", version: 1 });
    expect(deniedUpdate.status).toBe(409);
    const deniedDelete = await request(app.getHttpServer())
      .post(`/api/v1/cut-offs/${created.body.id}/delete`)
      .set("Authorization", `Bearer ${csToken}`)
      .set("Idempotency-Key", `inactive-delete-${created.body.id}`)
      .send({ reason: "Remove", version: 1 });
    expect(deniedDelete.status).toBe(409);
    for (const token of [superToken, adminToken, csToken, docToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/cut-offs/${created.body.id}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(200);
      expect(history.body.items.length).toBeGreaterThan(0);
      expect(history.body.items.every((item: { source: string }) => item.source === "manual")).toBe(true);
    }
    const afterCount = await historyOwner.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM voyage_cutoff_field_changes WHERE voyage_cutoff_id = ${created.body.id}::uuid
    `;
    expect(afterCount[0]?.count).toBe(beforeCount[0]?.count);
  });

  it("returns append-only history for every role, including a soft-deleted cut-off", async () => {
    const voyage = await readyVoyage(app, adminToken, carrierIds, vesselIds, voyageIds);
    const created = await createCutoff(app, adminToken, voyage.id, "cy");
    expect(created.status).toBe(201);
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/cut-offs/${created.body.id}`)
      .set("Authorization", `Bearer ${csToken}`)
      .set("Idempotency-Key", `history-update-${created.body.id}`)
      .send({ cutoffType: "cy", cutoffAt: "2026-12-22T10:00:00.000Z", reason: "Moved", version: 1 });
    expect(updated.status).toBe(200);
    const firstRead = await request(app.getHttpServer())
      .get(`/api/v1/cut-offs/${created.body.id}/history`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(firstRead.status).toBe(200);
    const ids = firstRead.body.items.map((item: { id: string }) => item.id);
    for (let index = 1; index < firstRead.body.items.length; index += 1) {
      const previous = firstRead.body.items[index - 1];
      const current = firstRead.body.items[index];
      const ordered = previous.createdAt < current.createdAt || (previous.createdAt === current.createdAt && previous.id <= current.id);
      expect(ordered).toBe(true);
    }
    const earlier = firstRead.body.items.map((item: { id: string; previousValue: string | null; newValue: string | null; reason: string }) => ({
      id: item.id,
      previousValue: item.previousValue,
      newValue: item.newValue,
      reason: item.reason,
    }));
    const deleted = await request(app.getHttpServer())
      .post(`/api/v1/cut-offs/${created.body.id}/delete`)
      .set("Authorization", `Bearer ${superToken}`)
      .set("Idempotency-Key", `history-delete-${created.body.id}`)
      .send({ reason: "Withdrawn", version: updated.body.version });
    expect(deleted.status).toBe(200);
    const active = await request(app.getHttpServer())
      .get(`/api/v1/voyages/${voyage.id}/cut-offs`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(active.body.items).toEqual([]);
    const removed = await request(app.getHttpServer())
      .get(`/api/v1/cut-offs/${created.body.id}`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(removed.status).toBe(404);
    for (const token of [superToken, adminToken, csToken, docToken]) {
      const history = await request(app.getHttpServer())
        .get(`/api/v1/cut-offs/${created.body.id}/history`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(200);
      expect(history.body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(ids));
      const deletedRow = history.body.items.find((item: { fieldName: string }) => item.fieldName === "deletedAt");
      expect(deletedRow.newValue).toEqual(expect.any(String));
      expect(deletedRow.source).toBe("manual");
    }
    const latest = await request(app.getHttpServer())
      .get(`/api/v1/cut-offs/${created.body.id}/history`)
      .set("Authorization", `Bearer ${adminToken}`);
    for (const row of earlier) {
      expect(latest.body.items).toEqual(expect.arrayContaining([expect.objectContaining(row)]));
    }
    const deletedList = await request(app.getHttpServer())
      .get(`/api/v1/voyages/${voyage.id}/cut-offs/deleted`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(deletedList.status).toBe(200);
    expect(deletedList.body.items).toEqual([
      expect.objectContaining({ id: created.body.id, cutoffType: "cy" }),
    ]);
    expect(deletedList.body.items[0].deletedAt).toEqual(expect.any(String));
    expect(deletedList.body.items[0].version).toBeUndefined();
    const missing = await request(app.getHttpServer()).get(`/api/v1/cut-offs/${created.body.id}/history`);
    expect(missing.status).toBe(401);
    const invalid = await request(app.getHttpServer())
      .get("/api/v1/cut-offs/not-a-uuid/history")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(invalid.status).toBe(400);
    expect(invalid.body.message).toBe("Invalid request");
    const unknown = await request(app.getHttpServer())
      .get("/api/v1/cut-offs/10000000-0000-4000-8000-000000000099/history")
      .set("Authorization", `Bearer ${csToken}`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe("Cut-off not found");
  });

  it("replays a delete and does not append history for a second key", async () => {
    const voyage = await readyVoyage(app, adminToken, carrierIds, vesselIds, voyageIds);
    const created = await createCutoff(app, adminToken, voyage.id, "vgm");
    const key = `delete-${created.body.id}`;
    const deleted = await request(app.getHttpServer())
      .post(`/api/v1/cut-offs/${created.body.id}/delete`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", key)
      .send({ reason: "Withdrawn", version: 1 });
    expect(deleted.status).toBe(200);
    const replay = await request(app.getHttpServer())
      .post(`/api/v1/cut-offs/${created.body.id}/delete`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", key)
      .send({ reason: "Withdrawn", version: 1 });
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(created.body.id);
    const again = await request(app.getHttpServer())
      .post(`/api/v1/cut-offs/${created.body.id}/delete`)
      .set("Authorization", `Bearer ${superToken}`)
      .set("Idempotency-Key", `delete-again-${created.body.id}`)
      .send({ reason: "Again", version: deleted.body.version });
    expect(again.status).toBe(409);
    expect(again.body.message).toBe("Cut-off is already deleted");
    const hidden = await request(app.getHttpServer())
      .get(`/api/v1/cut-offs/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(hidden.status).toBe(404);
    const missing = await request(app.getHttpServer()).get(`/api/v1/voyages/${voyage.id}/cut-offs`);
    expect(missing.status).toBe(401);
    const owner = await ownerDb();
    await expect(owner.$executeRaw`UPDATE voyage_cutoff_field_changes SET reason = 'rewritten' WHERE voyage_cutoff_id = ${created.body.id}::uuid`).rejects.toThrow(/append-only/);
    const noKey = await request(app.getHttpServer())
      .post(`/api/v1/voyages/${voyage.id}/cut-offs`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ cutoffType: "cy", cutoffAt: "2026-12-20T10:00:00.000Z", reason: "No key" });
    expect(noKey.status).toBe(400);
    expect(noKey.body.message).toBe("Invalid request");
  });
});

async function createCutoff(app: NestExpressApplication, token: string, voyageId: string, cutoffType: string) {
  return request(app.getHttpServer())
    .post(`/api/v1/voyages/${voyageId}/cut-offs`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", `create-${cutoffType}-${Math.random().toString(16).slice(2)}`)
    .send({ cutoffType, cutoffAt: "2026-12-20T10:00:00.000Z", reason: "Carrier notice" });
}

async function readyVoyage(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
): Promise<{ id: string; version: number }> {
  const carrier = await request(app.getHttpServer())
    .post("/api/v1/carriers")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode("CR"), name: "Cut-off carrier" });
  expect(carrier.status).toBe(200);
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer())
    .post("/api/v1/vessels")
    .set("Authorization", `Bearer ${token}`)
    .send({ code: uniqueCode("VS"), name: "Cut-off vessel", carrierId: carrier.body.id });
  expect(vessel.status).toBe(200);
  vesselIds.push(vessel.body.id);
  const voyage = await request(app.getHttpServer())
    .post("/api/v1/voyages")
    .set("Authorization", `Bearer ${token}`)
    .send({ voyageNumber: uniqueCode("VY"), vesselId: vessel.body.id });
  expect(voyage.status).toBe(200);
  voyageIds.push(voyage.body.id);
  return { id: voyage.body.id, version: voyage.body.version };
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
  const email = `cutoff-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
