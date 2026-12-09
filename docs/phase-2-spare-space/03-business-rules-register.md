# Business rules register

**Status:** Package 1, Package 2, and the idempotency contract were confirmed on 6 December 2026. Older rows remain as traceability. A recommendation is not a confirmed rule unless this register says it was confirmed.
**Date:** 2 December 2026
**Selection update:** 3 December 2026. Directions marked **SELECTED / PENDING FORMAL DESIGN APPROVAL** record a chosen business direction. They are not marked implemented, and they are not formal design approval. The implementation request authorizes coding only where a selected rule has no remaining blocker. No Spare Space code is authorized by this register entry alone.

## Decisions recorded on 3 December 2026

The implementation request, confirmed in review, selects the following. Each item is **SELECTED / PENDING FORMAL DESIGN APPROVAL**. None is implemented.

**Monthly Pool.** This replaces the Coast Document and Vessel Table grain as the quantity model for implementation. A Monthly Pool is identified by Carrier, Destination, and Month, with quantity by Container Type. It holds Agreed quantity and Available quantity. Voyage allocation and allocation history belong to the pool. Destination is immutable after creation. There is no automatic expiry and no conversion between container types. An Agreed change requires a reason and an append-only history row. A reduction below Reserved plus Confirmed is rejected. An increase raises Available immediately. Hard delete of the pool is allowed only when it has no Voyage Allocation. Historical 3 December wording, superseded on 6 December 2026: the same pool may allocate to the same voyage more than once, as separate allocation records. The confirmation replaces that sentence with the allocation key Monthly Pool + Voyage + Container Type. A unique constraint on Carrier + Destination + Month is not approved. Requirements §6.7 still states WC/EC separation, a Coast Document, and Vessel Tables. That wording stays in the requirements document. It is not an unresolved conflict for the new design, and it is not the implementation structure.

**Pre-Confirm cancellation.** Cancelling a Spare Booking before Confirm releases all remaining Reserved allocations that belong to that Spare Booking. It does not release allocations that belong to another booking. The release history is append-only. The cancellation and the release require a reason.

**Historical balance (`SS-20`).** A user can read the balance at a selected past date and time, with the source events and booking references. The stated scopes are Spare Space record, Coast Document, Voyage, and Monthly Pool, with a Container Type breakdown. Display uses Asia/Bangkok. The time boundary is inclusive. Corrections are append-only events. Opening events and opening allocations are retained. A correction uses as-known-at-the-time semantics. `security_audit_events` is not the quantity ledger. DOC does not receive Historical Balance access. The Coast Document scope conflicts with the Monthly Pool replacement above. Which scopes remain after that replacement is not decided in this entry.

**Still not decided by this 3 December record.** The named permission-matrix text for Historical Balance and Space Allocation Error Logs. Partial cancellation of an active Actual Booking was not given a new sentence in the implementation request and stayed open in this 3 December record. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The container-type list, the integer unit, and the `SS-34` contract were confirmed later, on 6 December 2026. This paragraph does not reopen them. Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, and Contact masters were implemented later. Their field lists are not reopened here.

## Decision recovery — 6 December 2026

This recovery reads the requirements, this register, `12-open-questions.md`, `16-final-open-decisions.md`, and the implemented Carrier, Vessel, Voyage, Destination, and CRM masters. The Status column in the table below is the pre-confirmation trace. It is not the current status. The confirmation section after the table is the current Spare Space decision. `monthly_pool_references` is a Destination inactivation anchor. It stores no quantity and is not the Monthly Pool quantity model.

The 3 December 2026 Monthly Pool selection is the later direction for the quantity grain. Requirements §6.7 still states WC/EC, a Coast Document, and Vessel Tables. The recovery below did not close that conflict. The confirmation section after this table does. FD-R01 is not an unresolved conflict. §6.7 is not deleted and is not the implementation structure.

Two register sentences contradicted the 3 December Pre-Confirm selection and are corrected below. The business effect is the 3 December record. Partial cancellation of an active Actual Booking stayed open in that earlier correction. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The `SS-34` contract was confirmed later in this file and is not left open by this sentence.

| Decision ID | Business topic | Original source and section | Previously selected or confirmed value | Conflicting statements, if any | Current status | Implementation dependency | Required action |
|-------------|----------------|-----------------------------|-------------------------------|--------------------------------|----------------|---------------------------|-----------------|
| R-01 | Spare Booking parent | Requirements §6.7; `02-business-requirements.md` | A Spare Booking belongs to Vessel/Voyage | None with the Monthly Pool voyage allocation | CONFIRMED | Voyage Master exists | None |
| Quantity meaning | What the quantity is | Requirements §6.7 | Quantity ACT agreed to book with the carrier. Not carrier-approved booking capacity | None | CONFIRMED | None | None |
| R-05–R-08 | Agreed, allocated, available | Requirements §6.7 | Available subtracts active allocations and does not count one quantity as both Reserved and Confirmed | The exact active set is the `SS-06` reading | CONFIRMED for the principle. SELECTED for `Available = Agreed - (Reserved + Confirmed)` | `SS-06` | None for the principle |
| R-09, SS-09, SS-19 | Over-allocation and races | Requirements §6.7 | No negative available, no over-allocation, no concurrent over-allocation, no second release, no quantity change without history | The row lock is proposed, not confirmed | CONFIRMED for the outcome. The lock technique stays a technical proposal | A quantity row | None for the outcome |
| R-10, R-11 | Booking cancellation | Requirements §6.8 | Not deleted. Reason, actor, time, immediate return, allocation history | The matrix prose still omits the Actual Booking actor | CONFIRMED for the cancel effect. DECIDED / CLOSED for the Actual Booking actor on 8 December 2026. CLOSED for FD-S18 business rules on 8 December 2026 | `FD-S17`, `FD-S18` | FD-S17 is closed. BR-01 to BR-22 are the approved FD-S18 rule set. Decisions A, B, C, and D on 8 December 2026 clarify that set. FD-S18 business rules are CLOSED by user approval on 8 December 2026 |
| R-15–R-17, SS-28 | Spare Space permissions | Permission matrix | Super Admin, Admin, and CS manage view and update. DOC views and cannot update. Admin matches CS | Finer allocate, release, and adjust keys are not in the matrix | CONFIRMED for the two keys. OPEN for a split | Existing `spare_space.view` and `spare_space.update` | Do not add keys |
| R-18 | Carrier, Vessel, Voyage | Requirements §6.5; implemented masters | One carrier, many vessels. One vessel, many voyages. Voyage number unique inside one vessel. Voyage ETD may be absent | None | CONFIRMED | Implemented | None |
| FD-R01, SS-03, SS-23 | Quantity grain | Requirements §6.7; register, 3 December 2026 | §6.7: WC/EC, one Coast Document, many Vessel Tables. Later selection: Monthly Pool of Carrier, Destination, and Month, quantity by Container Type. No conversion between types. Destination immutable. Voyage allocations belong to the pool. Historical sentence, superseded: the same pool may allocate to the same voyage more than once. Carrier + Destination + Month is not a unique key | A schema cannot store both grains. `SS-03` and `SS-23` were never separately approved | Pre-confirmation trace: CONFLICT. Closed on 6 December 2026. Monthly Pool is the design. §6.7 stays unchanged and is not the implementation structure | Does not block the Monthly Pool design | None. This recovery no longer asks the owner to choose the old grain |
| SS-01 | Unit | Register; requirements do not name a unit | None. The pool says quantity by Container Type and no conversion between types | TEU would need a conversion the pool selection rejects | Pre-confirmation trace: OPEN. Confirmed on 6 December 2026 as a whole container count | No longer blocks the quantity column | None for this item |
| SS-02 | Container types | Requirements §14 question 1 | None. The pool quantity is by type, and no type list exists | None | Pre-confirmation trace: OPEN. Confirmed on 6 December 2026 as `20GP`, `40DC`, and `40HC` | No longer blocks a type column | None for this item |
| SS-30 | Numeric precision | Register | None. Floating point is rejected | Depends on `SS-01` | Pre-confirmation trace: OPEN. Confirmed on 6 December 2026 as integers | No longer blocks the column type | None for this item |
| SS-04 | Agreed edits | Register, 3 December 2026 | For the Monthly Pool: a reduction below Reserved plus Confirmed is rejected. An increase raises Available. Reason and append-only history are required | Other edit cases were not restated. `SS-04` body had remained pending | SELECTED for that pool sentence. OPEN for every other edit | FD-R01 and a numeric type | Do not extend the sentence |
| SS-13 | Destination on a pool | Register, 3 December 2026; Destination Master | Immutable after the pool is created. Another Destination is another pool | Coast Document destination remains inside FD-R01. Requirements question 2 is `SS-25` | SELECTED for the pool. CONFLICT for the coast grain | Destination Master exists | None beyond FD-R01 |
| SS-15 | Delete | Register, 3 December 2026; principle 6 | Hard delete of a pool only when it has no Voyage Allocation. History-row deletion was not selected | Principle 6 forbids deleting history. The pool sentence is narrower than deleting history | SELECTED for an empty pool. OPEN for history rows and for allocations | FD-R01 | Do not delete history rows |
| SS-16 | Duplicate key | Register, 3 December 2026 | Unique on Carrier + Destination + Month is not approved | No other key is approved | OPEN | Do not add that unique index | Owner names another key, or explicitly accepts surrogate identity only |
| SS-05 | Reserve and Confirm | Register | Reserve creates Reserved allocations and is all-or-nothing across requested sources. Historical same-record wording, not the design: Confirm converts the same record. Confirm does not deduct again. A new repeated Reserve and a second Confirm are rejected | An earlier Confirm-creates-rows reading is superseded. The same-record conversion is also superseded | Pre-confirmation trace: SELECTED, including same-record conversion. The confirmation keeps all-or-nothing Reserve and Confirm and does not convert the Spare Booking | Does not wait on the coast grain | Do not implement from the same-record sentence |
| SS-06 | Reserved and Confirmed | Register; requirements §6.7 | Both states are active. Confirm is all-or-nothing. Partial confirmation is cancelled. No reversal is selected | The active-sum reading is selected, not a §6.7 sentence of its own | SELECTED | `SS-05` | Reversal stays open and is not required for the first Confirm |
| SS-07 | Actual Booking release | Requirements §6.8; register, 2 December 2026 | Cancellation releases linked Reserved and linked Confirmed allocations once. A second cancellation command is rejected | The matrix prose still omits the actor | SELECTED for the release boundary. DECIDED / CLOSED for the actor on 8 December 2026. CLOSED for FD-S18 business rules on 8 December 2026 | `FD-S17`, `FD-S18` | BR-01 to BR-22 are the approved FD-S18 rule set. Decisions A, B, C, and D on 8 December 2026 clarify that set. FD-S18 business rules are CLOSED by user approval on 8 December 2026 |
| Pre-Confirm cancellation | Spare Booking release | Register, 3 December 2026 | Releases all remaining Reserved allocations of that Spare Booking, not another booking's allocations. Append-only history. Reason required | `SS-34` later said the effect was unresolved. The closing list said Spare Booking cancellation was not decided. Both are stale and are corrected in this recovery | SELECTED | `SS-34` technical contract. Explicit Release actor stays `SS-26` | Do not treat this effect as open |
| SS-08 | Reuse | `SS-07` arithmetic | A successful release increases Available once. No second increase | No separate reuse ban was selected | SELECTED for the arithmetic. No further policy | `SS-07` | Do not add a ban |
| SS-17 | Many sources | Register | One lifecycle record may allocate from many Spare Space records. Each allocation has one source | Cross-voyage split is not selected | SELECTED for many sources. OPEN for cross-voyage | Blocks multi-source Reserve | Owner allows or forbids sources on different voyages |
| SS-18 | Many bookings, one source | Register | Proposed only. The formula stops at Agreed quantity | Multiple voyage allocations from one pool are selected. That is not a decision that many Spare Bookings share one pool | OPEN | Blocks the allocation cardinality for bookings | Owner decides. Do not infer it from the voyage-allocation sentence |
| SS-22 | Same booking record | Register | Historical same-record wording, not the design: Spare Booking and Actual Booking are stages of one record. The 6 December confirmation keeps them as separate entities. Confirm does not convert the Spare Booking. Linkage of an Actual Booking id remains open | The same-record model is superseded | Pre-confirmation trace: SELECTED for one record. Not the design | Does not block Reserve or Confirm | Do not implement a conversion |
| SS-26 | Expiry | Requirements §14 question 3; register | No automatic expiry. Explicit Release returns quantity and keeps history | Who may release, whether one Release may be partial, and the request shape were open in this trace | Pre-confirmation trace. Later confirmed: whole Reserved or Confirmed allocation, Super Admin, Admin, and CS, no partial release, no Actual Booking cancellation required | Does not block the Release contract | None for this item |
| SS-34 | Idempotency | Register | Mandatory `Idempotency-Key` on Reserve, Confirm, explicit Release, Pre-Confirm cancellation, and Actual Booking cancellation. Same key and identical payload return the original result. A different payload is rejected. Concurrent identical requests wait. Key, fingerprint, and result are kept permanently | The technical contract was open in this trace | Pre-confirmation trace: OPEN for the technical contract. Confirmed on 6 December 2026. The 10-second wait is only the same key scope | The contract is specified. Actual Booking cancellation remains blocked for other reasons | None for the contract. Do not treat it as still open |
| SS-20 | Historical balance | Register, 3 December 2026 | As-of balance, source events, booking references, inclusive boundary, Asia/Bangkok, append-only corrections, opening events retained, as-known-at-the-time. DOC has no access. `security_audit_events` is not the ledger | The Coast Document scope in this record is not the active design. FD-R01 is closed. Whether an as-of balance is required stays open | OPEN for the as-of feature. The coast scope is not an active plan | Transaction history for all four roles is separately confirmed and does not wait on this row | Do not build an as-of screen. Do not treat the Coast Document as the implementation grain |
| SS-10 | Voyage change | Register | Historical selected value: none | Historical conflicting statement: Voyage Master can move a Voyage to another Vessel. The allocation effect is not selected | Historical trace: OPEN. Final status: **CLOSED / IMPLEMENTED**. `POST /api/v1/voyages/:sourceVoyageId/replacement` changes only `allocations.voyage_id`. It does not change the voyage vessel. See the SS-10 section | No longer blocks voyage reassignment of space | Historical required action, superseded: leave the effect undecided. The approved replacement command is implemented |
| SS-11, SS-33 | Carrier identity | Register; Voyage MD-07; Monthly Pool identity | Voyage carrier is derived through Vessel. The pool identity includes Carrier | A stored pool carrier can disagree with the voyage's current carrier. No mismatch rule exists | SELECTED that the pool stores its agreement carrier. OPEN for a later carrier mismatch. Voyage derivation stays CONFIRMED for Voyage | Carrier and Voyage masters exist | Do not make the pool carrier follow a later Vessel edit |
| SS-12, SS-24 | ETD | Requirements §6.7 and §6.5 | Old and new ETD are kept. Voyage stores ETD and its own history | Which ETD Spare Space tracks, and whether an ETD change releases allocations, are not selected | CONFIRMED for voyage ETD history. OPEN for a Spare Space ETD and for an allocation effect | Voyage Master | Do not add a Spare Space ETD column |
| SS-14 | Manual adjustment | Register | A quantity change without history is forbidden. The adjustment action is not selected | None | CONFIRMED for the history constraint. OPEN for the action | None | Do not add the action |
| SS-21 | Master dependency | Requirements §13; implemented schema | Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, and Contacts exist as masters. Booking does not | The old register sentence said those tables do not exist | CONFIRMED that the master dependency is satisfied. Booking is not a Spare Space prerequisite in this decision | Existing masters | Do not copy a master into Spare Space |
| SS-25 | Allocation dimensions | Requirements §14 question 2 | None | The pool puts Destination on the pool and Container Type on the quantity. That does not answer the allocation key | OPEN | Blocks Reserve dimensions | Owner decides. Do not infer the key |
| SS-27 | Space lifecycle | Register | None. Empty-pool hard delete is `SS-15` | Master active/inactive does not transfer | OPEN | A status column | Do not copy the Master lifecycle |
| SS-29 | History viewers | Permission matrix, "Not in this matrix" | **ยังไม่ระบุ** | DOC denial for Historical Balance cannot be expressed with `spare_space.view`, which DOC already has | OPEN | Blocks a history route | Do not copy Destination history grants |
| SS-31 | UI language | Shipped web `lang="en"` | None | Requirements text is bilingual | OPEN | Labels | English matches the shipped app. It is not a confirmed Spare Space rule |
| SS-32 | Reasons | Requirements §6.8; 3 December 2026 | Cancellation requires a reason. A Monthly Pool Agreed change requires a reason | Other Spare Space events are not listed | CONFIRMED for cancellation. SELECTED for a pool Agreed change. OPEN for every other event | `SS-04` | Do not require an unlisted reason |

Impact columns describe what would change if that option were later approved. They do not authorize a migration or an API.

| Status | Meaning |
|--------|---------|
| CONFIRMED | A cited source already states the rule |
| SELECTED / PENDING FORMAL DESIGN APPROVAL | Direction chosen for this design pack. Formal design approval and implementation approval are still open |
| PROPOSED | A technical option in this pack. It is not the selected business direction |
| PENDING CONFIRMATION | The rule is unknown. This pack does not invent it |

## Confirmed on 6 December 2026

The project owner confirmed Package 1, Package 2, and the technical idempotency contract on this date. This section is the Spare Space decision record for the rules it confirms. The recovery table above is the trace of what was open immediately before it. Where they differ, this section controls. Historical status on 6 December 2026: nothing in this section was implemented on that date. Current implementation status is in `31-phase-2-final-implementation.md`.

### Package 1 — Monthly Pool and quantity

CONFIRMED business rules:

- Monthly Pool replaces WC/EC, the Coast Document, and Vessel Tables for the new Spare Space design. Requirements §6.7 keeps its original wording for traceability and is not the implementation structure. `SS-03` and `SS-23` are not selected.
- A Monthly Pool is identified by Carrier, Destination, and Month. Destination is immutable. There is no unique constraint on Carrier + Destination + Month.
- The quantity is a whole container count. Storage is an integer. There are no fractional containers, no TEU conversion, and no conversion between container types.
- The only container types are `20GP`, `40DC`, and `40HC`.
- For each container type, `Available = Agreed - (Reserved + Confirmed)`. The same allocation is never in both states. Available cannot be negative. Allocation cannot exceed Agreed for that type. Concurrent requests cannot exceed Agreed. An Agreed change keeps transaction history. No manual adjustment action is added.
- A reduction of Agreed below Reserved plus Confirmed is rejected. An increase raises Available. That 3 December rule is confirmed with this formula. A reason remains required on an Agreed change after creation, from the 3 December record.
- The 3 December sentence that the same pool may allocate to the same voyage more than once is not selected. The allocation key below replaces it. The same voyage may appear twice on one pool only when the container types differ.

### Package 2 — Allocation and lifecycle

CONFIRMED business rules:

- One Monthly Pool is linked to at most one Spare Booking. After the link exists, another Spare Booking cannot use that pool.
- One Spare Booking may use multiple Voyages. Every Voyage on that Spare Booking belongs to the same Monthly Pool.
- Allocation key: Monthly Pool + Voyage + Container Type. Destination is inherited from the pool and is not stored again on the allocation.
- Reserve creates Reserved allocations and is all-or-nothing. There is no partial reservation and no automatic expiry.
- Confirm changes those existing Reserved allocations to Confirmed. It does not insert another allocation and does not deduct the quantity again. The 6 December sentence says partial confirmation cancels the remaining unconfirmed portion according to the previously confirmed rules. Those rules, `SS-06`, say partial confirmation is not a supported outcome and Confirm is all-or-nothing. This design applies that reading: a successful Confirm leaves no Reserved allocation on that Spare Booking, and a Confirm that cannot transition every Reserved allocation is rejected and writes nothing. It does not release a remainder while confirming the rest. Reversal from Confirmed back to Reserved is still not selected.
- Spare Booking and Actual Booking are separate entities. The 2 December same-record conversion in `SS-22.1` is not selected. Confirm does not turn the Spare Booking row into an Actual Booking.
- Explicit Release may be performed by Super Admin, Admin, and CS. It releases one whole allocation whose status is Reserved or Confirmed. A Confirmed allocation may be released without an Actual Booking cancellation. A Reserved quantity of 10 is released as 10, and a Confirmed quantity is released in full the same way. Partial Release is not allowed. A second release does not return space again. DOC cannot release.
- Cancelling a Spare Booking before Confirm may be performed by Super Admin, Admin, and CS. A reason is required. Every remaining Reserved allocation of that Spare Booking is released once. Records and history stay. A repeated cancellation does not release space again.
- When a separate Actual Booking that is linked to allocations is cancelled, every linked Reserved allocation and every linked Confirmed allocation is returned once. History stays. A repeated cancellation does not return space again. Partial cancellation of an active Actual Booking was not given a new rule and stays open. That sentence is the Package 2 state. BR-01 to BR-22 are now the approved FD-S18 rule set. Decisions A, B, C, and D on 8 December 2026 clarify it. FD-S18 business rules are CLOSED by user approval on 8 December 2026.
- Super Admin, Admin, CS, and DOC may view Spare Space transaction history. DOC remains read-only and cannot create, update, reserve, confirm, release, or cancel. No new permission key is created. The formal matrix still lists Spare Space history viewers as outside the matrix. That gap is recorded in `08-authorization-matrix.md` and is not edited in `docs/requirements/permission-matrix.md`.

The actor who may cancel an Actual Booking is DECIDED / CLOSED as FD-S17 on 8 December 2026. SUPER_ADMIN, ADMIN, and CS may cancel. DOC may not. No new permission key is added. How an Actual Booking row is created, and how its id is written onto an allocation, is not restated here.

**FD-S18 Decision A, 8 December 2026.** A reduction starts only when the Actual Booking quantity and the remaining Allocation quantity are equal. Actual Booking 10 with remaining Allocation 8 is not supported. Partial Release is not added to create a mismatched quantity. Each reduction uses the current matched quantity. Returned Quantity = Previous Quantity − New Quantity. Quantity already returned is not returned again and is not changed by the later reduction. Decision A by itself did not close FD-S18. User approval of BR-01 to BR-22 and Decisions A–D on 8 December 2026 closes the FD-S18 business rules. Decision A does not itself decide whether the Actual Booking stays Active. The statement is in `33-fd-s18-business-rules-specification.md`. It does not change FD-S17 or the whole-allocation Explicit Release rule.

**FD-S18 Decision B, 8 December 2026.** This clarifies the approved BR-01 to BR-22 set. When New Quantity is greater than 0, the Actual Booking stays Active. When New Quantity is 0, the selected Actual Booking becomes Cancelled, after a warning and a confirmation. If the user does not confirm, Actual Booking, Allocation, Available, and Reduction History stay unchanged. A reduction to 0 uses Cancellation Reason only. DOC may view Reduction History and may not submit the reduction. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**FD-S18 Decision C, 8 December 2026.** This clarifies BR-12 and BR-20 inside the approved set. Reduction to Zero cancels only the selected Actual Booking, sets only that booking's linked Allocation to `released`, leaves other Actual Bookings unchanged, does not cancel the parent Spare Booking, and does not cascade. It stores Reduction History and uses that booking's Cancellation Reason. FD-S17 Full Cancellation is unchanged. Its existing behavior, recorded in `31-phase-2-final-implementation.md`, cancels the selected Actual Booking, cascade-cancels other active Actual Bookings on the same Spare Booking, releases remaining Reserved or Confirmed allocations, cancels the parent Spare Booking, and keeps the existing transaction, audit, history, and idempotency behavior. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**FD-S18 Decision D, 8 December 2026.** This clarifies the approved set. Decision A sets Returned Quantity = Previous Quantity − New Quantity. New Quantity above 0 leaves the Allocation `confirmed`. New Quantity 0 sets that Allocation to `released`. Container Type, Allocation ID, and the Actual Booking link do not change. `released` is an Allocation Status, not the name of the returned amount. Previously returned quantity is not returned again. This decision does not change FD-S16. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

### Idempotency contract

This is a CONFIRMED technical design for Reserve, Confirm, explicit Release, Pre-Confirm Spare Booking cancellation, and Actual Booking cancellation. It is not a new business outcome.

- `Idempotency-Key` is required. After success it is kept permanently. It does not expire.
- The fingerprint is SHA-256 over a canonical value of operation, requesting user id, relevant resource, and normalized payload.
- The same key and the same fingerprint return the original HTTP status and body and do not run the operation again.
- The same key and a different fingerprint return HTTP 409.
- Scope is user id + operation + key. A user may reuse a key for a different operation. A user may not reuse it for the same operation, including against another resource. Another user has a separate scope.
- A second request with the same user, operation, and key waits up to 10 seconds. That wait is only the idempotency scope. It is not the wait for a Monthly Pool quantity lock or an allocation lock. If the first succeeds, the waiter receives the original result. If the wait exceeds 10 seconds, the response is HTTP 409 with code `IDEMPOTENCY_IN_PROGRESS`, and the client retries the same key. A quantity-lock timeout must not use that code.
- The database transaction is the source of truth. The idempotency row and the business writes commit together. A failure rolls both back. Business validation failures are not stored. The same key may be retried when the business condition has changed. Redis and process memory are not the idempotency store.
- A successful row stores the HTTP status, the response body, the resource id, and the completion time.
- Existing ACT commands return HTTP 200. These five operations do the same. Replay returns that stored 200 and the original body. The contract's 201 example means replay must not replace the original status with a different one. It does not switch ACT's command status from 200 to 201.

### Still open after this confirmation

`SS-10` is **CLOSED / IMPLEMENTED**. The approved voyage replacement command is `POST /api/v1/voyages/:sourceVoyageId/replacement`. It moves every allocation by changing only `allocations.voyage_id`. It does not change the voyage's vessel. `PATCH` with `vesselId` remains rejected. The decision record is the SS-10 section below, `31-phase-2-final-implementation.md`, and `32-phase-2-business-decision-review.md`.

Historical 6 December list, superseded for seven items: this paragraph named `SS-11`, `SS-12`, `SS-14`, `SS-20`, `SS-24`, `SS-27`, and `SS-31` among the items that remained open. Their approved rules are the approved-rule column in `31-phase-2-final-implementation.md`. They are not open. The items that remain open are the Actual Booking link-creation step and Confirmed-to-Reserved reversal. Partial cancellation is FD-S18 and its business rules are CLOSED. FD-S18 Decisions A, B, C, and D on 8 December 2026 record matched quantity, the Active or Cancelled outcome, the zero-reduction boundary, and allocation status. BR-01 to BR-22 are the approved rule set. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The Actual Booking cancellation actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. Explicit Release of a Confirmed allocation is no longer open: it is allowed for the whole allocation and does not require Actual Booking cancellation. Historical 6 December statement, superseded for SS-15: empty-pool hard delete stays the 3 December selection and is not a confirmed part of this package. No delete API is specified. The design is not implementation-ready. Current SS-15 status: **CLOSED / IMPLEMENTED**. Eligible deletion is `DELETE /api/v1/monthly-pools/:id` through `public.delete_monthly_pool_if_eligible`. A missing pool returns HTTP 404. An ineligible pool returns HTTP 409. See `31-phase-2-final-implementation.md`. This documentation pass did not re-execute those results. The other items in the 6 December list are not closed by this sentence.

## SS-01 — Space unit

| | |
|--|--|
| Topic | Quantity unit |
| Business question | Is agreed, allocated, and available space counted in containers, in TEU, or in another unit? |
| Why it matters | The unit decides validation, display, and whether two container sizes can be added together. |
| Options | A. Container count, with type kept separate (`SS-02`). B. TEU, with a conversion table. C. Both, with one stored unit and one derived unit. |
| Recommendation | None. The specification leaves the unit open. TEU conversion would invent ratios. |
| Database impact | Column type and any conversion table wait on this decision (`SS-30`). |
| API impact | Request fields and labels wait on this decision. |
| UX impact | Overview headings and form labels wait on this decision. |
| Status | CONFIRMED on 6 December 2026. Whole container count. The earlier options B and C, TEU and a derived unit, are not selected |

Requirements open question 1 asks for the container-type master and the list of types. It does not name the unit.

## SS-02 — Container types

| | |
|--|--|
| Topic | Container type |
| Business question | Are 20GP, 40DC, 40HC, or other types part of Spare Space? Is a type required on every space record and every allocation? |
| Why it matters | A single quantity that mixes types cannot be reconciled. A type dimension changes the duplicate key (`SS-16`) and the allocation key (`SS-25`). |
| Options | A. No type dimension until a master is approved. B. A fixed list approved with this phase. C. A Container Type master referenced by space and allocation. |
| Recommendation | None. Open question 1 forbids inventing the list. |
| Database impact | Option C adds a master and a foreign key. Options A and B differ on whether the column exists. |
| API impact | Create and filter contracts gain a type only after approval. |
| UX impact | Type column and filter appear only after approval. |
| Status | CONFIRMED on 6 December 2026. The only types are `20GP`, `40DC`, and `40HC`. Any other type, including `40GP`, `20RF`, and `40RF`, is not selected |

## SS-03 — WC and EC quantities

| | |
|--|--|
| Topic | Coast model |
| Business question | Are WC and EC two independent quantities, two groupings of vessel tables, or both? |
| Why it matters | Overview breakdowns and over-allocation checks need a single grain. |
| Options | A. One space row with `wc_quantity` and `ec_quantity`. B. One space row classified as either WC or EC. C. A Coast Document classified as WC or EC, with many Vessel Table rows under it (`SS-23`). |
| Recommendation | Option C is the closest reading of requirements §6.7: coasts are separated, one Coast Document has many Vessel Tables, and each Vessel Table is its own item. Independent quantities then live on different documents or different rows. This recommendation needs approval. |
| Database impact | Option C adds `coast_documents` and a child row per vessel table. Option A stores two quantities on one row. |
| API impact | Create payload is either one coast with many vessel lines, or one flat row. |
| UX impact | Overview can group by coast in all three options. Editing differs. |
| Status | Not selected. CONFIRMED on 6 December 2026 that the Monthly Pool replaces this coast grain for the new design. Requirements §6.7 keeps the original sentences for traceability |

## SS-04 — Editing agreed quantity after allocation

| | |
|--|--|
| Topic | Agreed quantity edits |
| Business question | May an authorized user change Agreed Space after any allocation exists? |
| Why it matters | A decrease below the active allocated quantity conflicts with the confirmed ban on negative available space (`SS-09`) unless a release happens in the same change. |
| Options | A. Edits are allowed only when the new agreed quantity is greater than or equal to active allocated quantity. B. Agreed quantity is immutable after the first allocation. C. An edit below the active allocated quantity is allowed and creates a negative available quantity. |
| Recommendation | Option A is the only option that preserves `SS-09` and still allows a correction. Option C conflicts with requirements §6.7. Option A is not confirmed. |
| Database impact | The agreed column stays writable. The transaction checks the active sum. |
| API impact | The update rejects the conflict with the existing `409` style. |
| UX impact | The form explains the rejection. It does not offer a negative result. |
| Status | CONFIRMED on 6 December 2026 for that Monthly Pool sentence. No manual adjustment is added. Other edit cases are not added |

## SS-05 — What starts an allocation

| | |
|--|--|
| Topic | Allocation trigger |
| Business question | Which event creates an allocation against a Spare Space record? |
| Why it matters | The repository has no booking status list. Draft may exist before space is added (requirements §6.8). Using Draft, or any undocumented status, as the trigger would be an invented rule. |
| Options | A. A dedicated Spare Booking action, independent of the future Booking status machine (`SS-22`). B. A named Booking status that is approved before implementation. C. Manual allocation by an authorized user, with Booking linkage added later. |
| Superseded direction | An earlier selection said Confirm creates Reserved allocations. A later selection said Confirm creates new Confirmed allocation rows. Both creation results are superseded. Draft still does not allocate. |
| Selected direction | Reserve creates Reserved allocations on the existing Spare Booking. Reserve is all-or-nothing: every requested line is reserved, or none are. Confirm transitions those existing Reserved allocations to Confirmed. Confirm preserves each allocation's identity, quantity, and history. Confirm does not insert another allocation and does not deduct available space again. The Spare Booking remains a Spare Booking. Historical and not selected: Confirm converts that same record into an Actual Booking, and there is no second Actual Booking record. |
| Database impact | Reserve inserts Reserved allocation rows. Confirm updates the status of those rows. It does not change the Spare Booking into another entity. No physical migration is authorized. |
| API impact | Reserve and Confirm are separate operations. Reserve creates the allocations. Confirm changes the status of the existing allocations. Paths and bodies are proposals. Historical and not selected: Confirm converts the record. |
| UX impact | Draft has no allocations. Reserve shows Reserved quantities on the Spare Booking. Confirm shows those allocations as Confirmed and the record is still a Spare Booking. Historical and not selected: Confirm shows the same record as an Actual Booking. |
| Status | CONFIRMED on 6 December 2026 for all-or-nothing Reserve and for Confirm that transitions existing Reserved allocations without a second deduction. The same-record conversion is not selected. See the 6 December confirmation. A later Reserve command after allocations already exist was selected earlier and was not restated. The technical design keeps that rejection and lists it for review |

Actual Booking status transitions, other than the confirmed cancellation release, stay requirements open question 4. This confirmation does not approve a Booking state machine. Confirm does not convert the Spare Booking into an Actual Booking.

**Reserve atomicity.** CONFIRMED on 6 December 2026. Reserve is all-or-nothing. If any requested line cannot be reserved, the operation writes no allocation and leaves the Spare Booking unchanged. This is not inferred from Confirm.

**Confirm validation.** CONFIRMED on 6 December 2026. Confirm validates the existing Reserved allocations that belong to that Spare Booking. Each must still be Reserved. If every one passes, Confirm transitions those same allocation records from Reserved to Confirmed. It does not create an allocation. It does not deduct available space again, because Reserve already did. If any validation fails, Confirm is rejected. The Spare Booking remains a Spare Booking, and all of its Reserved allocations stay unchanged. Partial Confirm is rejected. No remainder is released. The earlier reading that Confirm revalidates current availability and deducts again is not selected. The failure response is HTTP 409 and is not stored.

This question stays open:

- **Repeated Reserve.** A new Reserve command for a booking that already has the reservation is rejected. It is not executed again. A retry that sends the same `Idempotency-Key` and the identical payload returns the original result and does not run Reserve again (`SS-34`). A different key is not that retry. No HTTP status is selected for either case.

## SS-06 — When an allocation is final

| | |
|--|--|
| Topic | Reserved and Confirmed |
| Business question | What do Reserved and Confirmed mean, and which of them is still active for the available calculation? |
| Why it matters | Requirements §6.7 says available space subtracts active allocations and must not count the same quantity twice as both Reserved and Confirmed. |
| Options | A. Reserved and Confirmed are two states of one allocation. B. They are booking statuses, and only one of them allocates. C. They are two rows that must be deduplicated. |
| Superseded direction | An earlier reading confirmed some whole allocations and left the others Reserved. That partial confirmation is cancelled. |
| Selected direction | Reserved and Confirmed remain states of the same allocation. Both states are active. `Available = Agreed - (Reserved + Confirmed)`. Each allocation contributes its quantity to exactly one of those two states. Reserved is not removed as a state. Confirm transitions the existing Reserved allocations of that record to Confirmed. The transition does not change quantity, agreed quantity, allocated quantity, or available space, and it does not post a second quantity. Confirm is all-or-nothing: every Reserved allocation of that record transitions, or none do. A failed Confirm leaves the Spare Booking unchanged and leaves those allocations Reserved. Partial confirmation remains cancelled. Reserve has its own all-or-nothing rule for the requested sources (`SS-05`). Confirm does not deduct available space a second time. |
| Database impact | Logical per-allocation status includes Reserved and Confirmed. Confirm updates existing rows. It does not insert a second allocation for the same reservation. Physical column types and constraints are not finalized. |
| API impact | Confirm does not accept a subset of allocation ids. A failed Confirm does not change the Reserved rows. |
| UX impact | The overview can show Reserved and Confirmed separately. Their sum is the active allocated quantity. After Reserve, the quantity is shown as Reserved. After a successful Confirm, that same quantity is shown as Confirmed. A failed Confirm leaves the Reserved display unchanged. |
| Status | CONFIRMED on 6 December 2026 for the two active states, the formula, no double-counting, and all-or-nothing Confirm. Partial confirmation remains not selected. Reversal to Reserved is still open |

Still pending on this decision:

- Reversal of a Confirmed allocation back to Reserved, or to any other state, is not selected.
- Reserve creates the Reserved allocations in this workflow (`SS-05`). How any other Reserved allocation is created is not selected.
- A second Confirm after the record is already an Actual Booking is rejected and is not executed again. The successful Confirm still does not insert a duplicate allocation. A retry that sends the same `Idempotency-Key` and the identical payload returns the original result and does not run Confirm again (`SS-34`). A different key is not that retry. No HTTP status is selected for either case.
- Which actor may confirm, beyond the existing `spare_space.update` mapping in `SS-28`, is not changed.

**Partial confirmation, superseded.** The earlier partial-confirmation decision is cancelled by the all-or-nothing rule above. It is not an open question and it is not a supported workflow.

## SS-07 — Cancellation and release

| | |
|--|--|
| Topic | Release rules |
| Business question | Which events release allocated quantity, and may the same allocation be released twice? |
| Why it matters | Available space and audit history depend on release. |
| Options | A. Booking cancellation releases immediately, and a second release of that allocation is rejected. Other release paths stay closed until listed. B. Add expiration (`SS-26`) and manual release beside cancellation. |
| Recommendation | The requirements in §6.8 stay in force for an actual Booking. They are not copied onto Spare Booking cancellation. |
| Database impact | The cancel transaction releases each linked active allocation once, keeps the allocation row, and writes release history. A rejected repeat writes nothing. |
| API impact | The cancel operation is one transaction. A command for an Actual Booking that is already Cancelled is rejected. HTTP `409` is the proposed conflict response, matching the existing conflict convention. That status code is not a separate business selection. |
| UX impact | Cancel shows only the quantity released for that Booking. A second cancel shows the rejection and unchanged figures. |
| Status | CONFIRMED on 6 December 2026 for the linked Reserved and Confirmed release, for one-time return, and for pre-Confirm cancellation. DECIDED / CLOSED on 8 December 2026 for the Actual Booking cancellation actor. CLOSED on 8 December 2026 for the FD-S18 business rules. BR-01 to BR-22 are the approved FD-S18 rule set. Decisions A, B, C, and D clarify that set. User approval on 8 December 2026 closes FD-S18 |

Selected on 2 December 2026. These two decisions are not implementation approval.

**Linked allocation release. Historical same-record sentences are not the design.** Cancelling one Actual Booking, when a link already exists, returns each linked Reserved allocation and each linked Confirmed allocation once. History stays. A repeat returns nothing. Historical and not selected: the Booking is the same record after conversion (`SS-22.1`), and there is no separate parent Spare Booking. The actor, partial cancellation, Actual Booking creation, the writer of the link, a Confirmed-to-Reserved transition, and an already released linked allocation stay unresolved. The operation is blocked. This paragraph does not specify them. Current status, without deleting this historical paragraph: the actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. Decisions B, C, and D on that date record the FD-S18 status outcome, the zero-reduction boundary, and allocation status. FD-S18 business rules are CLOSED by user approval on 8 December 2026.

**Repeated Actual Booking cancellation: Reject.** A later cancellation command for an Actual Booking that is already Cancelled is rejected. It does not write another release transaction, does not increase available space again, and does not change allocations that were already released.

Pre-Confirm cancellation is CONFIRMED. It releases all remaining Reserved allocations of that Spare Booking, keeps append-only release history, and requires a reason. It does not release another booking's allocations. It is not an open question. The idempotency contract for that command is confirmed.

Explicit Release is also CONFIRMED for a whole Reserved allocation and a whole Confirmed allocation. It does not require Actual Booking cancellation. It is not a Confirmed-to-Reserved transition. Partial Release is not allowed. Super Admin, Admin, and CS may execute it. DOC may not. No new permission key is created.

These questions stay open:

- FD-S18 business rules are CLOSED by user approval on 8 December 2026. BR-01 to BR-22 are the approved rule set. Decisions A, B, C, and D clarify it. A quantity above zero keeps the Actual Booking Active and the Allocation `confirmed`. A quantity of zero cancels only that Actual Booking, sets its Allocation to `released`, and does not cascade. The original question, whether some linked allocations may be cancelled while the Actual Booking stays active, is answered: the Allocation is not set to `released` while the booking stays Active. This item is not an open question.
- Reversal of Confirmed allocations back to Reserved (`SS-06`). Explicit Release does not answer that question. It moves the allocation to Released.
- Actual Booking creation, linkage, and the behavior of an already released allocation that is linked to an Actual Booking. The cancellation actor was closed as FD-S17 on 8 December 2026 and is not reopened here. Manual adjustment remains `SS-14`. The idempotency contract is confirmed and is not reopened here.

## SS-08 — Reuse of released space

| | |
|--|--|
| Topic | Reuse |
| Business question | After a release, can a later booking allocate that quantity again? |
| Why it matters | A later Spare Booking confirmation checks available space. The selected release arithmetic increases that available quantity once. A separate ban on reuse would contradict that arithmetic. |
| Options | A. Released quantity is no longer active, so available space increases and a later confirmation may request it. B. Released quantity never returns to available space. |
| Recommendation | Option B conflicts with the selected release arithmetic. Option A is the formula. This row is not moved to a selected status, because no separate reuse policy was chosen beyond that formula. |
| Database impact | The active sum excludes released allocations. Agreed quantity is unchanged. |
| API impact | Overview available quantity rises after one successful release and does not rise again for a repeated release. |
| UX impact | History shows the release and the new available quantity. |
| Status | SELECTED for the `SS-07` arithmetic: one successful release increases Available once. OPEN only if a stricter reuse ban is proposed. No such ban is selected, and this recovery does not add one |

## SS-09 — Over-allocation

| | |
|--|--|
| Topic | Overbooking |
| Business question | May allocated quantity exceed agreed quantity? |
| Why it matters | The overview and the write path need one rule. |
| Options | A. Reject any change that would make active allocated quantity greater than agreed quantity. B. Allow over-allocation and show a negative available quantity. |
| Recommendation | Option A. It is already stated by the specification, so this review does not treat it as optional. A later approval of option B would be a change to requirements §6.7. |
| Database impact | A check inside the locked transaction rejects the write. A stored generated negative value is not proposed. |
| API impact | `409` when the requested quantity does not fit. |
| UX impact | The form shows the rejection. It does not save a negative available quantity. |
| Status | CONFIRMED by requirements §6.7 ("ป้องกัน Available ติดลบ" and "Over-allocation"). The active sum is the confirmed `SS-06` reading: Available = Agreed - (Reserved + Confirmed). |

## SS-10 — Vessel or voyage change

**Final status: CLOSED / IMPLEMENTED.** The options, recommendation, and impact rows below are the earlier undecided record. They are not the approved command.

The approved behavior is voyage replacement, recorded in `32-phase-2-business-decision-review.md` and `31-phase-2-final-implementation.md`. `POST /api/v1/voyages/:sourceVoyageId/replacement` moves every allocation on the source voyage by changing only `allocations.voyage_id`. Allocation identity, quantity, container type, status, monthly pool, spare booking, and actual-booking link stay. History stores the source voyage id and the target voyage id. The command does not change `voyages.vessel_id`. `PATCH` with `vesselId` remains rejected.

| | |
|--|--|
| Topic | Voyage reassignment |
| Business question | When a Spare Space row or an allocation moves to another voyage, what happens to agreed quantity, allocations, and history? |
| Why it matters | Allocations are traceable to a source space record. Moving the voyage can orphan that trace or silently move booked space. |
| Options | Historical options, not the approved command. A. Voyage on a space row is immutable after any allocation exists. A new voyage is a new space row. B. Voyage can change, allocations move with the row, and the old voyage is kept in history. C. Voyage can change only when active allocated quantity is zero. |
| Recommendation | Historical: none. Superseded by the approved replacement command above. |
| Database impact | Historical: immutability is a service rule or a trigger. History needs the old voyage id. |
| API impact | Historical: the update either accepts `voyageId` or rejects it. Superseded: replacement is a separate command and does not accept a vessel change. |
| UX impact | Historical: the edit form either locks the voyage or warns before the move. |
| Status | Historical status: PENDING CONFIRMATION. Final status: **CLOSED / IMPLEMENTED**. See the paragraph above this table. This row is not deleted. |

## SS-11 — Carrier change

| | |
|--|--|
| Topic | Carrier change |
| Business question | If the carrier on the voyage's vessel changes, do existing Spare Space rows follow it? |
| Why it matters | Agreed space is an agreement with a carrier. Following a master edit would contradict the booking snapshot rule if the same idea applies here. The snapshot rule is confirmed for Booking, not yet for Spare Space. |
| Options | A. Spare Space stores the carrier id it agreed with, and later vessel edits do not change it. B. Carrier is always derived from the current voyage and is not stored. C. Carrier edits are blocked while space rows exist. |
| Recommendation | None until `SS-33` chooses stored or derived carrier. |
| Database impact | Option A adds a carrier foreign key and keeps it stable. Option B adds none. |
| API impact | Responses include carrier identity in all options. The update body differs. |
| UX impact | The detail page shows the agreement carrier and, if needed, a different current master carrier. |
| Status | PENDING CONFIRMATION |

## SS-12 — ETD change

| | |
|--|--|
| Topic | ETD change |
| Business question | When ETD changes, is the only required effect to keep the old and new value, or do allocations also move, release, or stay? |
| Why it matters | Requirements §6.7 confirms the history requirement and does not describe an allocation effect. |
| Options | A. History only. Allocations stay on the same space row. B. An ETD change releases active allocations. C. An ETD change is represented by a new space row. |
| Recommendation | Option A implements the confirmed sentence and adds no allocation effect. It still needs approval because the assignment asks for the behavior explicitly. |
| Database impact | A transaction stores old ETD and new ETD. |
| API impact | The ETD update writes that transaction in the same database transaction as the row update. |
| UX impact | History shows both timestamps in Asia/Bangkok. |
| Status | PENDING CONFIRMATION for the allocation effect. CONFIRMED that old and new ETD are retained (requirements §6.7), once `SS-24` identifies which ETD. |

## SS-13 — Destination change

| | |
|--|--|
| Topic | Destination change |
| Business question | Can the destination on a space record change after allocation, and does that change release space? |
| Why it matters | The assignment names destination as an operational attribute. Open question 2 asks whether destination is part of the allocation dimension at all. |
| Options | A. Destination is display-only and may change with history. B. Destination is part of the allocation key and is immutable after allocation. C. Destination is not stored on Spare Space. It is reached through a future voyage-destination relation. |
| Recommendation | None. Do not add a required destination foreign key until this is approved. |
| Database impact | The column is required, optional, or absent. |
| API impact | Filters and update bodies follow the column. |
| UX impact | A destination filter is honest only if destination is stored or reliably derived. |
| Status | CONFIRMED on 6 December 2026. Destination on a Monthly Pool is immutable. The coast-document alternative is not selected |

## SS-14 — Manual adjustments

| | |
|--|--|
| Topic | Manual quantity adjustment |
| Business question | May an authorized user adjust agreed or allocated quantity without a booking event? |
| Why it matters | Operations need a correction path. An unlogged correction is already forbidden. |
| Options | A. No manual allocation adjustment. Only the approved allocate and release events change allocated quantity. Agreed quantity changes only through the space edit rule (`SS-04`). B. A manual adjustment is allowed, requires a reason, and writes a transaction. |
| Recommendation | None. The history constraint is already confirmed either way. |
| Database impact | Option B adds an adjustment action on the ledger. |
| API impact | Option B adds an adjustment endpoint. Option A omits it. |
| UX impact | Option B adds an adjustment form. Option A leaves the action out. |
| Status | PENDING CONFIRMATION for whether adjustment exists. CONFIRMED that a quantity change without transaction history is forbidden (requirements §6.7). |

## SS-15 — Deleting historical records

| | |
|--|--|
| Topic | Delete |
| Business question | May a Spare Space row, allocation, or transaction be deleted? |
| Why it matters | Requirements principle 6 forbids deleting business data that must keep history. §6.7 requires transaction history. §6.8 requires allocation history after cancel. The matrix states that Booking is not deleted. It does not use those words for Spare Space. |
| Options | A. No delete of space rows, allocations, or transactions. A later lifecycle status hides a row from current work (`SS-27`). B. Transactions are immutable, and space rows may be deleted when they have no transactions. C. Authorized hard delete. |
| Recommendation | Historical recommendation before Option C: Option A is the option consistent with principle 6 and the history rules. The exact inactive status is still `SS-27`. Option A is not a confirmed Spare Space sentence. |
| Database impact | No direct `DELETE` grant for `act_runtime`. Foreign keys use `ON DELETE RESTRICT`. Eligible deletion uses `public.delete_monthly_pool_if_eligible`. |
| API impact | Historical: no delete endpoint until a contrary rule is approved. Current: `DELETE /api/v1/monthly-pools/:id` deletes an eligible pool. A missing pool returns HTTP 404. An ineligible pool returns HTTP 409. |
| UX impact | Historical: no delete control. Current: an eligible pool can be deleted. Any allocation, linked spare booking, or quantity-history record blocks deletion. |
| Status | SELECTED for a Monthly Pool with no Voyage Allocation: that pool may be hard-deleted. OPEN in this older row for deleting history rows. The later approved decision is Option C: new pools write no opening history, existing history stays, and an eligible pool is deleted by `delete_monthly_pool_if_eligible` without a direct `DELETE` grant. See `32-phase-2-business-decision-review.md`. This row is not deleted. Principle 6 still forbids deleting history |

## SS-16 — Duplicate prevention

| | |
|--|--|
| Topic | Duplicate space |
| Business question | Which combination of coast, voyage, destination, container type, and ETD must be unique? |
| Why it matters | A unique index that uses the wrong columns will reject legitimate rows or allow double agreement. |
| Options | A. Surrogate id only, and duplicates are handled by users. B. Unique on coast document plus voyage. C. Unique on voyage plus coast plus container type plus destination. |
| Recommendation | None. Option C depends on `SS-02`, `SS-03`, and `SS-25`. |
| Database impact | The unique index is added only with the approved key. A UUID primary key does not need that decision. |
| API impact | A conflict returns `409`. |
| UX impact | The form identifies the existing row. |
| Status | CONFIRMED on 6 December 2026 that Carrier + Destination + Month is not unique. CONFIRMED that Monthly Pool + Voyage + Container Type is the allocation key and is unique |

## SS-17 — One booking and many space records

| | |
|--|--|
| Topic | Split allocation |
| Business question | May one Spare Booking consume quantities from more than one Spare Space record? |
| Why it matters | The allocation table is either many rows per Spare Booking or exactly one. |
| Options | A. Yes. Each allocation row points at exactly one source Spare Space and keeps its own quantity, status, and history. B. No. One Spare Booking references one space record. |
| Selected direction | Option A. One lifecycle record can allocate from multiple Spare Space records. Each allocation references exactly one source. Each allocation has its own quantity, status, and history. Each allocation may link to at most one Actual Booking (`SS-22.2`). After Confirm, that Actual Booking is the converted original record. |
| Database impact | Logical model allows many allocation rows for one lifecycle record and does not put a unique constraint of one allocation per record. No physical unique index is finalized. |
| API impact | Reserve accepts one quantity per source. It creates one Reserved allocation per requested source, or it creates none. Confirm validates those existing rows and transitions them. |
| UX impact | The booking detail lists one source line or many source lines. |
| Status | CONFIRMED on 6 December 2026. One Spare Booking may use multiple Voyages, and every Voyage belongs to the same Monthly Pool |

One Spare Booking does not draw from two Monthly Pools.

## SS-18 — Many bookings and one space record

| | |
|--|--|
| Topic | Shared pool |
| Business question | May many bookings allocate from the same Spare Space record? |
| Why it matters | This is the usual pool interpretation of Agreed Space. It is not written as a sentence in the specification. |
| Options | A. Yes, until active allocated quantity reaches agreed quantity. B. No. A space record accepts one allocation. |
| Recommendation | Option A matches a pool of agreed space and `SS-09`. It is not confirmed. |
| Database impact | Option A has no unique constraint on `spare_space_id` in the allocation table. |
| API impact | Overview sums many allocations for one space row. |
| UX impact | The detail page lists the consuming bookings. |
| Status | Not selected. CONFIRMED on 6 December 2026 that one Monthly Pool links to only one Spare Booking. Many allocations may still belong to that one Spare Booking |

## SS-19 — Concurrent allocation

| | |
|--|--|
| Topic | Concurrency |
| Business question | What must happen when two users allocate the last quantity at the same time? |
| Why it matters | Requirements §6.7 says concurrent allocation must be prevented from corrupting available space. |
| Options | A. Lock the space row, re-read the active sum, and commit the allocation and the ledger row together. The loser receives `409`. B. Allow both writes and reconcile later. |
| Recommendation | Option A. It matches the user-module lock precedent and rejects option B, which would allow the over-allocation §6.7 forbids. The business outcome is confirmed. The lock technique is the proposed mechanism. |
| Database impact | `SELECT … FOR UPDATE` on the space row inside the allocation transaction. |
| API impact | One request succeeds. The other receives `409`. |
| UX impact | The second user sees a conflict and a refreshed available quantity. |
| Status | CONFIRMED that a race must not over-allocate. PROPOSED for the row-lock mechanism. |

## SS-20 — Reproducible historical quantities

| | |
|--|--|
| Topic | Point-in-time quantities |
| Business question | Must a reviewer be able to reconstruct agreed, allocated, and available quantities as of a past time? |
| Why it matters | A mutable balance without a ledger cannot answer that question after later edits. |
| Options | A. Each transaction stores the resulting agreed, active allocated, and available quantities, and transactions are not updated. B. Store only deltas and recompute. C. Store the current balance only. |
| Selected direction | The 3 December 2026 record. Past balances are readable at a selected time, with source events, booking references, an inclusive boundary, Asia/Bangkok display, append-only corrections, opening events, and as-known-at-the-time semantics. DOC has no Historical Balance access. The Coast Document scope in that record conflicts with the Monthly Pool replacement. |
| Database impact | An append-only ledger. The physical columns are not finalized. `security_audit_events` is not this ledger. |
| API impact | No route is authorized until the scope conflict and `SS-29` access cell are decided. |
| UX impact | No history screen is authorized until the matrix text is approved. |
| Status | SELECTED / PENDING FORMAL DESIGN APPROVAL for the behavior in the 3 December 2026 record. Not formal design approval and not implementation approval. The earlier options A, B, and C remain the technical shapes. None of those shapes is chosen. |

## SS-21 — Phase order and master data

| | |
|--|--|
| Topic | Dependency on masters |
| Business question | Does Spare Space implementation wait until Carrier, Vessel, Voyage, and Destination exist, or does this phase create those masters first? |
| Why it matters | Requirements §13 places those masters before Spare Space. This assignment placed Spare Space immediately after Phase 1. Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, and Contacts now exist. A private Spare Space copy of vessel and voyage would duplicate §6.5. |
| Options | A. Approve a Master Data milestone before any Spare Space migration. B. Approve a minimal Carrier, Vessel, and Voyage slice as the first Spare Space milestone, owned as masters rather than as spare-space-only tables. C. Store vessel name, voyage code, and carrier name as text on the space row until masters exist. |
| Recommendation | Option A or B. Option C cannot enforce "one voyage belongs to one vessel" or voyage-number uniqueness, and it would need a later migration to real keys. Destination remains subject to `SS-13`. |
| Database impact | Option A and B create master tables before `spare_spaces.voyage_id`. Option C adds text columns and a later incompatible migration. |
| API impact | Space APIs accept a voyage id only after the voyage API exists. |
| UX impact | The space form selects a voyage. It does not ask the user to type an unvalidated voyage code as the system of record. |
| Status | CONFIRMED on 6 December 2026 that the master dependency is satisfied. The masters exist. Option C was not used. Booking is not required by this decision and is still absent |

## SS-22 — Spare Booking and Actual Booking

| | |
|--|--|
| Topic | Lifecycle of the booking record |
| Business question | Is an Actual Booking a new record linked to a Spare Booking, or a later stage of the same record? |
| Why it matters | §6.7 introduces Spare Booking on a voyage. §6.8 introduces Booking on a voyage and says cancellation returns space. A second record, or a foreign key between two booking records, would describe a relationship the latest decision does not use. |
| Superseded direction | `SS-22.1`, `SS-22.2`, and `SS-22.3` below are the same-record selection. That selection is historical and is not the design. |
| Selected direction | Spare Booking and Actual Booking are separate entities. Confirm does not convert the Spare Booking. How an Actual Booking id is written onto an allocation is not decided. |
| Database impact | A Spare Booking row and allocation rows. `actual_booking_id` may be null. No foreign key to an Actual Booking table is specified. No physical migration is authorized. Historical and not selected: one logical booking record that changes stage. |
| API impact | Reserve creates Reserved allocations on the Spare Booking. Confirm transitions those allocations and leaves the Spare Booking as a Spare Booking. A separate Actual Booking create or link operation is unresolved. Historical and not selected: Confirm converts the record. |
| UX impact | Draft, then Reserve, then Confirm. The record remains a Spare Booking. Historical and not selected: the same record is then shown as an Actual Booking. |
| Status | Not selected for the same-record model. CONFIRMED on 6 December 2026 that Spare Booking and Actual Booking stay separate entities. `SS-22.1` below is historical and is not the design |

**SS-22.1 — Same record. Not selected as of 6 December 2026.** Convert the existing Spare Booking record into an Actual Booking. Do not create a separate Actual Booking record. Spare Booking and Actual Booking are lifecycle stages of that record. The record identity is preserved. The history of the lifecycle transition is preserved. There is no Spare Booking-to-Actual Booking foreign key.

**SS-22.2 — Cardinality. Historical, not the design.** Spare Booking to Actual Booking is the same record changing stage. Allocation to Actual Booking is 1:0..1. An allocation may be linked to at most one Actual Booking. An allocation is not shared by multiple Actual Bookings. The 6 December confirmation does not adopt this cardinality. Linkage remains open.

**SS-22.3 — One confirmation. Historical, not the design.** One Confirm action converts the Spare Booking into an Actual Booking. The allocations already exist from Reserve. Confirm validates that those allocations belong to this record and are still Reserved. It then transitions those same records to Confirmed and preserves identity, source, quantity, and history. It does not insert a duplicate allocation and does not deduct available space again. There is no second Actual Booking confirmation step and no second booking record. The transition of the existing allocations, without a second deduction, and the all-or-nothing rule remain confirmed. The conversion of the Spare Booking does not.

## SS-23 — Coast Document and Vessel Table

| | |
|--|--|
| Topic | Document structure |
| Business question | Is the Coast Document a persisted parent, or only a description of an external spreadsheet? |
| Why it matters | §6.7 states the parent/child shape. It does not list document fields. Inventing a document number would be a new business rule. |
| Options | A. Persist a parent with a coast and child vessel tables, and add further document fields only when they are named. B. Persist only vessel-table rows with a coast column. |
| Recommendation | Option A, with no extra document attributes until they are named. Same leaning as `SS-03` option C. |
| Database impact | `coast_documents` has id, coast, audit columns, and version. Child rows hold the voyage and the agreed quantity. |
| API impact | Create can submit a coast and one or more vessel lines. |
| UX impact | Detail shows the coast once and the vessel lines under it. |
| Status | Not selected. The 6 December 2026 confirmation replaces this parent with the Monthly Pool. §6.7 remains in the requirements document |

## SS-24 — Which ETD Spare Space tracks

| | |
|--|--|
| Topic | ETD owner |
| Business question | When Spare Space keeps old and new ETD, is that the voyage ETD, a space-agreement ETD, or the booking snapshot ETD? |
| Why it matters | §6.5, §6.7, and §6.8 all mention ETD. They do not say they are the same field. |
| Options | A. Voyage ETD is the only ETD, and space history records voyage ETD changes. B. Spare Space stores its own ETD, copied from the voyage at creation and then independent. C. Both are stored and displayed. |
| Recommendation | None. |
| Database impact | The ETD column lives on the future voyage, on the space row, or on both. |
| API impact | ETD filters name the source field. |
| UX impact | The screen labels the source, for example "Voyage ETD" or "Agreement ETD". |
| Status | PENDING CONFIRMATION |

## SS-25 — Allocation dimensions

| | |
|--|--|
| Topic | Allocation key |
| Business question | Is allocation identified by voyage plus container type, or by voyage plus container type plus destination, or by another key? |
| Why it matters | This is requirements open question 2. It also decides `SS-16`. |
| Options | A. Voyage and coast only, until container type is approved. B. Voyage, coast, and container type. C. Voyage, coast, container type, and destination. |
| Recommendation | None. |
| Database impact | The approved key becomes the lookup used before insert. |
| API impact | The allocate request carries the approved dimensions. |
| UX impact | The allocation form shows those dimensions and no others. |
| Status | CONFIRMED on 6 December 2026. The key is Monthly Pool + Voyage + Container Type. Destination is not an allocation dimension |

## SS-26 — Reservation expiration

| | |
|--|--|
| Topic | Hold expiry |
| Business question | Does a reservation expire, and does expiry release the quantity? |
| Why it matters | This is requirements open question 3. An invented expiry would release space on a timer that nobody approved. |
| Options | A. No automatic expiry. A Reserved allocation stays Reserved until Confirm or an explicit Release. B. Expire after a named duration and release once. |
| Selected direction | Option A. Reserved allocations do not expire automatically. No expiry time is assigned. Elapsed time does not release them. There is no expiry timer and no scheduled expiry job. A Reserved allocation stays Reserved until Confirm transitions that same allocation to Confirmed, or until Explicit Release releases it. Explicit Release also releases a whole Confirmed allocation and does not require Actual Booking cancellation. Confirm does not change available space. A valid Explicit Release increases available space by the whole allocation quantity, once, and keeps append-only allocation history. |
| Database impact | No expiry column and no expiry timestamp. Explicit Release sets the allocation status to `released`, sets `released_at`, and inserts one `released` event for the full quantity. It does not write `actual_booking_id`. |
| API impact | No expiry field. No scheduled release call. Explicit Release is `POST /api/v1/allocations/:id/release` with an empty body and `Idempotency-Key`. No new permission key is created. |
| UX impact | No countdown and no expiry time. The screen does not release a reservation because time passed. |
| Status | CONFIRMED on 6 December 2026. No automatic expiry. Explicit Release is a whole Reserved or Confirmed allocation, by Super Admin, Admin, or CS. Partial Release is not selected. A Confirmed release does not require Actual Booking cancellation |

Pre-Confirm cancellation is confirmed separately. Actual Booking cancellation remains `SS-07`. `SS-26` does not replace either cancellation.

## SS-27 — Space master lifecycle

| | |
|--|--|
| Topic | Active and inactive |
| Business question | Does a Spare Space record use active/inactive, a closed state, or no status beyond its transactions? |
| Why it matters | Customer, shipper, consignee, and destination use active/inactive and are not deleted. The specification does not say that about Spare Space. |
| Options | A. `active` and `inactive`, and inactive rows reject new allocations. B. No status. Current rows are those with no terminal flag. C. A closed state that is distinct from inactive. |
| Recommendation | None. `SS-15` recommends keeping the row. The status name is separate. |
| Database impact | A status enum is added only after approval. |
| API impact | List filters gain the status. |
| UX impact | The list shows the status and the inactive action. |
| Status | PENDING CONFIRMATION |

## SS-28 — Finer permissions

| | |
|--|--|
| Topic | Create, allocate, release, adjust |
| Business question | Do create, update, allocation, release, and adjustment stay on `spare_space.update`, or does each verb receive its own matrix cell? |
| Why it matters | Phase 1 allows a new key only after the matrix is updated. Admin and CS are already identical on `spare_space.view` and `spare_space.update`. That identity is not an open question. |
| Options | A. Keep the two existing keys. View operations require `spare_space.view`. Create, edit, allocate, and release require `spare_space.update`. Adjustment stays unimplemented until `SS-14`. B. Add keys such as `spare_space.allocate` after the matrix is edited. |
| Recommendation | Option A until the matrix is deliberately extended. DOC remains view on `spare_space.view` and deny on `spare_space.update`. |
| Database impact | Option A needs no permission migration. Option B inserts new permission rows. |
| API impact | Guards read the existing keys. |
| UX impact | Mutation controls render for an effective `manage` on `spare_space.update`. |
| Status | CONFIRMED for the two existing keys and for Admin = CS on those keys. PROPOSED for mapping the finer verbs onto `spare_space.update`. PENDING CONFIRMATION if the verbs must be split. |

## SS-29 — Who may view space history

| | |
|--|--|
| Topic | History read |
| Business question | Which roles may view Spare Space transaction history? |
| Why it matters | The permission matrix lists "who may view Spare Space history" as outside the matrix. **ยังไม่ระบุ** is neither allow nor deny. `destination_history.view` does not transfer to Spare Space. |
| Options | A. Add an explicit matrix cell before any history endpoint exists. B. Treat history as part of `spare_space.view`. |
| Recommendation | Option A. Option B would convert an explicit gap into a grant. |
| Database impact | None until the cell exists. The ledger can still be written by the update path. |
| API impact | No history GET is specified as an authorized route until the cell exists. |
| UX impact | No history panel is shown as an authorized screen until the cell exists. |
| Status | CONFIRMED on 6 December 2026. Super Admin, Admin, CS, and DOC may view Spare Space transaction history. No new permission key is created. The formal matrix cell is still absent and is a documentation gap, not a new key |

## SS-30 — Numeric type

| | |
|--|--|
| Topic | Quantity storage |
| Business question | Is the stored quantity an integer, or a decimal with a confirmed scale? |
| Why it matters | Container counts are whole numbers. TEU totals sometimes need fractions. `SS-01` is open, so the SQL type is open. |
| Options | A. `INTEGER` with a check `>= 0` if the unit is a container count. B. `NUMERIC(precision, scale)` if the unit is TEU or another decimal unit. Precision and scale are part of the approval. |
| Recommendation | Do not use floating point. Choose A or B only with `SS-01`. |
| Database impact | The column type is part of the first Spare Space migration. |
| API impact | JSON numbers are integers or decimal strings. Decimal strings avoid binary fractions if option B is chosen. |
| UX impact | The input step is 1 or the approved decimal step. |
| Status | CONFIRMED on 6 December 2026. Integer quantities only. Option B, a decimal scale, is not selected |

## SS-31 — UI language

| | |
|--|--|
| Topic | Screen language |
| Business question | Are Spare Space screens English, Thai, or both? |
| Why it matters | The requirements document is bilingual. The only shipped screen is English (`lang="en"`). |
| Options | A. English labels, consistent with the health screen. B. Thai labels. C. Both. |
| Recommendation | None. |
| Database impact | None if stored codes stay `WC` and `EC`. |
| API impact | Error messages today are English (`Invalid request`, `Version conflict`). New messages should follow the approved language. |
| UX impact | All labels in `09-ui-ux-specification.md` are placeholders until this is approved. |
| Status | PENDING CONFIRMATION |

## SS-32 — When a reason is required

| | |
|--|--|
| Topic | Change reason |
| Business question | Which space events require a reason? |
| Why it matters | Booking cancellation requires a reason. Cut-off changes require a reason. Spare Space quantity changes require history. The specification does not say every space edit requires a reason. |
| Options | A. Reason required on allocation, release, agreed-quantity change, and ETD change. B. Reason required only on cancellation release, which is already confirmed, and on any later event that is explicitly added. |
| Recommendation | None beyond the confirmed cancellation reason. |
| Database impact | `reason` is nullable or required per action. |
| API impact | Validation differs per action. |
| UX impact | The reason field is required only on the approved actions. |
| Status | CONFIRMED for Booking cancellation. SELECTED for a Monthly Pool Agreed-quantity change, which requires a reason. OPEN for every other Spare Space event |

## SS-33 — Stored carrier or derived carrier

| | |
|--|--|
| Topic | Carrier column |
| Business question | Does the space agreement store `carrier_id`, or is carrier always the carrier of the voyage's vessel? |
| Why it matters | The assignment requires a carrier association. §6.5 already provides that association through voyage. A second foreign key can diverge. |
| Options | A. Derive carrier through `voyage → vessel → carrier`. Reject a request that also submits a different carrier id. B. Store `carrier_id` on the coast document or space row and define the mismatch rule (`SS-11`). |
| Recommendation | Voyage carrier stays derived through Vessel. The 3 December 2026 Monthly Pool is identified by Carrier, so that pool stores its agreement carrier. A mismatch with the voyage's current carrier is `SS-11` and is not decided. |
| Database impact | Option A adds no carrier column on the space row. The voyage foreign key is mandatory. |
| API impact | Responses include the derived carrier. Creates accept `voyageId` and do not accept a conflicting `carrierId`. |
| UX impact | The form selects a voyage and shows its carrier. |
| Status | SELECTED that a Monthly Pool stores its agreement carrier, because Carrier is part of the pool identity. OPEN for a later mismatch with the voyage carrier (`SS-11`). Voyage carrier derivation stays confirmed for Voyage |

## SS-34 — Duplicate submit of a write

| | |
|--|--|
| Topic | Idempotency |
| Business question | If a client retries an allocation or release, must the retry be one business event? |
| Why it matters | A business duplicate and a transport retry are different events. `SS-07` rejects a new cancellation command after the Actual Booking is already Cancelled. That rule does not say what a client receives when it retries because it never learned the first result. |
| Options | A. Require an idempotency key on the supported mutating operations. Replaying the same key and payload returns the original result. B. Rely on the Booking state check only. |
| Selected direction | Option A, as recorded below. Option B is not selected. A missing key is rejected and the operation is not executed. |
| Database impact | The key, a payload fingerprint, and the original result are retained permanently. No automatic expiry and no key reuse. The storage architecture, fingerprint algorithm, and uniqueness scope are not finalized. |
| API impact | The key is mandatory on the supported mutating operations. No HTTP status is selected for a missing key, a changed payload, or a replay. |
| UX impact | The client sends a key on those operations. After a timeout, the same key and the identical payload are the retry. |
| Status | CONFIRMED on 6 December 2026 as a technical contract. The business operations are unchanged. Details are in the confirmation section and in `05-technical-architecture.md` |

Supported mutating operations: Reserve, Confirm, explicit Release, Pre-Confirm Spare Booking Cancellation, and Actual Booking Cancellation. Read-only operations do not require a key. The business effect of Pre-Confirm Spare Booking Cancellation is the 3 December 2026 record. The key rule does not replace that effect. Explicit Release is specified for a whole Reserved or Confirmed allocation. The key rule does not create a permission.

Selected behavior:

1. The operation accepts an `Idempotency-Key`.
2. The same key and the identical payload return the original result and do not execute the operation again.
3. The same key and a different payload are rejected immediately. The operation is not processed.
4. Concurrent requests with the same key and the identical payload: the later request waits until the first finishes, then receives the same result.
5. The key, the payload fingerprint, and the original result are kept permanently. They do not expire and the key is not reused.
6. A request without a key is rejected and is not executed.

These rules do not replace a business duplicate, and they do not weaken all-or-nothing Reserve or Confirm.

**Business duplicate.** A new command, not a same-key replay, follows the business rule. A repeated Reserve is rejected. A second Confirm after conversion is rejected. A cancellation command for an Actual Booking that is already Cancelled is rejected (`SS-07`): no second release, and available space does not increase again. A different key is not an automatic retry of a completed operation. The proposed `409` body for an already-cancelled Booking remains a proposal for that business duplicate. It is not the status of a same-key replay.

**Technical retry.** A timeout or a lost response is retried with the same key and the identical payload. The caller receives the original result, whether that result was success or rejection. The operation does not run again. This retry is not automatically the business-duplicate rejection.

These technical questions stay open. No answer is selected:

- How a payload fingerprint is canonicalized, and which hash is used.
- The uniqueness scope of a key, including any operation namespace.
- How long a waiting concurrent request waits.
- What happens if the first request stays incomplete or the process crashes.
- Where the permanent result is stored and how it is serialized.
- The HTTP status and error body for a missing key, a different payload, or a replay.

## Confirmed rules that this register does not reopen

- Admin and CS match on Spare Space view and update.
- DOC can view Spare Space and cannot update it.
- Super Admin's direct Spare Space cells stay `manage`.
- Over-allocation and negative available quantity are forbidden (`SS-09`).
- A quantity change without transaction history is forbidden (`SS-14`).
- Actual Booking cancellation returns the space linked to that Booking once and keeps history (`SS-07`). The linked Reserved and Confirmed release boundary, and rejection of a second cancellation command, are SELECTED / PENDING FORMAL DESIGN APPROVAL. Pre-Confirm Spare Booking cancellation is SELECTED in the 3 December 2026 record. Partial cancellation of an active Actual Booking is the approved FD-S18 rule set BR-01 to BR-22, clarified by Decisions A–D on 8 December 2026. FD-S18 business rules are CLOSED by user approval on 8 December 2026.
- Available space subtracts active allocations (`SS-09`, requirements §6.7). The selected reading in `SS-06` is `Available = Agreed - (Reserved + Confirmed)`, with both states active and each allocation counted in only one state. That reading is SELECTED / PENDING FORMAL DESIGN APPROVAL, not a schema approval.
