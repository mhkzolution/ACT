import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSIGNED_SOURCE,
  createChanges,
  deleteChanges,
  mutationAllowed,
  parseCutoffInstant,
  updateChanges,
} from "./cutoff.rules";

describe("cut-off rules", () => {
  it("stores a UTC instant and rejects a date without a time", () => {
    expect(parseCutoffInstant("2026-12-20T10:00:00.000Z")).toBe("2026-12-20T10:00:00.000Z");
    expect(parseCutoffInstant("2026-12-20T17:00:00.000+07:00")).toBe("2026-12-20T10:00:00.000Z");
    expect(parseCutoffInstant("2026-12-20")).toBeNull();
  });

  it("records create, update, and delete history without letting the caller choose the source", () => {
    expect(ASSIGNED_SOURCE).toBe("manual");
    expect(createChanges({ cutoffType: "cy", cutoffAt: "2026-12-20T10:00:00.000Z" })).toEqual([
      { fieldName: "cutoffType", previousValue: null, newValue: "cy" },
      { fieldName: "cutoffAt", previousValue: null, newValue: "2026-12-20T10:00:00.000Z" },
    ]);
    const current = { cutoffType: "cy" as const, cutoffAt: "2026-12-20T10:00:00.000Z" };
    expect(updateChanges(current, current)).toEqual([]);
    expect(updateChanges(current, { cutoffType: "vgm", cutoffAt: current.cutoffAt })).toEqual([
      { fieldName: "cutoffType", previousValue: "cy", newValue: "vgm" },
    ]);
    expect(deleteChanges(current, "2026-12-21T00:00:00.000Z")).toEqual([
      { fieldName: "cutoffType", previousValue: "cy", newValue: null },
      { fieldName: "cutoffAt", previousValue: "2026-12-20T10:00:00.000Z", newValue: null },
      { fieldName: "deletedAt", previousValue: null, newValue: "2026-12-21T00:00:00.000Z" },
    ]);
  });

  it("allows a mutation only while the voyage is active", () => {
    expect(mutationAllowed("active")).toBe(true);
    expect(mutationAllowed("inactive")).toBe(false);
  });

  it("describes duplicate types, manual source, and the retained idempotency operations", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "prisma/migrations/20261206220000_voyage_cutoff_foundation/migration.sql"),
      "utf8",
    );
    expect(sql).toContain('CREATE INDEX "voyage_cutoffs_voyage_id_cutoff_type_idx"');
    expect(sql).not.toContain("UNIQUE");
    expect(sql).toContain("CREATE TYPE \"cutoff_source\" AS ENUM ('manual', 'system')");
    expect(sql).toContain("voyage cutoff history is append-only");
    expect(sql).toContain("'freight_booking_cancel'");
    expect(sql).toContain("'cutoff_create'");
    expect(sql).toContain("'cutoff_delete'");
    expect(sql).not.toContain("notification");
    const service = readFileSync(resolve(process.cwd(), "src/cut-offs/cut-offs.service.ts"), "utf8");
    expect(service).toContain("ASSIGNED_SOURCE");
    expect(service).not.toContain("'system'");
    expect(service).toContain("FOR UPDATE");
    expect(service).toContain("Voyage is inactive");
    expect(service).not.toContain("notification");
    expect(service).not.toContain("allocations");
    expect(service).not.toContain("freight_bookings");
  });
});