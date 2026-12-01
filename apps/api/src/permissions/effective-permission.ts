export const ROLE_CODES = ["SUPER_ADMIN", "ADMIN", "CS", "DOC"] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export type PermissionEffect = "manage" | "view" | "deny";

export type EffectivePermission = PermissionEffect | "missing";

export type RolePermissionRow = {
  roleCode: string;
  permissionKey: string;
  effect: PermissionEffect;
};

const INHERITED_ROLE_CODES = ["ADMIN", "CS", "DOC"] as const;

export function effectivePermission(
  rows: readonly RolePermissionRow[],
  roleCode: string,
  permissionKey: string,
): EffectivePermission {
  const direct = rows.find(
    (row) => row.roleCode === roleCode && row.permissionKey === permissionKey,
  );
  if (roleCode !== "SUPER_ADMIN") {
    return direct?.effect ?? "missing";
  }
  if (direct) {
    return direct.effect;
  }
  const inherited = rows.filter(
    (row) =>
      row.permissionKey === permissionKey &&
      INHERITED_ROLE_CODES.some((code) => code === row.roleCode) &&
      (row.effect === "manage" || row.effect === "view"),
  );
  if (inherited.some((row) => row.effect === "manage")) {
    return "manage";
  }
  if (inherited.some((row) => row.effect === "view")) {
    return "view";
  }
  return "missing";
}

export function allows(
  effect: EffectivePermission,
  required: "manage" | "view",
): boolean {
  if (effect === "missing" || effect === "deny") {
    return false;
  }
  if (required === "view") {
    return effect === "view" || effect === "manage";
  }
  return effect === "manage";
}
