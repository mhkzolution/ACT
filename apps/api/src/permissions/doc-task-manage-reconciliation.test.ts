import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_ROLE_ID,
  CS_ROLE_ID,
  DOC_TASK_MANAGE_MIGRATION,
  DOC_TASK_PERMISSION_ID,
  absentGrants,
  reconcileDocTaskManage,
  rollbackDocTaskManage,
  type GrantState,
} from "./doc-task-manage-reconciliation";

const migrationSql = readFileSync(
  resolve(process.cwd(), "prisma/migrations/20261206200000_doc_task_manage_admin_cs/migration.sql"),
  "utf8",
);

const phase1Sql = readFileSync(
  resolve(process.cwd(), "prisma/migrations/20261201160000_phase_1b1_permission_foundation/migration.sql"),
  "utf8",
);

function grant(role: GrantState["role"], effect: GrantState["effect"], tracked = false): GrantState {
  return { role, effect, tracked };
}

describe("doc_task.manage reconciliation", () => {
  it("inserts both grants when both are absent", () => {
    const result = reconcileDocTaskManage(absentGrants());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.grants).toEqual([
      grant("ADMIN", "manage", true),
      grant("CS", "manage", true),
    ]);
  });

  it("inserts only the missing CS grant when ADMIN already has manage", () => {
    const result = reconcileDocTaskManage([
      grant("ADMIN", "manage", false),
      grant("CS", "missing", false),
    ]);
    expect(result).toEqual({
      ok: true,
      grants: [grant("ADMIN", "manage", false), grant("CS", "manage", true)],
    });
  });

  it("inserts only the missing ADMIN grant when CS already has manage", () => {
    const result = reconcileDocTaskManage([
      grant("ADMIN", "missing", false),
      grant("CS", "manage", false),
    ]);
    expect(result).toEqual({
      ok: true,
      grants: [grant("ADMIN", "manage", true), grant("CS", "manage", false)],
    });
  });

  it("inserts nothing when both grants already exist", () => {
    const existing = [grant("ADMIN", "manage", false), grant("CS", "manage", false)];
    expect(reconcileDocTaskManage(existing)).toEqual({ ok: true, grants: existing });
  });

  it("fails without changes when an effect is not manage", () => {
    const existing = [grant("ADMIN", "deny", false), grant("CS", "missing", false)];
    expect(reconcileDocTaskManage(existing)).toEqual({
      ok: false,
      reason: "unexpected_effect",
      grants: existing,
    });
  });

  it("does not add a second tracking row on rerun", () => {
    const first = reconcileDocTaskManage(absentGrants());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(reconcileDocTaskManage(first.grants)).toEqual(first);
  });

  it("rolls back only grants this migration inserted", () => {
    const applied = reconcileDocTaskManage(absentGrants());
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(rollbackDocTaskManage(applied.grants)).toEqual({
      grants: absentGrants(),
      preservedChanged: [],
    });
  });

  it("preserves a pre-existing manage grant on rollback", () => {
    const applied = reconcileDocTaskManage([
      grant("ADMIN", "manage", false),
      grant("CS", "missing", false),
    ]);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(rollbackDocTaskManage(applied.grants)).toEqual({
      grants: [grant("ADMIN", "manage", false), grant("CS", "missing", false)],
      preservedChanged: [],
    });
  });

  it("preserves a tracked grant whose effect changed", () => {
    const changed = [grant("ADMIN", "view", true), grant("CS", "manage", true)];
    expect(rollbackDocTaskManage(changed)).toEqual({
      grants: [grant("ADMIN", "view", true), grant("CS", "missing", false)],
      preservedChanged: [{ role: "ADMIN", effect: "view" }],
    });
  });

  it("keeps the migration SQL aligned with the ownership rules", () => {
    expect(migrationSql).toContain(DOC_TASK_MANAGE_MIGRATION);
    expect(migrationSql).toContain(DOC_TASK_PERMISSION_ID);
    expect(migrationSql).toContain(ADMIN_ROLE_ID);
    expect(migrationSql).toContain(CS_ROLE_ID);
    expect(migrationSql).toContain('pg_advisory_xact_lock');
    expect(migrationSql).toContain("unexpected effect");
    expect(migrationSql).toContain("ON CONFLICT");
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS");
    expect(migrationSql).not.toContain("10000000-0000-4000-8000-000000000001");
    expect(migrationSql).not.toContain("10000000-0000-4000-8000-000000000004");
    expect(migrationSql).not.toContain("SELECT \"doc_task_manage_reconciliation_rollback\"()");
    expect(phase1Sql).not.toContain("doc_task_manage_reconciliation");
  });
});
