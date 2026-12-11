export const ROLE_CODES = ["SUPER_ADMIN", "ADMIN", "CS", "DOC"] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export type PermissionEffect = "manage" | "view" | "deny";

export type EffectivePermission = PermissionEffect | "missing";

export type RolePermissionRow = {
  roleCode: string;
  permissionKey: string;
  effect: PermissionEffect;
};

export function effectivePermission(
  rows: readonly RolePermissionRow[],
  roleCode: string,
  permissionKey: string,
): EffectivePermission {
  const direct = rows.find(
    (row) => row.roleCode === roleCode && row.permissionKey === permissionKey,
  );
  return direct?.effect ?? "missing";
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

export function permits(
  role: string | undefined,
  effect: EffectivePermission,
  required: "manage" | "view",
): boolean {
  if (role === "SUPER_ADMIN") {
    return true;
  }
  return allows(effect, required);
}
