# Development roadmap

**Status:** Items 1 through 6, voyage replacement (SS-10), and eligible Monthly Pool deletion (SS-15 Option C) are **CLOSED / IMPLEMENTED** in the working tree and are not committed. Latest verification is **PASS WITH LIMITATIONS** in `31-phase-2-final-implementation.md`. The historical sketch below is not the active plan.
**Date:** 2 December 2026

## Current plan

The active design is the Monthly Pool confirmed on 6 December 2026. Requirements §6.7, the Coast Document, Vessel Tables, and the same-record booking conversion are not milestones. FD-R01 is not an open conflict.

These corrections do not make the system implementation-ready. No milestone below authorizes a migration or an API.

When implementation is later authorized, the order is:

1. Monthly Pool creation and agreed-quantity changes, with append-only history. No coast document and no vessel table.
2. Spare Booking, all-or-nothing Reserve, and all-or-nothing Confirm. Confirm changes existing Reserved allocations and does not convert the Spare Booking into an Actual Booking.
3. Transaction history reads for Super Admin, Admin, CS, and DOC through the existing `spare_space.view` view-level check. This does not wait on `SS-29` or on an as-of balance.
4. Pre-Confirm Spare Booking cancellation.
5. Explicit Release of one whole Reserved allocation or one whole Confirmed allocation. A Confirmed release does not wait for Actual Booking cancellation. Partial Release is not included.
6. Actual Booking cancellation only after its integration questions are answered. That blocked operation does not hold up items 1 through 5.

Items 1 through 5 do not depend on a superseded coast decision, a same-record conversion, `space_transactions`, or a unique Carrier + Destination + Month key. They also do not depend on Actual Booking integration.

## Historical sketch from 2 December 2026

The sections below are retained so the earlier milestone sketch can still be traced. They are not the active plan. Where they say coast, vessel table, `space_transactions`, same-record conversion, WC plus EC totals, history reads waiting on `SS-29`, or a still-open idempotency contract, the current plan controls.

## 1. Dependency picture

```mermaid
flowchart TD
  m0[M0 Decision approval]
  m1[M1 Carrier Vessel Voyage masters]
  m2[M2 Spare Space master]
  m3[M3 Ledger and availability]
  m4[M4 Allocation and release]
  m5[M5 Overview UI]
  m6[M6 Booking cancellation release]
  m0 --> m1
  m0 --> m3
  m1 --> m2
  m2 --> m3
  m3 --> m4
  m2 --> m5
  m3 --> m5
  m4 --> m6
```

M0 is documentation approval, which is this review's outcome once the open decisions are answered. It changes no code.

M1 can be specified as its own master-data phase. It is not Spare Space behavior. It is on this roadmap because Spare Space foreign keys need it (`SS-21`).

Historical sketch, not the plan: M5 can start its read-only list after M2 for agreed quantity and coast. The current plan has no coast breakdown.

M4 and M6 are not independent of the business rules. M2 is not independent of the master-data decision and the quantity unit.

## 2. M0 — Approve the register

| | |
|--|--|
| Scope | Mark each `SS-` item confirmed, rejected, or still deferred. No application change |
| Dependencies | This pack |
| Technical tasks | None in the repository |
| Decisions required | All items that a later milestone lists |
| Acceptance | Each milestone below has either an approved rule or an explicit deferral |
| Risks | Implementing from the PROPOSED column without an approval |
| Tests | None |

## 3. M1 — Reference masters

| | |
|--|--|
| Scope | Carrier, Vessel, and Voyage as masters defined in requirements §6.5. Destination only if `SS-13` puts it on Spare Space |
| Dependencies | `SS-21`. Carrier fields still need open question 6 before a carrier form is complete |
| Technical tasks | New module, migration, CRUD that matches existing API conventions, permission keys only after the matrix names who may edit Carrier, Vessel, and Voyage. That edit right is outside the current matrix |
| Decisions required | `SS-21`. Matrix cells for master edits. Open question 6 for carrier fields |
| Acceptance | Voyage number is unique per vessel. A voyage can be stored without ETD. A vessel has one carrier. No spare-space table yet |
| Risks | Inventing carrier fields. Granting CS or DOC master edits that are **ยังไม่ระบุ** |
| Tests | Uniqueness, the optional ETD, and authorization against the new matrix cells |

This milestone is independent of allocation rules. It is not independent of the permission gap for master edits.

## 4. M2 — Spare Space master

| | |
|--|--|
| Scope | Historical sketch, not the plan: coast and vessel-table create and edit. Opening ledger row for the initial agreed quantity. No allocation |
| Dependencies | M1. `SS-01`, `SS-03`, `SS-16`, `SS-23`, `SS-30`. ETD column only with `SS-24` |
| Technical tasks | Proposed tables that this milestone needs, view and update guards, create and patch routes, list and detail UI |
| Decisions required | Those `SS-` items. `SS-04` if edit after a zero allocation is the only edit. `SS-27` if a status is included. `SS-32` if a reason is required on create |
| Acceptance | Criteria in `10-test-and-acceptance-criteria.md` for the master, excluding allocated figures |
| Risks | A unique index that uses unapproved dimensions. A destination foreign key added early |
| Tests | Authz matrix, validation, transaction rollback, version conflict |

M2 does not show Allocated or Available as business results beyond "allocated is zero because allocation is not in this milestone." Label that zero as "not allocated yet" only if the copy is approved. The API can return zeros.

## 5. M3 — Ledger and availability

| | |
|--|--|
| Scope | Agreed edits with history, ETD history if `SS-24` is approved, available calculation, concurrency on the agreed edit |
| Dependencies | M2. `SS-04`, `SS-12`, `SS-20`, `SS-32` |
| Technical tasks | `space_transactions` writes, overview totals for agreed and for zero allocations, reconciliation test |
| Decisions required | `SS-04`, `SS-09` is already confirmed, `SS-12`, `SS-20` |
| Acceptance | No quantity change without a ledger row. No negative available quantity. Old and new ETD stored when ETD editing is in scope |
| Risks | Writing history to `security_audit_events` |
| Tests | Pure calculator and database rollback tests |

Historical sketch, not the plan: history read stays out of M3 until `SS-29`. The current plan exposes transaction history to all four roles and does not wait on `SS-29`.

## 6. M4 — Allocation and release

| | |
|--|--|
| Scope | Historical sketch, not the plan: Reserve creates Reserved allocations while the record stays a Spare Booking. The same-record sentence in this cell, that Confirm converts the record, is superseded. The current plan keeps Confirm as a status change on existing allocations. Confirm is all-or-nothing (`SS-06`) and does not insert a second allocation |
| Dependencies | M3. `SS-05`, `SS-06`, `SS-17`, `SS-22`, `SS-26`, and `SS-34` are selected and still need formal design approval before implementation. Who may explicitly release, `SS-08`, and `SS-18` stay open. The `SS-34` fingerprint, key scope, wait limit, crash recovery, and result storage stay open |
| Technical tasks | One booking record, an all-or-nothing Reserve insert, and a Confirm that validates the existing Reserved rows and updates those rows and the record stage. No expiry column and no scheduled expiry job. Retain the idempotency key, payload fingerprint, and original result permanently. Do not choose the store or the hash in this milestone |
| Decisions required | Formal design approval of the selected rules. `SS-26` selects no automatic expiry. Who may explicitly release is still open |
| Acceptance | Draft creates nothing. Reserve creates every requested Reserved allocation or none, and a success reduces available space once. Confirm keeps the record id, changes status only, and does not add a row or reduce available space again. A failed Confirm leaves Reserved unchanged |
| Risks | Treating Confirm as the insert of a new allocation. Deducting available space on Confirm. Adding an expiry timer. Treating pre-Confirm cancellation as the explicit Release |
| Tests | The Reserve and Confirm scenarios in `10-test-and-acceptance-criteria.md`. A new repeated Reserve is rejected. The same key and the identical payload return the original result and do not execute again. Do not assert an HTTP status for the key |

Historical sketch, not the plan: M4 does not wait for a separate Booking module. The sentence that the Actual Booking is the converted record is superseded. The current plan keeps the entities separate and leaves the link unresolved.

## 7. M5 — Overview and filters

| | |
|--|--|
| Scope | Historical sketch, not the plan: overview screen and coast breakdown. The current plan has no coast breakdown |
| Dependencies | M2 for a list. M3 for honest allocated and available figures. Filter decisions `SS-13`, `SS-24`, `SS-33` |
| Technical tasks | `getSpaceOverview`, list filters, cards, empty and error states |
| Decisions required | `SS-31` for copy. Filter decisions for any filter beyond coast |
| Acceptance | WC plus EC equals the grand total for the same filter. Error is not shown as zero |
| Risks | A browser-side formula that drifts from the API |
| Tests | API totals and a component test for loading, error, and empty |

The list portion can proceed beside M3. The allocated cards wait for M3.

## 8. M6 — Booking integration

| | |
|--|--|
| Scope | Historical sketch, not the plan: cancellation of a converted same-record booking. That conversion is superseded. Actual Booking cancellation stays blocked in the current plan |
| Dependencies | M4. A confirmed permission for who may cancel. Other Booking statuses remain requirements open questions 4 and 5. `SS-22` does not require a second booking table |
| Technical tasks | In the cancel transaction, release the linked active allocations and write history. Do not give DOC a space update. Do not add a cancellation permission key |
| Decisions required | Who may cancel remains unresolved. Open questions 4 and 5 for other Booking transitions. `SS-07` selects the linked release and the repeated-command rejection, pending formal design approval. `SS-34` selects the key rules and does not replace that business rejection |
| Acceptance | Cancellation scenarios in `10-test-and-acceptance-criteria.md`: linked Reserved release, linked Confirmed release, unlinked Reserved left in place, other Bookings left unchanged, and a rejected second command |
| Risks | Treating a same-key retry as a new cancellation. Treating a different key as a retry. Expanding DOC permissions. Releasing unlinked allocations or allocations of another record |
| Tests | A new cancellation of an already Cancelled Booking is rejected and available space does not rise again. The same key and the identical payload return the original result and do not release again |

M6 is not part of a Spare Space master milestone. The requirements roadmap places Booking after Spare Space. The cancel rule still has to be implemented where Booking is implemented, or space will not return.

## 9. Suggested approval order

Historical sketch, not the plan. The current plan does not wait on these superseded gates:

1. Historical sketch: `SS-21` remains open in this old list. The masters now exist. `SS-22` same-record conversion is not the design. It does not authorize a migration.
2. `SS-05` and `SS-06` are selected and await formal design approval. Reserve creates Reserved allocations and is all-or-nothing. Confirm validates those allocations, transitions them, and is all-or-nothing. Partial confirmation is cancelled.
3. `SS-01`, `SS-03`, `SS-16`, and `SS-30`, because they define the master row.
4. `SS-29` before any history screen.
5. Historical list. `SS-04`, `SS-11` through `SS-14`, `SS-24`, and `SS-25` stay in this sketch with the status they had when the sketch was written. `SS-10` and `SS-15` are **CLOSED / IMPLEMENTED** and are not still-open items in that range. `SS-26` is selected as no automatic expiry and awaits formal design approval in this historical list.

## 10. Independent work

| Work | Independent of allocation rules |
|------|---------------------------------|
| M0 answers | Yes |
| M1 masters | Yes, once master edit permissions and carrier fields are decided |
| M2 master without allocation numbers | Yes, after M0 items for the master and after M1 |
| M3 availability | The active set is selected in `SS-06` and still needs formal design approval. Agreed-only history can proceed before that approval |
| M4 allocation | No |
| M5 coast list | Partly. Totals wait on M3 |
| M6 booking cancel | No |
