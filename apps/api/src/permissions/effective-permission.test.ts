import { describe, expect, it } from "vitest";
import { allows, effectivePermission, permits, type RolePermissionRow } from "./effective-permission";

const ROWS: RolePermissionRow[] = [
  { roleCode: "SUPER_ADMIN", permissionKey: "destination_history.export", effect: "deny" },
  { roleCode: "ADMIN", permissionKey: "destination_history.export", effect: "deny" },
  { roleCode: "CS", permissionKey: "destination_history.export", effect: "deny" },
  { roleCode: "DOC", permissionKey: "destination_history.export", effect: "deny" },
  { roleCode: "DOC", permissionKey: "booking.update", effect: "deny" },
  { roleCode: "CS", permissionKey: "destination.code_update", effect: "deny" },
  { roleCode: "ADMIN", permissionKey: "booking.view", effect: "view" },
  { roleCode: "CS", permissionKey: "future.only_cs", effect: "manage" },
];

describe("effectivePermission", () => {
  it("returns the stored cell and does not inherit another role", () => {
    expect(effectivePermission(ROWS, "SUPER_ADMIN", "destination_history.export")).toBe("deny");
    expect(effectivePermission(ROWS, "SUPER_ADMIN", "future.only_cs")).toBe("missing");
    expect(effectivePermission(ROWS, "ADMIN", "future.only_cs")).toBe("missing");
    expect(effectivePermission(ROWS, "CS", "future.only_cs")).toBe("manage");
    expect(effectivePermission(ROWS, "DOC", "booking.update")).toBe("deny");
  });
});

describe("permits", () => {
  it("allows SUPER_ADMIN for manage, view, deny, and missing", () => {
    for (const effect of ["manage", "view", "deny", "missing"] as const) {
      expect(permits("SUPER_ADMIN", effect, "view")).toBe(true);
      expect(permits("SUPER_ADMIN", effect, "manage")).toBe(true);
    }
    expect(allows("deny", "view")).toBe(false);
    expect(allows("missing", "manage")).toBe(false);
  });

  it("keeps stored deny and missing closed for ADMIN, CS, and DOC", () => {
    expect(permits("ADMIN", "deny", "view")).toBe(false);
    expect(permits("CS", "deny", "manage")).toBe(false);
    expect(permits("DOC", "deny", "manage")).toBe(false);
    expect(permits("DOC", "missing", "view")).toBe(false);
    expect(permits("ADMIN", "view", "view")).toBe(true);
    expect(permits("ADMIN", "view", "manage")).toBe(false);
    expect(permits("CS", "manage", "manage")).toBe(true);
  });

  it("lets SUPER_ADMIN pass destination_history.export while the stored effect stays deny", () => {
    const effect = effectivePermission(ROWS, "SUPER_ADMIN", "destination_history.export");
    expect(effect).toBe("deny");
    expect(permits("SUPER_ADMIN", effect, "manage")).toBe(true);
    for (const role of ["ADMIN", "CS", "DOC"]) {
      expect(permits(role, effectivePermission(ROWS, role, "destination_history.export"), "view")).toBe(false);
    }
  });
});
