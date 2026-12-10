import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyDraftPatch,
  applyTaskPatch,
  buildDraft,
  cancelTask,
  createHistory,
  draftChanges,
  emptyContact,
  newTasks,
  parseFreightListQuery,
  snapshotFromContact,
  taskChanges,
  type BookingFields,
  type ContactRecord,
} from "./freight-booking.rules";

const customerContact: ContactRecord = {
  id: "10000000-0000-4000-8000-000000000011",
  parentType: "customer",
  parentId: "10000000-0000-4000-8000-000000000001",
  contactName: "Ada",
  email: "ada@act.local",
  phone: "021111111",
};

function lookup(id: string): ContactRecord | undefined {
  return id === customerContact.id ? customerContact : undefined;
}

function draft(): BookingFields {
  return {
    bookingNumber: null,
    customerId: customerContact.parentId,
    voyageId: "10000000-0000-4000-8000-000000000021",
    shipperId: null,
    consigneeId: null,
    customerContact: emptyContact(),
    shipperContact: emptyContact(),
    consigneeContact: emptyContact(),
  };
}

describe("freight booking rules", () => {
  it("creates a draft from customer and voyage with an optional number", () => {
    const created = buildDraft({ customerId: customerContact.parentId, voyageId: draft().voyageId, bookingNumber: "  " }, lookup);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.next.bookingNumber).toBeNull();
    expect(createHistory(created.next).map((change) => change.fieldName)).toEqual(["status", "customerId", "voyageId"]);
  });

  it("copies name, email, and phone and rejects a contact from another master", () => {
    const created = buildDraft({
      customerId: customerContact.parentId,
      voyageId: draft().voyageId,
      bookingNumber: " AFDS-100 ",
      customerContactId: customerContact.id,
    }, lookup);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.next.bookingNumber).toBe("AFDS-100");
    expect(created.next.customerContact).toEqual(snapshotFromContact(customerContact));
    const mismatch = buildDraft({
      customerId: "10000000-0000-4000-8000-000000000099",
      voyageId: draft().voyageId,
      customerContactId: customerContact.id,
    }, lookup);
    expect(mismatch).toEqual({ ok: false, message: "Contact does not belong to the selected master" });
  });

  it("keeps the stored snapshot when the contact master later changes", () => {
    const current = draft();
    current.customerContact = { id: customerContact.id, name: "Ada", email: "old@act.local", phone: "020000000" };
    const changedMaster = { ...customerContact, email: "new@act.local", phone: "029999999" };
    const updated = applyDraftPatch(current, { bookingNumber: "AFDS-100" }, () => changedMaster);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.next.customerContact).toEqual(current.customerContact);
  });

  it("clears a contact when its parent changes and does not reopen a cancelled task from a task patch", () => {
    const current = draft();
    current.customerContact = snapshotFromContact(customerContact);
    const cleared = applyDraftPatch(current, { customerId: "10000000-0000-4000-8000-000000000088" }, lookup);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.next.customerContact).toEqual(emptyContact());
    expect(draftChanges(current, cleared.next).some((change) => change.fieldName === "customerContactName")).toBe(true);
    const task = newTasks()[0];
    if (!task) return;
    const completed = applyTaskPatch(task, { status: "completed", documentNumber: "SI-1" }, "actor", "2026-12-06T15:00:00.000Z");
    expect(completed.completedByUserId).toBe("actor");
    expect(taskChanges(task, completed).some((change) => change.fieldName === "status")).toBe(true);
    const pending = applyTaskPatch(completed, { status: "pending" }, "actor", "2026-12-06T16:00:00.000Z");
    expect(pending.completedAt).toBeNull();
    expect(cancelTask(completed).status).toBe("cancelled");
  });

  it("parses the list query and describes the database constraints", () => {
    expect(parseFreightListQuery({})).toEqual({ ok: true, q: null, status: null, page: 1, limit: 20 });
    expect(parseFreightListQuery({ status: "confirmed" }).ok).toBe(false);
    const sql = readFileSync(
      resolve(process.cwd(), "prisma/migrations/20261206210000_freight_booking_foundation/migration.sql"),
      "utf8",
    );
    expect(sql).toContain("WHERE \"status\" <> 'cancelled' AND \"booking_number\" IS NOT NULL");
    expect(sql).toContain("freight booking history is append-only");
    expect(sql).not.toContain("allocations");
    expect(sql).not.toContain("spare_bookings");
    expect(sql).not.toContain("monthly_pools");
    const service = readFileSync(resolve(process.cwd(), "src/freight-bookings/freight-bookings.service.ts"), "utf8");
    expect(service).not.toContain("cancel.command");
    expect(service).not.toContain("allocations");
    expect(service).not.toContain("spare_bookings");
    expect(service).not.toContain("actual_bookings");
    expect(service).not.toContain("monthly_pools");
    expect(sql).toContain("'reserve'");
    expect(sql).toContain("'voyage_replacement'");
    expect(sql).toContain("'freight_booking_cancel'");
    const created = service.slice(service.indexOf("private async executeCreate"), service.indexOf("private async executeUpdate"));
    expect(created.indexOf("insertBooking")).toBeGreaterThan(-1);
    expect(created.indexOf("insertBooking")).toBeLessThan(created.indexOf("insertContainer"));
    expect(created.indexOf("insertContainer")).toBeLessThan(created.indexOf("insertTrackingState"));
    expect(created.indexOf("insertTrackingState")).toBeLessThan(created.indexOf("insertTask"));
    expect(created).toContain("for (const task of newTasks())");
    expect(service).toContain("normalize_container_number");
    expect(service).toContain("operation: \"freight_booking_create\"");
    expect(service).toContain("claim_released_at");
    expect(service).not.toContain("tracking_event_create");
  });
});
