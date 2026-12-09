import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { deleteMasterFixtures, deleteUserByEmail } from "./test-owner";

const historyTables = [
  "destination_field_changes",
  "carrier_field_changes",
  "vessel_field_changes",
  "voyage_field_changes",
  "customer_field_changes",
  "contact_field_changes",
  "monthly_pool_quantity_changes",
] as const;

describe("history database security", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "history-security-password";
  const email = `history-security-${Date.now()}@act.local`;
  const created = {
    destinations: [] as string[],
    carriers: [] as string[],
    vessels: [] as string[],
    voyages: [] as string[],
    customers: [] as string[],
    contacts: [] as string[],
    monthlyPools: [] as string[],
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const identity = await prisma.$queryRaw<Array<{ database_name: string; role_name: string }>>`
      SELECT current_database() AS database_name, current_user AS role_name
    `;
    expect(identity[0]).toEqual({ database_name: "act_test", role_name: "act_runtime" });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    await prisma.user.create({
      data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
    });
  });

  afterAll(async () => {
    await deleteMasterFixtures(created);
    await deleteUserByEmail(email);
    await app.close();
  });

  it("lets runtime read history inserted by normal master changes and denies direct changes", async () => {
    const login = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
    expect(login.status).toBe(200);
    const token = login.body.accessToken as string;
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const destination = await request(app.getHttpServer())
      .post("/api/v1/destinations")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Security port", country: "US" });
    expect(destination.status).toBe(200);
    created.destinations.push(destination.body.id);
    const destinationUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/destinations/${destination.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Security port renamed", country: "US", reason: "Record history", version: destination.body.version });
    expect(destinationUpdate.status).toBe(200);
    const carrier = await request(app.getHttpServer())
      .post("/api/v1/carriers")
      .set("Authorization", `Bearer ${token}`)
      .send({ code: `SEC-${suffix}`, name: "Security carrier" });
    expect(carrier.status).toBe(200);
    created.carriers.push(carrier.body.id);
    const carrierUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/carriers/${carrier.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Security carrier renamed", reason: "Record history", version: carrier.body.version });
    expect(carrierUpdate.status).toBe(200);
    const vessel = await request(app.getHttpServer())
      .post("/api/v1/vessels")
      .set("Authorization", `Bearer ${token}`)
      .send({ code: `SV-${suffix}`, name: "Security vessel", carrierId: carrier.body.id });
    expect(vessel.status).toBe(200);
    created.vessels.push(vessel.body.id);
    const vesselUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/vessels/${vessel.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Security vessel renamed", reason: "Record history", version: vessel.body.version });
    expect(vesselUpdate.status).toBe(200);
    const voyage = await request(app.getHttpServer())
      .post("/api/v1/voyages")
      .set("Authorization", `Bearer ${token}`)
      .send({ voyageNumber: `SVY${suffix}`, vesselId: vessel.body.id });
    expect(voyage.status).toBe(200);
    created.voyages.push(voyage.body.id);
    const voyageUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/voyages/${voyage.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ voyageNumber: `SVZ${suffix}`, reason: "Record history", version: voyage.body.version });
    expect(voyageUpdate.status).toBe(200);
    const customer = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${token}`)
      .send({
        companyName: "Security customer",
        address: "1 Road",
        subDistrict: "Sub",
        district: "District",
        province: "Bangkok",
        postalCode: "10110",
        country: "TH",
      });
    expect(customer.status).toBe(200);
    created.customers.push(customer.body.id);
    const customerUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/customers/${customer.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        companyName: "Security customer renamed",
        address: "1 Road",
        subDistrict: "Sub",
        district: "District",
        province: "Bangkok",
        postalCode: "10110",
        country: "TH",
        reason: "Record history",
        version: customer.body.version,
      });
    expect(customerUpdate.status).toBe(200);
    const contact = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Security contact" });
    expect(contact.status).toBe(200);
    created.contacts.push(contact.body.id);
    const contactUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/contacts/${contact.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ contactName: "Security contact renamed", reason: "Record history", version: contact.body.version });
    expect(contactUpdate.status).toBe(200);
    const pool = await request(app.getHttpServer())
      .post("/api/v1/monthly-pools")
      .set("Authorization", `Bearer ${token}`)
      .send({
        carrierId: carrier.body.id,
        destinationId: destination.body.id,
        month: "2026-12",
        quantities: [{ containerType: "20GP", agreedQuantity: 4 }],
      });
    expect(pool.status).toBe(200);
    created.monthlyPools.push(pool.body.id);
    const agreed = await request(app.getHttpServer())
      .post(`/api/v1/monthly-pools/${pool.body.id}/agreed-quantity`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        version: pool.body.version,
        reason: "Record history",
        quantities: [{ containerType: "20GP", agreedQuantity: 5 }],
      });
    expect(agreed.status).toBe(200);
    const parents = {
      destination_field_changes: ["destination_id", destination.body.id],
      carrier_field_changes: ["carrier_id", carrier.body.id],
      vessel_field_changes: ["vessel_id", vessel.body.id],
      voyage_field_changes: ["voyage_id", voyage.body.id],
      customer_field_changes: ["customer_id", customer.body.id],
      contact_field_changes: ["contact_id", contact.body.id],
      monthly_pool_quantity_changes: ["monthly_pool_id", pool.body.id],
    } as const;

    const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await runtime.connect();
    const owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await owner.connect();
    try {
      const roles = await owner.query<{ rolname: string; rolsuper: boolean; rolcreatedb: boolean }>(
        `SELECT rolname, rolsuper, rolcreatedb
         FROM pg_roles
         WHERE rolname IN ('act_runtime', 'act_test_owner', 'act_migrate')`,
      );
      const byName = Object.fromEntries(roles.rows.map((row) => [row.rolname, row]));
      expect(byName.act_runtime).toMatchObject({ rolsuper: false, rolcreatedb: false });
      expect(byName.act_test_owner).toMatchObject({ rolsuper: false, rolcreatedb: false });
      expect(byName.act_migrate).toMatchObject({ rolsuper: false, rolcreatedb: false });
      const membership = await owner.query(
        `SELECT pg_has_role('act_runtime', 'act_migrate', 'member') AS runtime_in_migrate,
                pg_has_role('act_test_owner', 'act_migrate', 'member') AS owner_in_migrate`,
      );
      expect(membership.rows[0]).toEqual({ runtime_in_migrate: false, owner_in_migrate: false });

      for (const table of historyTables) {
        const [column, parentId] = parents[table];
        const visible = await runtime.query(`SELECT id FROM ${table} WHERE ${column} = $1 LIMIT 1`, [parentId]);
        expect(visible.rowCount).toBeGreaterThan(0);
        const historyId = visible.rows[0].id as string;
        await expectDenied(runtime, `UPDATE ${table} SET reason = 'rewritten' WHERE id = $1`, [historyId]);
        await expectDenied(runtime, `DELETE FROM ${table} WHERE id = $1`, [historyId]);
        await expectDenied(runtime, `TRUNCATE ${table}`);
        await expectDenied(runtime, `ALTER TABLE ${table} DISABLE TRIGGER USER`);
        await expectDenied(runtime, `ALTER TABLE ${table} OWNER TO act_runtime`);
        await expectGrantIgnored(runtime, `GRANT UPDATE ON ${table} TO act_runtime`);
        const stillDenied = await runtime.query<{ allowed: boolean }>(
          `SELECT has_table_privilege(current_user, $1, 'UPDATE') AS allowed`,
          [table],
        );
        expect(stillDenied.rows[0]?.allowed).toBe(false);
        const triggers = await owner.query<{ definition: string }>(
          `SELECT pg_get_triggerdef(oid) AS definition
           FROM pg_trigger
           WHERE tgrelid = $1::regclass AND NOT tgisinternal
           ORDER BY tgname`,
          [table],
        );
        const definitions = triggers.rows.map((row) => row.definition);
        expect(definitions.some((definition) => definition.includes("FOR EACH ROW") && definition.includes("UPDATE") && definition.includes("DELETE"))).toBe(true);
        expect(definitions.some((definition) => definition.includes("BEFORE TRUNCATE"))).toBe(true);
        const ownerWrite = await owner.query(
          `UPDATE ${table} SET reason = 'rewritten' WHERE id = $1`,
          [historyId],
        ).then(
          () => ({ code: "" }),
          (error: { code?: string; message?: string }) => error,
        );
        expect(ownerWrite.code).not.toBe("42501");
        expect(ownerWrite.message ?? "").toMatch(/append-only/);
      }

      await expectDenied(runtime, "CREATE TABLE runtime_must_not_create(id integer)");
      await expectDenied(runtime, "SELECT migration_name FROM _prisma_migrations");
      const owners = await owner.query<{ table_name: string; owner_name: string }>(
        `SELECT c.relname AS table_name, r.rolname AS owner_name
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_roles r ON r.oid = c.relowner
         WHERE n.nspname = 'public' AND c.relkind = 'r'`,
      );
      expect(owners.rows.every((row) => row.owner_name === "act_test_owner")).toBe(true);
      expect(owners.rows.some((row) => row.owner_name === "act_runtime")).toBe(false);

      await owner.query("BEGIN");
      await owner.query("ALTER TABLE destination_field_changes DISABLE TRIGGER destination_field_changes_append_only");
      await expect(owner.query("SELECT 1/0")).rejects.toThrow();
      await owner.query("ROLLBACK");
      const enabled = await owner.query<{ tgenabled: string }>(
        `SELECT tgenabled FROM pg_trigger WHERE tgname = 'destination_field_changes_append_only'`,
      );
      expect(enabled.rows[0]?.tgenabled).toBe("O");
    } finally {
      await runtime.end();
      await owner.end();
    }
  }, 120_000);
});

async function expectGrantIgnored(client: pg.Client, sql: string): Promise<void> {
  const notices: string[] = [];
  const onNotice = (notice: { code?: string }) => {
    if (notice.code) {
      notices.push(notice.code);
    }
  };
  client.on("notice", onNotice);
  let code = "";
  try {
    await client.query(sql);
  } catch (error) {
    code = (error as { code?: string }).code ?? "";
  } finally {
    client.off("notice", onNotice);
  }
  expect(code === "42501" || notices.includes("01007")).toBe(true);
}

async function expectDenied(client: pg.Client, sql: string, values: unknown[] = []): Promise<void> {
  let code = "";
  try {
    await client.query(sql, values);
  } catch (error) {
    code = (error as { code?: string }).code ?? "";
  }
  expect(code).toBe("42501");
}
