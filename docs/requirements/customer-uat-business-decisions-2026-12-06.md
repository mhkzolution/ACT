# Customer UAT business decisions

**Status:** Authoritative current record of the eleven business decisions approved on 6 December 2026 for the first customer UAT.\
**Approval:** The user explicitly approved all eleven decisions on 6 December 2026.\
**Permission source of truth:** `docs/requirements/permission-matrix.md`. This record does not add a permission key.\
**Earlier specification:** `docs/requirements/requirements-and-architecture.md` remains the companion specification. Sentences there that these decisions qualify are kept and labeled. They are not rewritten as if this approval had always existed.\
**Technical design:** `docs/architecture/customer-uat-technical-design.md`. That design records these decisions. OD-CO-01 and FD-S17 were closed on 8 December 2026. Section 11 of that design records the Customer UAT execution on the same date: Cut-off History and Actual Booking cancellation are PASS WITH CONDITIONS. That result is not full browser coverage and does not authorize deployment. BR-01 to BR-22 are the approved FD-S18 rule set. Decisions A, B, C, and D on 8 December 2026 clarify that set. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The other open decisions stay open.

No rationale was recorded separately from the decision statements. This document does not invent one.

## How to read the categories

| Category | Meaning |
|----------|---------|
| Previously approved requirement | A rule that already existed and stays in force |
| Newly approved decision | One of FB-01 through FB-07 or CO-01 through CO-04 |
| Deferred scope | Named work that is outside the first UAT |
| Open decision | Still not approved. Implementation must not invent it |

## Previously approved requirements

These stay in force. The new decisions do not replace them.

- Customer, Shipper, and Consignee are separate masters.
- A Contact belongs to exactly one master record.
- A Booking requires Customer, Shipper, Consignee, and their respective Contacts.
- AFDS Our Booking No is entered manually.
- A Draft can be saved with only Customer and Vessel/Voyage, and without a Booking Number.
- Cancellation requires a reason. The cancelled record is retained and is not deleted.
- DOC is read-only for Booking.
- Cut-off types are CY, SI/eSI, and VGM.
- All four roles can create, edit, and delete Cut-off on an active Voyage.
- DOC is read-only for Destination. Cut-off permission does not grant a Destination action.
- Existing Master Data and Spare Space requirements remain, including SS-10 and SS-15.
- Import/Export is not part of the first UAT.

## Newly approved decisions

### FB-01 — Booking status

**Statement.** The first UAT has only Draft and Cancelled. No other Booking status is approved. A transition out of Draft is outside this scope until a later approval.

**Scope.** Creating and keeping a Draft, and recording Cancelled when a Booking is cancelled.

**Exclusions.** Any status other than Draft and Cancelled. Any rule for leaving Draft. Requirements open question 4 stays open for that transition. Open question 5 stays open.

### FB-02 — Booking snapshot

**Statement.** Store Contact Name, Email, and Phone separately from Contact Master. Store one snapshot for the Customer Contact, one for the Shipper Contact, and one for the Consignee Contact. Keep the live foreign keys to the related master records. Do not add a Vessel Code Snapshot.

**Scope.** The three contact snapshots and the live master references.

**Exclusions.** Vessel Code Snapshot remains open question 8. A later edit of Contact Master does not change a snapshot already stored on a Booking. This decision does not list any other snapshot field.

### FB-03 — Booking Number uniqueness

**Statement.** A Booking Number on a non-cancelled Booking is unique. After a Booking is Cancelled, that number may be used on a new Booking record. Reuse never reopens the cancelled record.

**Scope.** Uniqueness among Bookings that are not Cancelled, and the new-record rule for reuse.

**Exclusions.** This does not delete or edit the cancelled record.

### FB-04 — Booking cancellation permission

**Statement.** SUPER_ADMIN, ADMIN, and CS may cancel a Freight Booking. DOC cannot cancel. Cancellation requires a reason and stores the actor and the time. Use the existing Booking edit permission. Do not add a permission key.

**Scope.** Freight Booking cancellation only.

**Exclusions.** This does not decide Actual Booking cancellation. That actor is FD-S17, closed on 8 December 2026. DOC Task permission does not grant cancellation.

### FB-05 — Return space immediately

**Statement.** Cancelling a Freight Booking does not release Spare Space allocations. It does not create a Spare Booking or an Allocation. Spare Space stays an independent workflow.

**Scope.** The space effect of Freight Booking cancellation.

**Exclusions.** Freight Booking is not integrated with Spare Space. SS-10 and SS-15 are unchanged. The earlier requirements sentence that cancellation returns space immediately is qualified by this decision for Spare Space: the first UAT does not apply that sentence to Spare Space allocations.

### FB-06 — DOC Tasks permissions

**Statement.** SUPER_ADMIN, ADMIN, CS, and DOC may view and manage DOC Tasks. Creating a Booking creates SI, VGM, and B/L tasks. A task change does not change Booking status. DOC Task permission does not let DOC edit or cancel a Booking.

**Scope.** View and manage of those three task types, including tasks created with a Draft.

**Exclusions.** No new permission key. Task status does not become a Booking status. Notification delivery is not included.

### FB-07 — Booking history

**Statement.** Every role that may view a Booking may view its history. History is append-only through normal application behavior.

**Scope.** Freight Booking history for the same roles as Booking view.

**Exclusions.** No separate history permission key. This does not decide Spare Space history. Cut-off history viewers are OD-CO-01, closed on 8 December 2026.

### CO-01 — Duplicate cut-off types

**Statement.** One Voyage may have more than one Cut-off of the same type. Each Cut-off is an independent record. Do not constrain `(voyage_id, type)` as unique.

**Scope.** CY, SI/eSI, and VGM records on a Voyage.

**Exclusions.** This does not require a second record of the same type. A Voyage may still have all types, some types, or none.

### CO-02 — Cut-off history source

**Statement.** Source is `MANUAL` for a user-originated change and `SYSTEM` for a system-originated change. The application assigns the source. The user does not select it. History stores the previous value, the new value, the reason, the actor, the timestamp, and the source. History is append-only.

**Scope.** Cut-off revision history.

**Exclusions.** No other source value is approved.

### CO-03 — Inactive Voyage

**Statement.** Cut-off on an inactive Voyage can be viewed. Create, edit, and delete are denied on an inactive Voyage for every role.

**Scope.** The existing Cut-off actions, limited by Voyage status.

**Exclusions.** This does not change Destination permissions. It does not add a Cut-off view key. On an active Voyage, all four roles can still create, edit, and delete.

### CO-04 — Notifications and reminders

**Statement.** The Notification Center, email, LINE, and the 7/3/1 reminders are deferred from the first UAT. Cut-off create, edit, delete, history, and the Voyage detail section stay in scope. The application must not indicate that a notification or a reminder was sent.

**Scope.** Deferral of delivery only.

**Exclusions.** The notification-settings permission row is unchanged. CS and DOC remain **ยังไม่ระบุ** for that settings row. Import/Export is a separate deferral and is not part of this decision.

### OD-CO-01 — Cut-off history viewers

**Status.** DECIDED / CLOSED on 8 December 2026.

**Statement.** SUPER_ADMIN, ADMIN, CS, and DOC may view Cut-off history.

**Scope.** Read access to Cut-off history for an active Voyage and for an inactive Voyage.

**Exclusions.** No new permission key. Create, update, and delete stay on `cutoff.create`, `cutoff.update`, and `cutoff.delete`. Those write grants do not change. On an inactive Voyage, history stays readable and create, edit, and delete stay denied for every role. Spare Space history is not this decision. The permission matrix records this read. A soft-deleted Cut-off stays out of the active list, and its history stays readable by id.

### FD-S17 — Actual Booking cancellation actor

**Status.** DECIDED / CLOSED on 8 December 2026.

**Statement.** SUPER_ADMIN, ADMIN, and CS may cancel an Actual Booking. DOC may not.

**Scope.** The cancellation command. The API enforces the allow and the denial. Hiding a screen control is not the authorization.

**Exclusions.** No new permission key. DOC keeps the existing Actual Booking read access. A cancellation reason stays mandatory. The existing transaction, audit, history, and idempotency behavior stays. Quantity reduction remains FD-S18. Decision B on 8 December 2026 records that a New Quantity above zero keeps the Actual Booking Active. This exclusion does not change the FD-S17 cancellation command. Freight Booking cancellation remains FB-04. The permission matrix records this actor. The cancel route requires both `booking.update` and `spare_space.update` at manage.

### FD-S18 Decision A — Matched quantity

**Status.** Approved on 8 December 2026 for this point. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**Statement.** A reduction starts only when the Actual Booking quantity and the remaining Allocation quantity are equal. Actual Booking 10 with remaining Allocation 8 is not supported. Partial Release is not added to create a mismatched quantity. Each reduction uses the current matched quantity. Returned Quantity = Previous Quantity − New Quantity. Quantity already returned is not returned again.

**Scope.** The quantity-match precondition for an FD-S18 reduction. The record is `docs/phase-2-spare-space/33-fd-s18-business-rules-specification.md`.

**Exclusions.** Decision A does not itself decide whether the Actual Booking stays Active. Decisions B, C, and D on 8 December 2026 record that point. Decision A does not change FD-S17. It does not change whole-allocation Explicit Release. It does not add a permission key. It does not authorize technical design or implementation.

### FD-S18 Decision B — Actual Booking status

**Status.** Approved on 8 December 2026 as a clarification of approved BR-03, BR-04, BR-09, BR-19, and BR-22. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**Statement.** When New Quantity is greater than 0, the Actual Booking stays Active. When New Quantity is 0, the selected Actual Booking becomes Cancelled after a warning and a confirmation. If the user does not confirm, Actual Booking, Allocation, Available, and Reduction History stay unchanged. A reduction to 0 uses Cancellation Reason only. DOC may view Reduction History and may not submit the reduction.

**Scope.** The status outcome of an FD-S18 reduction. The record is `docs/phase-2-spare-space/33-fd-s18-business-rules-specification.md` section 9B.

**Exclusions.** It does not change FD-S17. It does not add a permission key. The FD-S18 business rules are CLOSED by user approval of BR-01 to BR-22 and Decisions A–D on 8 December 2026.

### FD-S18 Decision C — Reduction to Zero

**Status.** Approved on 8 December 2026 as a clarification of approved BR-12 and BR-20. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**Statement.** Reduction to Zero cancels only the selected Actual Booking, sets only that booking's linked Allocation to `released`, leaves other Actual Bookings unchanged, does not cancel the parent Spare Booking, and does not cascade. It stores Reduction History and uses that booking's Cancellation Reason. FD-S17 Full Cancellation is unchanged. The existing behavior in `docs/phase-2-spare-space/31-phase-2-final-implementation.md` still cancels the selected Actual Booking, cascade-cancels other active Actual Bookings on the same Spare Booking, releases remaining Reserved or Confirmed allocations, cancels the parent Spare Booking, and keeps the existing transaction, audit, history, and idempotency behavior.

**Scope.** The boundary between FD-S18 Reduction to Zero and the existing FD-S17 cancellation command.

**Exclusions.** This does not change FD-S17 behavior. It does not authorize implementation.

### FD-S18 Decision D — Allocation status and Returned Quantity

**Status.** Approved on 8 December 2026 as a clarification of the approved rule set and of Decision A. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**Statement.** New Quantity above 0 leaves the Allocation `confirmed`. New Quantity 0 sets that Allocation to `released`. Container Type, Allocation ID, and the Actual Booking link do not change. Returned Quantity = Previous Quantity − New Quantity and is the amount returned to Available for that event. `released` is an Allocation Status, not the name of that amount. Previously returned quantity is not returned again.

**Scope.** Terminology and allocation status for FD-S18. FD-S16 whole-allocation Explicit Release is unchanged.

**Exclusions.** This does not change FD-S16. The FD-S18 business rules are CLOSED by user approval of BR-01 to BR-22 and Decisions A–D on 8 December 2026.

## Deferred scope

- Notification Center, email, LINE, and 7/3/1 cut-off reminders (CO-04).
- Any Booking status other than Draft and Cancelled, and any transition out of Draft (FB-01).
- Import/Export, until the final development stage.
- Vessel Code Snapshot.

## Approved Spare Space rules

These seven rules are approved. The meaning is the approved rule in `docs/phase-2-spare-space/31-phase-2-final-implementation.md`. This record does not rewrite them.

| ID | Approved rule |
|----|----------------|
| SS-11 | Reserve requires the voyage carrier to match the pool carrier |
| SS-12 | An ETD change does not release or change allocation quantity or status |
| SS-14 | Agreed quantity cannot fall below reserved plus confirmed |
| SS-20 | No as-of balance |
| SS-24 | ETD comes from Voyage Master |
| SS-27 | No Monthly Pool active or inactive status |
| SS-31 | English UI, no language switcher |

## Open decisions preserved

These are not approved by this record.

- Vessel Code Snapshot (requirements open question 8, FD-S33).
- Any Booking status beyond Draft and Cancelled.
- Any transition out of Draft, and the validation of that transition (open questions 4 and 5, FD-S25, FD-S26).
- Freight Booking integration with Spare Space (FB-05 states that the integration is not approved).

## Role permission summary

No permission key is added. The 6 December rows are expressed by existing matrix cells. OD-CO-01 and FD-S17 are recorded in the permission matrix.

| Decision | Existing row | Existing key | Result |
|----------|--------------|--------------|--------|
| FB-04 | Booking แก้ไข | `booking.update` | SUPER_ADMIN, ADMIN, and CS manage, which includes Freight Booking cancellation. DOC stays ไม่มี |
| FB-06 | DOC Tasks ดำเนินงานและเปลี่ยนสถานะ | `doc_task.manage` | All four roles จัดการ. Admin and CS were **ยังไม่ระบุ** and are now จัดการ. No `doc_task.view` key, because every approved role manages tasks |
| FB-07 | Booking ดู | `booking.view` | History uses this row. No Booking history row and no history key |
| CO-03 | Cut-off เพิ่ม แก้ไข ลบ | `cutoff.create`, `cutoff.update`, `cutoff.delete` | Those keys stay the mutation grants on an active Voyage. Inactive-Voyage mutations are denied. View of the records is the CO-03 role rule, not a new key and not one of these write keys |
| OD-CO-01 | Cut-off history read rule | None. The list and detail read check is the four role codes | All four roles may read history, including a soft-deleted Cut-off. The active list still omits deleted rows |
| FD-S17 | Booking แก้ไข and Spare Space แก้ไข | `booking.update` and `spare_space.update` | SUPER_ADMIN, ADMIN, and CS have manage on both. DOC has ไม่มี on both. The matrix requires both grants |

The Phase 1 seed still omits `doc_task.manage` for ADMIN and CS. That seed was not changed in this documentation task. The matrix is the current grant. The seed difference is an implementation gap, not a second permission model.

Spare Space history viewers remain the separate 6 December confirmation recorded in `docs/phase-2-spare-space/08-authorization-matrix.md`. Cut-off history viewers are OD-CO-01. No new matrix cell was added.

## Relationship to earlier documents

- `docs/requirements/requirements-and-architecture.md` §§6.8–6.11 keep their earlier text and point here for the current UAT rule.
- `docs/architecture/phase-1-technical-design.md` keeps the Phase 1 seed table as a historical seed. It is not the current matrix.
- `docs/phase-2-spare-space/12-open-questions.md` keeps its remaining open rows. SS-10, SS-15, and the seven rules in the table above are not open.
- `docs/phase-2-spare-space/16-final-open-decisions.md` FD-S25, FD-S26, and FD-S33 stay open. FD-S17 is closed in that register by the 8 December decision above.
