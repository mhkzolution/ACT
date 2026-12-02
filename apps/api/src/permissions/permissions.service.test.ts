import { describe, expect, it, vi } from "vitest";
import { effectivePermission, type PermissionEffect, type RolePermissionRow } from "./effective-permission";
import { PermissionsService } from "./permissions.service";

describe("PermissionsService", () => {
  it("builds the registry from the database and omits missing effects", async () => {
    const roles = [
      { code: "SUPER_ADMIN" },
      { code: "DOC" },
      { code: "CS" },
      { code: "ADMIN" },
    ];
    const permissions = [
      { key: "destination_history.export", resource: "destination_history", action: "export" },
      { key: "destination.import_export", resource: "destination", action: "import_export" },
      { key: "destination.create_update", resource: "destination", action: "create_update" },
      { key: "unused.permission", resource: "unused", action: "manage" },
    ];
    const grants = [
      grant("ADMIN", "destination.create_update", "manage"),
      grant("CS", "destination.create_update", "manage"),
      grant("DOC", "destination.create_update", "manage"),
      grant("SUPER_ADMIN", "destination.create_update", "manage"),
      grant("ADMIN", "destination.import_export", "manage"),
      grant("CS", "destination.import_export", "deny"),
      grant("DOC", "destination.import_export", "deny"),
      grant("SUPER_ADMIN", "destination.import_export", "manage"),
      grant("ADMIN", "destination_history.export", "deny"),
      grant("CS", "destination_history.export", "deny"),
      grant("DOC", "destination_history.export", "deny"),
      grant("SUPER_ADMIN", "destination_history.export", "deny"),
    ];
    const prisma = {
      permission: { findMany: vi.fn().mockResolvedValue(permissions) },
      role: { findMany: vi.fn().mockResolvedValue(roles) },
      rolePermission: {
        findMany: vi.fn().mockResolvedValue(
          grants.map((row) => ({
            effect: row.effect,
            role: { code: row.roleCode },
            permission: { key: row.permissionKey },
          })),
        ),
      },
    };
    const service = new PermissionsService(prisma as never);

    const body = await service.list();

    expect(prisma.permission.findMany).toHaveBeenCalledOnce();
    expect(prisma.role.findMany).toHaveBeenCalledOnce();
    expect(prisma.rolePermission.findMany).toHaveBeenCalledOnce();
    expect(body.permissions.map((permission) => permission.key)).toEqual([
      "destination.create_update",
      "destination.import_export",
      "destination_history.export",
      "unused.permission",
    ]);
    expect(body.permissions.map((permission) => permission.action)).toEqual([
      "create_update",
      "import_export",
      "export",
      "manage",
    ]);
    expect(body.permissions[0]?.effects.map((effect) => effect.role)).toEqual([
      "ADMIN",
      "CS",
      "DOC",
      "SUPER_ADMIN",
    ]);
    expect(body.permissions[2]?.effects.every((effect) => effect.effect === "deny")).toBe(true);
    expect(body.permissions[3]).toEqual({
      key: "unused.permission",
      resource: "unused",
      action: "manage",
      effects: [],
    });
    expect(JSON.stringify(body)).not.toContain("missing");

    for (const permission of body.permissions) {
      const expected = roles
        .map((role) => role.code)
        .sort(compareCodePoint)
        .flatMap((role) => {
          const effect = effectivePermission(grants, role, permission.key);
          return effect === "missing" ? [] : [{ role, effect }];
        });
      expect(permission.effects).toEqual(expected);
    }
  });
});

function grant(roleCode: string, permissionKey: string, effect: PermissionEffect): RolePermissionRow {
  return { roleCode, permissionKey, effect };
}

function compareCodePoint(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftPoints[index]?.codePointAt(0) ?? 0) - (rightPoints[index]?.codePointAt(0) ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return leftPoints.length - rightPoints.length;
}
