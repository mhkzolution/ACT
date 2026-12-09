export const DOC_TASK_MANAGE_MIGRATION = "20261206200000_doc_task_manage_admin_cs";
export const DOC_TASK_PERMISSION_ID = "20000000-0000-4000-8000-000000000017";
export const ADMIN_ROLE_ID = "10000000-0000-4000-8000-000000000002";
export const CS_ROLE_ID = "10000000-0000-4000-8000-000000000003";

export type ReconcileRole = "ADMIN" | "CS";
export type StoredEffect = "manage" | "view" | "deny";
export type GrantEffect = StoredEffect | "missing";

export type GrantState = {
  role: ReconcileRole;
  effect: GrantEffect;
  tracked: boolean;
};

export type ReconcileResult =
  | { ok: true; grants: GrantState[] }
  | { ok: false; reason: "unexpected_effect"; grants: GrantState[] };

export type RollbackResult = {
  grants: GrantState[];
  preservedChanged: Array<{ role: ReconcileRole; effect: StoredEffect }>;
};

const ROLES: ReconcileRole[] = ["ADMIN", "CS"];

export function absentGrants(): GrantState[] {
  return ROLES.map((role) => ({ role, effect: "missing", tracked: false }));
}

export function reconcileDocTaskManage(grants: GrantState[]): ReconcileResult {
  const unexpected = grants.some((grant) => grant.effect !== "missing" && grant.effect !== "manage");
  if (unexpected) {
    return { ok: false, reason: "unexpected_effect", grants };
  }
  return {
    ok: true,
    grants: grants.map((grant) =>
      grant.effect === "missing" ? { role: grant.role, effect: "manage", tracked: true } : grant,
    ),
  };
}

export function rollbackDocTaskManage(grants: GrantState[]): RollbackResult {
  const preservedChanged = grants.flatMap((grant) => {
    if (!grant.tracked || grant.effect === "manage" || grant.effect === "missing") {
      return [];
    }
    return [{ role: grant.role, effect: grant.effect }];
  });
  return {
    preservedChanged,
    grants: grants.map((grant) =>
      grant.tracked && grant.effect === "manage"
        ? { role: grant.role, effect: "missing", tracked: false }
        : grant,
    ),
  };
}
