import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  allows,
  effectivePermission,
  permits,
  type RolePermissionRow,
} from "../src/permissions/effective-permission";
import { deleteUserByEmail, ownerDb } from "./test-owner";

const CONFIRMED_KEYS = [
  "system_settings.manage",
  "security.manage",
  "database.manage",
  "users.manage",
  "customer.manage",
  "booking.view",
  "booking.update",
  "spare_space.view",
  "spare_space.update",
  "destination.create_update",
  "destination.view",
  "destination.code_update",
  "destination.import_export",
  "destination_history.view",
  "destination_history.export",
  "carrier.view",
  "carrier.create_update",
  "carrier_history.view",
  "vessel.view",
  "vessel.create_update",
  "vessel_history.view",
  "voyage.view",
  "voyage.create_update",
  "voyage_history.view",
  "customer.view",
  "customer.create_update",
  "customer.code_update",
  "customer_history.view",
  "shipper.view",
  "shipper.create_update",
  "shipper.code_update",
  "shipper_history.view",
  "consignee.view",
  "consignee.create_update",
  "consignee.code_update",
  "consignee_history.view",
  "contact.view",
  "contact.create_update",
  "contact_history.view",
  "cutoff.create",
  "cutoff.update",
  "cutoff.delete",
  "doc_task.manage",
  "notification_settings.manage",
  "tracking_event.create",
  "tracking.view",
  "tracking.current.update",
  "tracking.approval.manage",
] as const;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const SQL_ONLY_CHECKS = `
  SELECT con.conname, pg_get_constraintdef(con.oid) AS definition
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'users'
    AND con.contype = 'c'
  ORDER BY con.conname
`;

const SQL_ONLY_ACTIVE_TOKEN_INDEX = `
  SELECT indexdef
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND indexname = 'refresh_tokens_user_id_active_idx'
`;

function expectSqlOnlyConstraints(
  checks: { conname: string; definition: string }[],
  indexes: { indexdef: string }[],
) {
  expect(checks).toEqual([
    {
      conname: "users_email_normalized",
      definition: "CHECK ((email = lower(email)))",
    },
    {
      conname: "users_version_positive",
      definition: "CHECK ((version >= 1))",
    },
  ]);
  expect(indexes).toEqual([
    {
      indexdef:
        "CREATE INDEX refresh_tokens_user_id_active_idx ON public.refresh_tokens USING btree (user_id) WHERE (revoked_at IS NULL)",
    },
  ]);
}

async function loadRows(): Promise<RolePermissionRow[]> {
  const rows = await (await ownerDb()).rolePermission.findMany({
    include: { role: true, permission: true },
  });
  return rows.map((row) => ({
    roleCode: row.role.code,
    permissionKey: row.permission.key,
    effect: row.effect,
  }));
}

describe("permission foundation", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("seeds the four roles", async () => {
    const roles = await prisma.role.findMany({ orderBy: { code: "asc" } });
    expect(roles.map((role) => role.code)).toEqual([
      "ADMIN",
      "CS",
      "DOC",
      "SUPER_ADMIN",
    ]);
  });

  it("seeds only the confirmed permission keys", async () => {
    const permissions = await prisma.permission.findMany({
      orderBy: { key: "asc" },
    });
    expect([...permissions.map((permission) => permission.key)].sort()).toEqual(
      [...CONFIRMED_KEYS].sort(),
    );
    expect(permissions.some((permission) => permission.key === "master_data.manage")).toBe(
      false,
    );
    expect(permissions.some((permission) => permission.key === "contact.manage")).toBe(
      false,
    );
    expect(permissions.some((permission) => permission.key === "cutoff.manage")).toBe(
      false,
    );
  });

  it("does not seed an unspecified cell as allow or deny", async () => {
    const rows = await loadRows();
    const unspecified = [
      ["CS", "users.manage"],
      ["DOC", "users.manage"],
      ["DOC", "customer.manage"],
    ] as const;
    for (const [roleCode, permissionKey] of unspecified) {
      expect(effectivePermission(rows, roleCode, permissionKey)).toBe("missing");
      expect(
        rows.some((row) => row.roleCode === roleCode && row.permissionKey === permissionKey),
      ).toBe(false);
    }
  });

  it("grants doc_task.manage to ADMIN and CS", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "doc_task.manage")).toBe("manage");
    }
  });

  it("keeps Super Admin destination history export denied", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "destination_history.export")).toBe("deny");
      expect(allows("deny", "view")).toBe(false);
    }
    expect(permits("SUPER_ADMIN", "deny", "view")).toBe(true);
    expect(permits("SUPER_ADMIN", "deny", "manage")).toBe(true);
    expect(permits("ADMIN", "deny", "view")).toBe(false);
    expect(permits("CS", "deny", "view")).toBe(false);
    expect(permits("DOC", "deny", "manage")).toBe(false);
  });

  it("grants tracking_event.create manage to all four roles", async () => {
    const rows = await loadRows();
    const permission = await prisma.permission.findUniqueOrThrow({
      where: { key: "tracking_event.create" },
    });
    expect(permission.id).toBe("20000000-0000-4000-8000-000000000045");
    expect(permission.resource).toBe("tracking_event");
    expect(permission.action).toBe("create");
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "tracking_event.create")).toBe("manage");
    }
    expect(effectivePermission(rows, "DOC", "booking.update")).toBe("deny");
    expect(effectivePermission(rows, "SUPER_ADMIN", "booking.update")).toBe("manage");
    expect(rows.filter((row) => row.permissionKey === "tracking_event.create")).toEqual(
      expect.arrayContaining([
        { roleCode: "SUPER_ADMIN", permissionKey: "tracking_event.create", effect: "manage" },
        { roleCode: "ADMIN", permissionKey: "tracking_event.create", effect: "manage" },
        { roleCode: "CS", permissionKey: "tracking_event.create", effect: "manage" },
        { roleCode: "DOC", permissionKey: "tracking_event.create", effect: "manage" },
      ]),
    );
    expect(rows.filter((row) => row.permissionKey === "tracking_event.create")).toHaveLength(4);
  });

  it("grants tracking.view to ADMIN, CS, and DOC and leaves SUPER_ADMIN without a row", async () => {
    const rows = await loadRows();
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "tracking.view" } });
    expect(permission.id).toBe("20000000-0000-4000-8000-000000000046");
    expect(permission.resource).toBe("tracking");
    expect(permission.action).toBe("view");
    expect(effectivePermission(rows, "ADMIN", "tracking.view")).toBe("view");
    expect(effectivePermission(rows, "CS", "tracking.view")).toBe("view");
    expect(effectivePermission(rows, "DOC", "tracking.view")).toBe("view");
    expect(effectivePermission(rows, "SUPER_ADMIN", "tracking.view")).toBe("missing");
    expect(permits("SUPER_ADMIN", "missing", "view")).toBe(true);
    expect(permits("ADMIN", "missing", "view")).toBe(false);
    expect(permits("DOC", "view", "view")).toBe(true);
    const grants = rows.filter((row) => row.permissionKey === "tracking.view");
    expect(grants).toHaveLength(3);
    expect(grants).toEqual(
      expect.arrayContaining([
        { roleCode: "ADMIN", permissionKey: "tracking.view", effect: "view" },
        { roleCode: "CS", permissionKey: "tracking.view", effect: "view" },
        { roleCode: "DOC", permissionKey: "tracking.view", effect: "view" },
      ]),
    );
    expect(effectivePermission(rows, "DOC", "booking.update")).toBe("deny");
  });

  it("grants tracking.current.update to ADMIN, CS, and DOC and leaves SUPER_ADMIN without a row", async () => {
    const rows = await loadRows();
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "tracking.current.update" } });
    expect(permission.id).toBe("20000000-0000-4000-8000-000000000047");
    expect(permission.resource).toBe("tracking");
    expect(permission.action).toBe("current.update");
    expect(effectivePermission(rows, "ADMIN", "tracking.current.update")).toBe("manage");
    expect(effectivePermission(rows, "CS", "tracking.current.update")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "tracking.current.update")).toBe("manage");
    expect(effectivePermission(rows, "SUPER_ADMIN", "tracking.current.update")).toBe("missing");
    expect(permits("SUPER_ADMIN", "missing", "manage")).toBe(true);
    expect(permits("ADMIN", "missing", "manage")).toBe(false);
    expect(permits("CS", "view", "manage")).toBe(false);
    expect(permits("DOC", "manage", "manage")).toBe(true);
    const grants = rows.filter((row) => row.permissionKey === "tracking.current.update");
    expect(grants).toHaveLength(3);
    expect(grants).toEqual(
      expect.arrayContaining([
        { roleCode: "ADMIN", permissionKey: "tracking.current.update", effect: "manage" },
        { roleCode: "CS", permissionKey: "tracking.current.update", effect: "manage" },
        { roleCode: "DOC", permissionKey: "tracking.current.update", effect: "manage" },
      ]),
    );
  });

  it("grants tracking.approval.manage to ADMIN, CS, and DOC and leaves SUPER_ADMIN without a row", async () => {
    const rows = await loadRows();
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "tracking.approval.manage" } });
    expect(permission.id).toBe("20000000-0000-4000-8000-000000000048");
    expect(permission.resource).toBe("tracking.approval");
    expect(permission.action).toBe("manage");
    expect(effectivePermission(rows, "ADMIN", "tracking.approval.manage")).toBe("manage");
    expect(effectivePermission(rows, "CS", "tracking.approval.manage")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "tracking.approval.manage")).toBe("manage");
    expect(effectivePermission(rows, "SUPER_ADMIN", "tracking.approval.manage")).toBe("missing");
    expect(permits("SUPER_ADMIN", "missing", "manage")).toBe(true);
    expect(permits("ADMIN", "missing", "manage")).toBe(false);
    expect(permits("DOC", "view", "manage")).toBe(false);
    const grants = rows.filter((row) => row.permissionKey === "tracking.approval.manage");
    expect(grants).toHaveLength(3);
    expect(grants).toEqual(
      expect.arrayContaining([
        { roleCode: "ADMIN", permissionKey: "tracking.approval.manage", effect: "manage" },
        { roleCode: "CS", permissionKey: "tracking.approval.manage", effect: "manage" },
        { roleCode: "DOC", permissionKey: "tracking.approval.manage", effect: "manage" },
      ]),
    );
    expect(grants.some((row) => row.roleCode === "SUPER_ADMIN")).toBe(false);
  });

  it("denies DOC booking and spare space updates and allows Super Admin", async () => {
    const rows = await loadRows();
    expect(effectivePermission(rows, "DOC", "booking.update")).toBe("deny");
    expect(permits("DOC", "deny", "manage")).toBe(false);
    expect(permits("SUPER_ADMIN", "deny", "manage")).toBe(true);
    expect(effectivePermission(rows, "DOC", "spare_space.update")).toBe("deny");
    expect(allows(effectivePermission(rows, "DOC", "booking.view"), "view")).toBe(true);
    expect(effectivePermission(rows, "SUPER_ADMIN", "booking.update")).toBe("manage");
    expect(effectivePermission(rows, "SUPER_ADMIN", "spare_space.update")).toBe("manage");
    expect(allows(effectivePermission(rows, "SUPER_ADMIN", "booking.update"), "manage")).toBe(
      true,
    );
  });

  it("allows every role to create, update, and delete cut-off", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "cutoff.create")).toBe("manage");
      expect(effectivePermission(rows, roleCode, "cutoff.update")).toBe("manage");
      expect(effectivePermission(rows, roleCode, "cutoff.delete")).toBe("manage");
    }
    expect(allows(effectivePermission(rows, "DOC", "cutoff.create"), "view")).toBe(true);
  });

  it("follows the destination import and export matrix", async () => {
    const rows = await loadRows();
    expect(effectivePermission(rows, "SUPER_ADMIN", "destination.import_export")).toBe(
      "manage",
    );
    expect(effectivePermission(rows, "ADMIN", "destination.import_export")).toBe("manage");
    expect(effectivePermission(rows, "CS", "destination.import_export")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "destination.import_export")).toBe("deny");
    expect(effectivePermission(rows, "CS", "destination.create_update")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "destination.create_update")).toBe("deny");
    expect(effectivePermission(rows, "SUPER_ADMIN", "destination.view")).toBe("view");
    expect(effectivePermission(rows, "DOC", "destination.view")).toBe("view");
    expect(effectivePermission(rows, "ADMIN", "destination.code_update")).toBe("manage");
    expect(effectivePermission(rows, "CS", "destination.code_update")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "destination.code_update")).toBe("deny");
    expect(permits("CS", "deny", "manage")).toBe(false);
    expect(permits("DOC", "deny", "manage")).toBe(false);
    expect(permits("SUPER_ADMIN", "deny", "manage")).toBe(true);
    expect(effectivePermission(rows, "ADMIN", "destination_history.view")).toBe("view");
    expect(effectivePermission(rows, "CS", "destination_history.view")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "destination_history.view")).toBe("deny");
    expect(
      rows.some((row) => row.permissionKey === "destination.delete"),
    ).toBe(false);
  });

  it("follows the carrier matrix", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "carrier.view")).toBe("view");
    }
    expect(effectivePermission(rows, "CS", "carrier.create_update")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "carrier.create_update")).toBe("deny");
    expect(effectivePermission(rows, "ADMIN", "carrier_history.view")).toBe("view");
    expect(effectivePermission(rows, "SUPER_ADMIN", "carrier_history.view")).toBe("view");
    expect(effectivePermission(rows, "CS", "carrier_history.view")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "carrier_history.view")).toBe("deny");
    expect(rows.some((row) => row.permissionKey === "carrier.delete")).toBe(false);
  });

  it("follows the vessel matrix", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "vessel.view")).toBe("view");
    }
    expect(effectivePermission(rows, "CS", "vessel.create_update")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "vessel.create_update")).toBe("deny");
    expect(effectivePermission(rows, "ADMIN", "vessel_history.view")).toBe("view");
    expect(effectivePermission(rows, "SUPER_ADMIN", "vessel_history.view")).toBe("view");
    expect(effectivePermission(rows, "CS", "vessel_history.view")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "vessel_history.view")).toBe("deny");
    expect(rows.some((row) => row.permissionKey === "vessel.delete")).toBe(false);
  });

  it("follows the voyage matrix", async () => {
    const rows = await loadRows();
    for (const roleCode of ["SUPER_ADMIN", "ADMIN", "CS", "DOC"]) {
      expect(effectivePermission(rows, roleCode, "voyage.view")).toBe("view");
    }
    expect(effectivePermission(rows, "CS", "voyage.create_update")).toBe("manage");
    expect(effectivePermission(rows, "DOC", "voyage.create_update")).toBe("deny");
    expect(effectivePermission(rows, "ADMIN", "voyage_history.view")).toBe("view");
    expect(effectivePermission(rows, "SUPER_ADMIN", "voyage_history.view")).toBe("view");
    expect(effectivePermission(rows, "CS", "voyage_history.view")).toBe("deny");
    expect(effectivePermission(rows, "DOC", "voyage_history.view")).toBe("deny");
    expect(rows.some((row) => row.permissionKey === "voyage.delete")).toBe(false);
    expect(rows.some((row) => row.permissionKey === "voyage.vessel_change")).toBe(false);
  });

  it("does not inherit a grant when Super Admin has no direct cell", async () => {
    const permission = await (await ownerDb()).permission.create({
      data: {
        key: "future.review",
        resource: "future",
        action: "review",
      },
    });
    const cs = await prisma.role.findUniqueOrThrow({ where: { code: "CS" } });
    await (await ownerDb()).rolePermission.create({
      data: {
        roleId: cs.id,
        permissionId: permission.id,
        effect: "manage",
      },
    });
    try {
      const rows = await loadRows();
      expect(effectivePermission(rows, "SUPER_ADMIN", "future.review")).toBe("missing");
      expect(effectivePermission(rows, "ADMIN", "future.review")).toBe("missing");
      expect(allows(effectivePermission(rows, "SUPER_ADMIN", "future.review"), "view")).toBe(
        false,
      );
      expect(permits("SUPER_ADMIN", "missing", "view")).toBe(true);
      expect(permits("SUPER_ADMIN", "missing", "manage")).toBe(true);
      expect(permits("ADMIN", "missing", "view")).toBe(false);
    } finally {
      await (await ownerDb()).rolePermission.deleteMany({ where: { permissionId: permission.id } });
      await (await ownerDb()).permission.delete({ where: { id: permission.id } });
    }
  });

  it("keeps an explicit Super Admin denial when another role has a grant", async () => {
    const permission = await (await ownerDb()).permission.create({
      data: {
        key: "future.locked",
        resource: "future",
        action: "locked",
      },
    });
    const superAdmin = await prisma.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
    const cs = await prisma.role.findUniqueOrThrow({ where: { code: "CS" } });
    await (await ownerDb()).rolePermission.createMany({
      data: [
        { roleId: superAdmin.id, permissionId: permission.id, effect: "deny" },
        { roleId: cs.id, permissionId: permission.id, effect: "manage" },
      ],
    });
    try {
      const rows = await loadRows();
      expect(effectivePermission(rows, "SUPER_ADMIN", "future.locked")).toBe("deny");
      expect(effectivePermission(rows, "CS", "future.locked")).toBe("manage");
      expect(allows(effectivePermission(rows, "SUPER_ADMIN", "future.locked"), "view")).toBe(
        false,
      );
      expect(permits("SUPER_ADMIN", "deny", "view")).toBe(true);
      expect(permits("SUPER_ADMIN", "deny", "manage")).toBe(true);
      expect(permits("CS", "manage", "manage")).toBe(true);
    } finally {
      await (await ownerDb()).rolePermission.deleteMany({ where: { permissionId: permission.id } });
      await (await ownerDb()).permission.delete({ where: { id: permission.id } });
    }
  });

  it("does not inherit another role deny over a missing Super Admin cell", async () => {
    const permission = await (await ownerDb()).permission.create({
      data: {
        key: "future.restricted",
        resource: "future",
        action: "restricted",
      },
    });
    const doc = await prisma.role.findUniqueOrThrow({ where: { code: "DOC" } });
    await (await ownerDb()).rolePermission.create({
      data: {
        roleId: doc.id,
        permissionId: permission.id,
        effect: "deny",
      },
    });
    try {
      const rows = await loadRows();
      expect(effectivePermission(rows, "SUPER_ADMIN", "future.restricted")).toBe("missing");
      expect(effectivePermission(rows, "DOC", "future.restricted")).toBe("deny");
      expect(permits("SUPER_ADMIN", "missing", "manage")).toBe(true);
      expect(permits("DOC", "deny", "view")).toBe(false);
    } finally {
      await (await ownerDb()).rolePermission.deleteMany({ where: { permissionId: permission.id } });
      await (await ownerDb()).permission.delete({ where: { id: permission.id } });
    }
  });

  it("keeps the SQL-only email, version, and active-token constraints", async () => {
    const checks = await prisma.$queryRawUnsafe<{ conname: string; definition: string }[]>(
      SQL_ONLY_CHECKS,
    );
    const indexes = await prisma.$queryRawUnsafe<{ indexdef: string }[]>(
      SQL_ONLY_ACTIVE_TOKEN_INDEX,
    );
    expectSqlOnlyConstraints(checks, indexes);
  });

  it("rejects a duplicate normalized email, a bad status, and a broken foreign key", async () => {
    const admin = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    const user = await prisma.user.create({
      data: {
        email: "constraint-check@act.local",
        passwordHash: "not-a-password",
        roleId: admin.id,
        status: "active",
      },
    });
    try {
    await expect(
      prisma.user.create({
        data: {
          email: "constraint-check@act.local",
          passwordHash: "not-a-password",
          roleId: admin.id,
          status: "active",
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO users (id, email, password_hash, role_id, status, version, updated_at)
        VALUES (gen_random_uuid(), 'Second@act.local', 'hash', ${admin.id}::uuid, 'active', 1, CURRENT_TIMESTAMP)
      `,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO users (id, email, password_hash, role_id, status, version, updated_at)
        VALUES (gen_random_uuid(), 'zero-version@act.local', 'hash', ${admin.id}::uuid, 'active', 0, CURRENT_TIMESTAMP)
      `,
    ).rejects.toThrow();
    await expect(
      (await ownerDb()).rolePermission.create({
        data: {
          roleId: "00000000-0000-4000-8000-000000000099",
          permissionId: "20000000-0000-4000-8000-000000000001",
          effect: "manage",
        },
      }),
    ).rejects.toThrow();
    await expect(
      (await ownerDb()).permission.create({
        data: {
          key: "booking.update",
          resource: "booking",
          action: "update",
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: "same-token-hash",
          expiresAt: new Date("2026-12-31T00:00:00.000Z"),
        },
      }),
    ).resolves.toMatchObject({ tokenHash: "same-token-hash" });
    await expect(
      prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: "same-token-hash",
          expiresAt: new Date("2026-12-31T00:00:00.000Z"),
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO users (id, email, password_hash, role_id, status, version, updated_at)
        VALUES (gen_random_uuid(), 'bad-status@act.local', 'hash', ${admin.id}::uuid, 'locked', 1, CURRENT_TIMESTAMP)
      `,
    ).rejects.toThrow();
    } finally {
      await deleteUserByEmail("constraint-check@act.local");
    }
  });

  it("records the foundation migration and denies runtime database creation", async () => {
    const runtime = new Client({ connectionString: databaseUrl });
    await runtime.connect();
    let denied: { code?: string } | undefined;
    try {
      await runtime.query("CREATE DATABASE act_runtime_must_not_create");
    } catch (error) {
      denied = error as { code?: string };
    } finally {
      await runtime.end();
    }
    expect(denied?.code).toBe("42501");
    const owner = await ownerDb();
    const migration = await owner.$queryRaw<Array<{ migration_name: string }>>`
      SELECT migration_name FROM _prisma_migrations ORDER BY migration_name
    `;
    const roles = await owner.role.findMany({ orderBy: { code: "asc" } });
    expect(roles.map((role) => role.code)).toEqual(["ADMIN", "CS", "DOC", "SUPER_ADMIN"]);
    expect(migration.map((row) => row.migration_name)).toContain(
      "20261201160000_phase_1b1_permission_foundation",
    );
  });
});
