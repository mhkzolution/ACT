# Business requirements

**Status:** Package 1 and Package 2 were confirmed on 6 December 2026. Requirements §6.7 is unchanged and is not the implementation structure.
**Date:** 2 December 2026

## 1. Product definition that is confirmed

Requirements section 6.7:

> Spare Space เป็นระบบบริหาร Space ที่บริษัทตกลงกับ Carrier เอง ไม่ใช่ยอดที่ Carrier อนุมัติให้จอง

Confirmed meaning:

- Spare Space records space the company agreed to reserve with the carrier.
- That quantity is not the quantity the carrier has approved for a booking.

The Phase 2 assignment uses the same definition for Space Quantity.

## 2. Confirmed functional scope

| ID | Rule | Source |
|----|------|--------|
| R-01 | Requirements §6.7 associates a Spare Booking with a Vessel/Voyage. That sentence is historical source text. The new design allocates by Monthly Pool + Voyage + Container Type | Requirements §6.7, retained. The implementation structure is the 6 December 2026 confirmation |
| R-02 | Requirements §6.7 separates space into WC and EC. The 6 December 2026 confirmation supersedes that structure for the new design with a Monthly Pool. The §6.7 sentences are kept | Requirements §6.7. Superseded for the new design by `03-business-rules-register.md` |
| R-03 | Requirements §6.7 says one Coast Document can contain many Vessel Tables. That structure is not the new design. The sentences are kept | Requirements §6.7. Superseded for the new design by the Monthly Pool confirmation |
| R-04 | ETD is operationally important. When ETD changes, the previous value and the new value are kept | Requirements §6.7 |
| R-05 | Agreed Space is the space the company agreed | Requirements §6.7 and the assignment |
| R-06 | Allocated Space is space that has been booked or held | Requirements §6.7 |
| R-07 | Available Space equals Agreed Space minus allocations that are still active | Requirements §6.7 |
| R-08 | The available calculation must not count the same quantity twice as both Reserved and Confirmed | Requirements §6.7 |
| R-09 | The system must prevent negative available quantity, over-allocation, concurrent allocation races, releasing the same space twice, and a quantity change that has no transaction history | Requirements §6.7 |
| R-10 | A booking is not deleted. Cancellation is the retained state | Requirements §6.8 and the permission-matrix business rules |
| R-11 | Cancelling a booking requires a reason, stores the actor and time, returns space immediately, and keeps allocation history | Requirements §6.8 |
| R-12 | Booking status transitions must be defined before booking implementation | Requirements §6.8 and open question 4 |
| R-13 | A Draft booking can be saved with Customer and Vessel/Voyage. Shipper, consignee, ETD, and space may be added later | Requirements §6.8 |
| R-14 | Booking stores a master reference and a snapshot. Later master edits do not rewrite that snapshot | Requirements §6.8 |
| R-15 | Super Admin, Admin, and CS have `spare_space.view` and `spare_space.update`. DOC has `spare_space.view` and is denied `spare_space.update` | Permission matrix and the Phase 1 seed |
| R-16 | Admin manages Spare Space the same way CS does for those confirmed cells | Permission matrix binding rule 1 |
| R-17 | DOC keeps read-only Booking access (`booking.view`) and cannot edit Booking (`booking.update` deny). Phase 2 does not add DOC permissions | Permission matrix and the Phase 2 assignment |
| R-18 | Carrier has many vessels. A vessel belongs to one carrier. A vessel has many voyages. A voyage belongs to one vessel. Voyage number is unique inside one vessel. A voyage may be created before it has an ETD | Requirements §6.5 |
| R-19 | Booking selects a voyage as its operational link | Requirements §6.5 and §6.8 |
| R-20 | Backend enforcement, audit of important changes, database constraints, and automated tests are standing development principles | Requirements §15 |

## 3. What the assignment adds, and where it does not yet decide a rule

The assignment asks the design to cover:

- Spare Space master: create, edit, carrier, vessel/voyage, ETD, destination, WC/EC, agreed quantity, lifecycle, duplicates, validation.
- Space overview: Agreed, Allocated, Available, with WC and EC breakdowns.
- Spare Booking whose allocation traces back to a source Spare Space record.
- Filters for carrier, vessel/voyage, ETD, and destination.
- A transaction history with actor, time, reason, and quantity changes.
- Separate permission discussion for view, create, update, allocation, release, and adjustment.

Those are in scope for the design. They are not all confirmed rules. Each unresolved piece is a decision in the register. In particular:

- Destination is named by the assignment as an operational attribute and as an overview filter. Requirements open question 2 still asks whether allocation is keyed by voyage plus container type, or also by destination. The assignment does not close that question. See `SS-13` and `SS-25`.
- The assignment says booking-related allocation rules must be documented before implementation. Draft, Reserve, and Confirm are selected in `SS-05` and `SS-22`. The Actual Booking release boundary is selected in `SS-07`. `SS-06` selects all-or-nothing confirmation and cancels partial confirmation. Confirm validates the existing Reserved allocations and does not deduct available space again. Reserve of every requested source is all-or-nothing. Pre-Confirm Spare Booking cancellation is selected in the 3 December 2026 register record. FD-S18 business rules are CLOSED by user approval on 8 December 2026.
- The assignment says not to treat `Available = Agreed - Allocated` as final until allocation and release are confirmed. The selected reading is `Available = Agreed - (Reserved + Confirmed)`. `SS-07` selects which of those active allocations an Actual Booking cancellation releases. The 6 December 2026 recovery is in `03-business-rules-register.md`. It does not close FD-R01.

## 4. Confirmed non-goals for this phase of work

- Do not implement Spare Space in this review.
- Do not expand DOC from read-only Spare Space into Spare Space management.
- Do not copy DOC's `deny` onto Super Admin. Super Admin's direct cells are `manage`.
- Do not treat a missing permission row as allow or deny. Requirements and the matrix call that state **ยังไม่ระบุ**.
- Do not invent Carrier field lists. Open question 6 is still open.
- Do not invent container types or a container-type master. Open question 1 is still open.
- `SS-26` selects no automatic reservation expiry, pending formal design approval. It does not select who may release a reservation.
- Do not build Booking, DOC Tasks, Cut-off, notifications, or import/export as part of the Spare Space design deliverable.

## 5. Source conflicts

### 5.1 Phase numbering

| Source | Statement |
|--------|-----------|
| This assignment | Phase 1 is closed. Phase 2 is Spare Space |
| Requirements §13 | Phase 2 is Master Data and CRM. Phase 3 is Spare Space. Phase 4 is Booking |

Both statements are recorded. `SS-21` asks which sequence is approved. The technical design does not create Carrier or Voyage tables under a Spare Space name in order to skip the conflict.

### 5.2 DOC access

| Source | Statement |
|--------|-----------|
| This assignment | DOC has no Spare Space management access, and keeps read-only Booking access |
| Permission matrix | DOC can view Spare Space and cannot edit it. DOC can view Booking and cannot edit it |

These match when "management" means create, update, allocate, release, and adjust. DOC view is already confirmed. Implementing that view is not an expansion of DOC. Removing DOC view would contradict the matrix. See `08-authorization-matrix.md`.

### 5.3 Carrier association

| Source | Statement |
|--------|-----------|
| This assignment | A space record is associated with the relevant Carrier and Vessel/Voyage |
| Requirements §6.5 | Carrier is reached through Vessel, and Vessel is reached through Voyage. Booking selects Voyage |

The association is confirmed. Whether Spare Space stores its own `carrier_id` is not confirmed. A stored carrier that can disagree with `voyage → vessel → carrier` needs a rule that does not exist. See `SS-33`.

### 5.4 ETD ownership

| Source | Statement |
|--------|-----------|
| Requirements §6.5 | ETD belongs to the voyage and may be absent when the voyage is created |
| Requirements §6.7 | Spare Space treats ETD as important and keeps the old and new value when it changes |
| Requirements §6.8 | A booking may receive ETD later, and the booking snapshot does not follow later master edits |

The requirement to keep old and new ETD is confirmed. Which record is the ETD that Spare Space tracks is not confirmed. See `SS-24`.

### 5.5 There is no booking status engine to reuse

The assignment says not to assume that existing booking statuses allocate space. The audit found no booking status implementation and no status list in the requirements beyond Draft as a save rule and Cancelled as the replacement for deletion. DOC task statuses Pending, Completed, and Cancelled are task statuses, not booking statuses.

R-11 is a confirmed cancel rule. It is not a map from every booking status to an allocation. The earlier `SS-22.1` same-record conversion is historical and is not the design. Spare Booking and Actual Booking are separate entities. Confirm does not convert one into the other. See `SS-05` and the 6 December 2026 confirmation.

## 6. Requirements that stay outside Spare Space even after approval

These remain governed by their own documents:

- User administration and the permission evaluation order.
- Destination import and export. Historical requirement, superseded for Destination history: the five-year destination field history. Current rule: Destination history is permanent, in requirements §6.6 and the permission matrix.
- Cut-off reminders and notification channels.
- Production network, CORS, VPN, and backup ownership (open questions 9–12).
- Historical open question 13: DOC Contact management. Current Contact Master rule: binding rule 6 in `docs/requirements/permission-matrix.md`. DOC may view Contacts and Contact details. DOC may not create, edit, change status, or view Contact history.

## 7. Functional areas requested by the assignment

| Area | Confirmed on 6 December 2026 | Still open |
|------|----------------------------|------------|
| A. Spare Space master | Monthly Pool, whole containers, `20GP`, `40DC`, `40HC`, integer quantities, immutable Destination | `SS-24`, `SS-27`, empty-pool hard delete |
| B. Allocation | Reserve, Confirm, whole Release, both cancellations, one pool to one Spare Booking, separate Actual Booking | Actual Booking link creation and Confirm reversal stay open. The Actual Booking actor is FD-S17, DECIDED / CLOSED. FD-S18 business rules are CLOSED on 8 December 2026 |
| C. Availability | `Available = Agreed - (Reserved + Confirmed)` for each container type | None of the formula |
| D. Transactions | Append-only history for agreed changes, allocations, and the five commands | `SS-14`, `SS-20` as-of balance |
| E. Overview | Carrier, Destination, and Month identify the pool. Voyage is an allocation | `SS-11` carrier mismatch, `SS-12` ETD effect |
| F. Access | Existing view and update keys. All four roles view transaction history. DOC cannot write | The formal matrix history cell is still blank |
