# Phase 2 Spare Space — Implementation Readiness Report

**Status:** The working tree implements Monthly Pool, Spare Booking, Reserve, Confirm, Explicit Release, Pre-Confirm Cancellation, history reads, Actual Booking linkage, and cascade cancellation. It is not committed and not deployed. Available stays an application invariant after the documented locks. There is no cross-table database constraint, because a trigger that locks the pool from an allocation write would invert the lock order. A direct owner insert can still store an active sum above the agreed quantity. Voyage vessel changes stay rejected, so allocations are not retargeted to another voyage id. The audit body below is the 3 December record and is not the current inventory. See `31-phase-2-final-implementation.md`.
**Date:** 3 December 2026
**Recovery:** 6 December 2026. The sections below are the 3 December audit as written that day, including coast-grain and same-record sentences. They are historical. They are not the active design.

**Current status:** The working tree contains the implementation recorded in `31-phase-2-final-implementation.md`. It is not committed and not deployed. Overall verification remains **PASS WITH LIMITATIONS**. FD-S18 DOC read-only browser verification is complete: a DOC session can see Reduction History and does not get the reduce form. The earlier SUPER_ADMIN-only browser limitation remains for SS-10, SS-15, and explicit Release. Other DOC browser scenarios, single-permission browser behavior, and the idempotency-conflict UI were not browser-verified. This is not a claim that every DOC browser scenario passed. API tests cover the relevant authorization and idempotency behavior. This is not formal Phase 2 closure. `SS-10` is **CLOSED / IMPLEMENTED**. `SS-15` is **CLOSED / IMPLEMENTED** as Option C. `SS-11`, `SS-12`, `SS-14`, `SS-20`, `SS-24`, `SS-27`, and `SS-31` are approved. The rule text is the approved-rule column in `31-phase-2-final-implementation.md` and in `12-open-questions.md`. They are not open. The Actual Booking cancellation actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The quantity-reduction command is implemented in the working tree as `POST /api/v1/actual-bookings/:id/reduce` and verified on 8 December 2026 by the actual-booking API tests, the Actual Booking screen tests, and the release, confirm, reserve, and cancel regression tests. Migration `20261208160000_actual_booking_quantity_reduction` is applied to the local development database `act` and to the local test database `act_test`. Cut-off history viewers are DECIDED / CLOSED as OD-CO-01 on the same date. The FD-S18 sentence in `docs/requirements/permission-matrix.md` was aligned on 8 December 2026. No permission key or grant was changed.

The 8 December 2026 Customer UAT for Cut-off History and Actual Booking cancellation is recorded in `docs/architecture/customer-uat-technical-design.md` section 11. Both feature scopes, and the combined result, are **PASS WITH CONDITIONS**. That UAT does not replace the browser limitations in the paragraph above, does not claim full browser coverage, and does not itself close FD-S18. The FD-S18 business rules are CLOSED by a separate user approval on 8 December 2026.

**Historical position, 6 December 2026, before that implementation:**

- B-02 is satisfied for Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, and Contacts. Those masters exist. Booking does not. Do not create a second copy of a master.
- Monthly Pool is the confirmed implementation design. Pre-Confirm cancellation is confirmed. `SS-20` as-of balance stays open. B-05 is stale where it says those selected effects were never written down. FD-R01 is not an unresolved conflict. §6.7 was not amended and is not the implementation structure.
- On 6 December 2026 the owner confirmed Package 1, Package 2, and the idempotency contract. B-01, B-03, and B-06 are closed as decision blockers. The design is in `04` through `10`, with the corrections in this pass. No quantity table, allocation API, or idempotency store is implemented.
- `monthly_pool_references` is a Destination inactivation anchor. It is not the quantity model.
- The same-record conversion in the audit body is historical. Confirm does not convert a Spare Booking into an Actual Booking.
- Explicit Release of a whole Reserved or Confirmed allocation is confirmed. It does not require Actual Booking cancellation. At that date, Actual Booking integration remained unresolved. That open integration did not block the documented Monthly Pool, Reserve, Confirm, Explicit Release, pre-Confirm cancellation, or history-read design. This documentation update does not make the system implementation-ready.

**Scope of this document:** Repository baseline, design-pack traceability, and blockers. The audit body does not close the other still-open `SS-` decisions. `SS-10` and `SS-15` were closed later and are recorded in `31-phase-2-final-implementation.md`. It does not change application code. The pending rows and hard-delete sentences below are the 3 December audit.

**Historical assessment, 6 December 2026:** Spare Space remained **not implementation-ready**. The 3 December sentence below that Phase 2 is not formally design-approved is the historical audit. The 6 December confirmation is the business design for the packages it names. It was not permission to write code. That assessment is not the current working-tree status. The current status is the paragraph above and `31-phase-2-final-implementation.md`.

## 1. Repository baseline

The workspace is a pnpm monorepo. Phase 1 is closed and is the only shipped product behavior.

| Area | What exists |
|------|-------------|
| API | NestJS 12. Modules: auth, users, permissions, health, Prisma. Global prefix `/api`, URI version `1`. Zod on the API. Creates return HTTP 200. Errors are `{ statusCode, message }`. |
| Data | PostgreSQL via Prisma 7. Tables: `roles`, `permissions`, `role_permissions`, `users`, `refresh_tokens`, `security_audit_events`. Migrations: `20261201120000_init`, `20261201160000_phase_1b1_permission_foundation`. SQL-only checks on email, `version >= 1`, and the active refresh-token index. A later schema diff must not drop them. |
| Auth | Access token plus refresh rotation, argon2 passwords, Redis login-abuse controls, pino redaction of authorization headers, cookies, passwords, tokens, and secrets. |
| Authorization | Keys seeded for `booking.view`, `booking.update`, `spare_space.view`, `spare_space.update`, `destination.create_update`, `destination.import_export`, plus user and security keys. `PermissionGuard` allows only `manage`. `allows(view)` accepts `view` and `manage`. A missing row is `missing`, which is neither a stored grant nor a stored deny. Super Admin's direct `manage` is seeded. DOC's `deny` is not copied onto Super Admin. |
| Web | Next.js 16, React 19, Tailwind 4, TanStack Query. One page: health. Shared UI: `Card`, `Badge`. No login shell, no table, no form library. |
| Tests | Vitest and Supertest on the API. Vitest and Testing Library on the web. Playwright is named in the requirements and is not installed. `GET /api/v1/spare-space` and `GET /api/v1/bookings` are asserted absent. |
| Not present | Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, Booking, Coast Document, Spare Space, allocation, ledger, idempotency store, error-log store. |

`security_audit_events` stores actor, action, target type, target id, and time. It has no quantity, reason, or old/new value. It cannot be the space ledger.

## 2. Existing reusable components

Safe to reuse without changing Phase 1 behavior:

- `configureApp` prefix and versioning, `AllExceptionsFilter`, Zod request parsing, Prisma `$transaction`, `SELECT … FOR UPDATE` and `version` on user updates.
- `effectivePermission` and `allows`. A Spare Space read route needs a view check. `PermissionGuard` unchanged would reject DOC on `spare_space.view`, because that guard requires `manage`.
- Pino `redactPaths` for tokens and secrets.
- Web `Card`, `Badge`, TanStack Query provider, generated API client. The client must be regenerated after any new OpenAPI document. TanStack Table, React Hook Form, Zod on the web, and Playwright are not installed. Adding them needs a separate justification.

Phase 1 files that a later milestone must not edit unless a dependency is found and approved: auth module, refresh-token schema, permission seed rows, `PermissionGuard` semantics, `security_audit_events` shape, the two existing migrations.

## 3. Confirmed requirements

These are stated by `docs/requirements/requirements-and-architecture.md` or the permission matrix, and the design pack traces them.

| ID | Rule |
|----|------|
| R-01 | Spare Booking is associated with Vessel/Voyage |
| R-02 | WC and EC are separate |
| R-03 | One Coast Document can contain many Vessel Tables |
| R-04 | An ETD change keeps the old and the new value. Which ETD is `SS-24` and is not confirmed |
| R-05–R-08 | Agreed, Allocated, Available = Agreed minus active allocations, and Reserved and Confirmed are not double-counted |
| R-09 | No negative available, no over-allocation, no concurrent over-allocation, no double release, no quantity change without transaction history |
| R-10–R-11 | Booking is cancelled, not deleted. Cancellation has a reason, actor, time, immediate space return, and allocation history |
| R-12 | Booking status transitions must be defined before booking implementation |
| R-13 | Draft can be saved with Customer and Vessel/Voyage. Shipper, consignee, ETD, and space may be added later |
| R-15–R-17 | `spare_space.view` / `spare_space.update` and `booking.view` / `booking.update` as seeded. Admin and CS match on those cells. DOC is view and update deny |
| R-18 | Carrier, Vessel, and Voyage cardinality in requirements §6.5. Carrier field list is requirements open question 6 |

`SS-09` and the race outcome in `SS-19` are confirmed. The row-lock technique is proposed, not confirmed. `SS-28` confirms the two existing keys and Admin = CS. Mapping allocate and release onto `spare_space.update` is proposed. `SS-32` confirms a reason for booking cancellation only.

## 4. Selected requirements — historical 3 December audit

These rows are the audit as of 3 December 2026. They are not the active design. Same-record conversion in this table is historical. The 6 December confirmation controls. This audit does not authorize implementation.

| ID | Selected direction | Blocker |
|----|--------------------|---------|
| SS-05 | Reserve creates Reserved allocations and is all-or-nothing. Confirm converts the same booking record and transitions those rows. Confirm does not insert a second allocation and does not deduct Available again | Master identity, unit, and the quantity model are unresolved. Idempotency storage is unresolved |
| SS-06 | Reserved and Confirmed are states of one allocation. Both count. Available = Agreed − (Reserved + Confirmed). Confirm is all-or-nothing. Partial confirmation is cancelled. A second Confirm is rejected | Same as SS-05. The active-sum reading is selected, not a requirements-source confirmation |
| SS-07 | Actual Booking cancellation releases linked Reserved and linked Confirmed only. A later cancellation command is rejected and writes nothing | Who may cancel has no matrix cell. Pre-Confirm cancellation is still open in the pack |
| SS-17 | One lifecycle record, many allocations, each with exactly one Spare Space source | Cross-voyage split is still open |
| SS-22 | Spare Booking and Actual Booking are stages of one record. An allocation links to at most one Actual Booking | No second booking table is authorized by this decision |
| SS-26 | No automatic expiry. Explicit Release returns the released quantity and keeps history | Who may release, whether one Release covers only some allocations, and the request shape are open |
| SS-34 | Idempotency-Key is mandatory on Reserve, Confirm, explicit Release, Pre-Confirm Spare Booking Cancellation, and Actual Booking Cancellation. Same key and identical payload return the original result. A different payload is rejected without processing. Concurrent identical requests wait. The key, fingerprint, and result are kept permanently | Fingerprint, uniqueness scope, wait limit, crash recovery, storage, and HTTP statuses are open. The pack says to implement the key only after those are reconciled |

## 5. Pending decisions

**PENDING CONFIRMATION** or **PROPOSED** in the pack. They must not be implemented as if they were approved.

| ID | Open question |
|----|----------------|
| SS-01 | Quantity unit |
| SS-02 | Container types |
| SS-03 | How WC and EC quantities are stored |
| SS-04 | Whether Agreed may change after allocation |
| SS-08 | A reuse policy beyond the selected available-increase arithmetic |
| SS-10 | Voyage change. Historical pending row. Later status: **CLOSED / IMPLEMENTED**. See `31-phase-2-final-implementation.md` |
| SS-11 | Carrier change |
| SS-12 | Whether an ETD change does more than keep old and new values |
| SS-13 | Whether destination is stored on Spare Space, and whether it can change |
| SS-14 | Whether a manual adjustment exists |
| SS-15 | Whether space rows, allocations, or history may be deleted. Historical pending row. Later status: **CLOSED / IMPLEMENTED** as Option C, without a direct `DELETE` grant. See `31-phase-2-final-implementation.md` |
| SS-16 | Duplicate key |
| SS-18 | Many bookings sharing one space record. Proposed, not selected |
| SS-20 | Whether past Agreed, Allocated, and Available must be reproducible |
| SS-21 | Whether Carrier, Vessel, Voyage, and Destination exist before a Spare Space migration |
| SS-23 | Coast Document parent. Proposed, not selected |
| SS-24 | Which ETD |
| SS-25 | Allocation dimensions |
| SS-27 | Active, inactive, or no Spare Space status |
| SS-29 | Who may view Spare Space history. The matrix says **ยังไม่ระบุ** |
| SS-30 | Integer or decimal quantity |
| SS-31 | UI language |
| SS-32 | Reasons other than booking cancellation |
| SS-33 | Stored or derived carrier. Proposed |

Historical open list inside selected items: pre-Confirm cancellation effect, who may cancel, who may explicitly release, Release request shape, cross-voyage split, and how a Reserved allocation remains linked after conversion. Current status: who may cancel is FD-S17, DECIDED / CLOSED, and who may explicitly release is FD-S16, CONFIRMED. Partial Actual Booking cancellation is FD-S18 and its business rules are CLOSED on 8 December 2026. The other items in that historical list are not FD-S18.

## 6. Critical blockers

These blocker sections, including B-01 through B-06, are the 3 December 2026 historical record. They are not the current blocker inventory. Current status is the opening status of this file and `31-phase-2-final-implementation.md`.

### B-01 — Two different quantity models

**BLOCKED.** The design pack and requirements §6.7 describe Spare Space on a voyage, separated into WC and EC, with a Coast Document and Vessel Tables (`SS-03`, `SS-23`). The implementation request's M3 describes a Monthly Pool of Carrier, Destination, Month, and quantity by Container Type, with voyage allocation from that pool.

Those models do not share a row identity. Implementing the Monthly Pool would invent a master the pack does not contain. Implementing the Coast Document would ignore the model named in this request. No milestone can create a quantity table until one model is chosen.

Related contradictions inside the request, measured against the pack:

| Request | Pack |
|---------|------|
| Destination is immutable after creation | `SS-13` is pending. Destination may not be a Spare Space column at all |
| Hard delete when no Voyage Allocation exists | Historical blocker. `SS-15` was pending here. Principle 6 forbids deleting business data that must keep history. The matrix forbids deleting Booking, Customer, Shipper, Consignee, and Destination. It does not grant a Spare Space delete. Later status: **CLOSED / IMPLEMENTED** as Option C, without a direct `DELETE` grant |
| No unique constraint on Carrier + Destination + Month | `SS-16` is pending. The absence of that one key does not approve a different key |
| Container Type breakdown | `SS-02` is pending. No type list exists |
| Agreed edits require a reason and append-only history, and a reduction below Reserved + Confirmed is rejected | History for a quantity change is confirmed. A reason on an Agreed edit is `SS-32`, pending. The reduction rule is `SS-04` option A, pending |

### B-02 — Master data does not exist, and its edit permission is not granted

**BLOCKED** for any foreign key to Carrier, Vessel, Voyage, Destination, Customer, Shipper, or Consignee.

Requirements §13 places those masters in its Phase 2 and Spare Space in its Phase 3. This assignment names Spare Space as Phase 2. `SS-21` records that conflict and does not choose. Carrier fields are requirements open question 6. The matrix does not say which role may edit Carrier, Vessel, or Voyage. **ยังไม่ระบุ** is neither a grant nor a denial. Creating those masters with an assumed editor would invent a permission.

### B-03 — Idempotency cannot be implemented from the selected behavior alone

**BLOCKED** for Reserve, Confirm, Release, and both cancellation commands, because `SS-34` makes the key mandatory and leaves the contract incomplete:

- Payload fingerprint canonicalization and hash
- Key uniqueness scope and operation namespace
- Concurrent wait limit
- Recovery when the first request is stuck or the process crashes
- Where the permanent result is stored and how it is serialized
- HTTP status and error body for a missing key, a changed payload, or a replay

A different key is a new command. It is not a retry. Choosing a status code, a hash, or a table would decide these items.

### B-04 — New access rules do not fit the existing permission keys

**BLOCKED** for Historical Balance, Space Allocation Error Logs, and any history screen.

The request says:

- DOC cannot view Historical Balance.
- Only Super Admin and Admin can view error logs. CS and DOC cannot.
- DOC can view Booking Activity Timeline and Reasons.
- Do not invent a permission key.

Admin and CS are identical on `spare_space.view`, `spare_space.update`, `booking.view`, and `booking.update`. No existing key allows Admin and Super Admin while denying CS. `security.manage` is Super Admin only, so it cannot admit Admin. `users.manage` is not an error-log permission. `spare_space.view` grants DOC read access, so it cannot express "DOC cannot view Historical Balance" without a new cell.

`SS-29` and the matrix line "who may view Booking, Spare Space, and Cut-off history" are **ยังไม่ระบุ**. Storing a deny for DOC, or a grant for Admin that CS does not share, requires a matrix change. That change is a Phase 1 permission-data change and needs explicit approval. It is not an implementation detail.

Who may cancel an Actual Booking is also unresolved. `booking.update` deny already stops DOC. It does not say that every holder of `booking.update` may cancel.

### B-05 — The request closes pack questions the pack still marks open

These statements appear as implementation rules in the request. They are not selected in the 13 design documents. Implementing them would silently convert pending items.

| Request rule | Pack status |
|--------------|-------------|
| Pre-Confirm cancellation releases all remaining Reserved allocations of that Spare Booking | Open in `SS-07`. The key is required. The effect is not defined |
| Partial Actual Booking cancellation is not allowed | Open in `SS-07` |
| Release is partial, all-or-nothing per request, and writes Release Events with before, released, and remaining | `SS-26` does not select partial scope or the event shape |
| `SS-20` as-of balance, source events, four scopes, container-type breakdown, Asia/Bangkok, inclusive boundary, opening events, and as-known-at-the-time corrections | `SS-20` is pending. The pack's technical note prefers a ledger plus current balances if an as-of query is later required. It does not select this contract |
| Customer Booking: one Monthly Pool, one Voyage, one Destination, one Container Type, one Shipper, one Consignee; Confirm requires Reserved = Booking Quantity; quantity lock after Confirm; Actual Quantity recorded once and sets COMPLETED | Not in the pack. Requirements §6.8 say the booking state machine must be defined first (`R-12`). Customer, Shipper, and Consignee tables do not exist |
| Error log retention of 30 days, drawer and bottom sheet, copy-button matrix, generic message `Unable to load space allocation` | Not in the pack. The copy-button matrix is explicit in this request and can be kept as a UI rule once an error-log permission exists |

### B-06 — Quantity storage and Spare Space identity

**BLOCKED** for the first migration even after a model is chosen, until `SS-01` and `SS-30` choose the unit and the numeric type. A float column is already forbidden. `SS-03`, `SS-16`, `SS-23`, and `SS-27` still block the Coast Document shape. `SS-02` blocks a container-type column.

## 7. Dependency map

```text
Decisions B-01, B-02, B-06
        |
        v
Masters that the chosen model actually references
        |
        v
Spare Space / pool row, Agreed, opening history
        |
        +--> Available formula and ledger writes
                |
                v
        Reserve, Confirm, Release, cancellation
                |
                +--> needs B-03 before any of those writes
                +--> needs B-04 before cancel, history, and error logs
                |
                v
        Customer Booking integration
                |
                +--> needs the booking state machine and master records
                |
                v
        Historical balance, UI, error logs, automated tests of those paths
```

Confirmed guards can be designed beside this chain. They cannot be attached to routes that do not exist. No Spare Space module is independent of B-01.

The pack roadmap (`11-development-roadmap.md`) uses a different milestone list: masters, Spare Space master, ledger, allocation, overview, cancellation. This request's M3 Monthly Pool replaces that master. The two roadmaps cannot be executed together.

## 8. Proposed implementation milestones

None of these are started. Each one waits on the blockers named beside it.

| Milestone | Ready now | Waits on |
|-----------|-----------|----------|
| M0 Readiness | This document | — |
| M1 Masters | No | `SS-21`, carrier fields, and a matrix cell for who may edit each master. Do not create a second copy of a master |
| M2 Spare Space foundation | No | B-01, B-02, B-06. Do not create Coast Document tables while the Monthly Pool is still a candidate, or the reverse |
| M3 Monthly Pool | No | B-01. The pool rules in the request are not pack decisions |
| M4 Reserve, Confirm, Release, cancellation | No | M2 or M3, plus B-03, B-04, and B-05 |
| M5 Customer Booking | No | Booking state machine, Customer, Shipper, Consignee, and the chosen space model |
| M6 Historical balance | No | `SS-20` and B-04. Do not use `security_audit_events` |
| M7 Frontend | No | A real API for the screen. Health, Card, and Badge can stay as they are |
| M8 Error logging | No | B-04. The generic message and the copy-button matrix are recorded below as request text, not as an implemented feature |
| M9 Tests | No | The milestone they cover. Existing Phase 1 tests stay in place |

Request text to preserve if M8 is later unblocked:

| Field | Copy control |
|-------|----------------|
| Booking ID | Yes, only when a value exists |
| Request ID | Yes, only when a value exists |
| Timestamp | No |
| Error Message | No |
| HTTP Status | No |

Success feedback in that request is the text `Copied!` beside the button for 2 seconds, with no toast. The stored message is `Unable to load space allocation`. Tokens and secrets stay out of the log. Those details do not unblock B-04.

## 9. Files expected to change

This audit adds only this report.

A later implementation, after the blockers are decided, is expected to add new Prisma models and a new migration, new Nest modules, new web routes, a regenerated API client, and new tests. It is not expected to edit Phase 1 auth, the permission seed, or the existing migrations unless the user approves a named permission-matrix change.

Files that must stay unchanged in M0:

- `apps/**`
- `packages/**`
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/**`
- Phase 1 documents
- Environment files
- Dependencies

## 10. Risks and migration considerations

- A Spare Space migration that runs before `voyages` exists cannot add `voyage_id`. A Monthly Pool migration cannot add `carrier_id` or `destination_id` until those tables exist.
- Prisma cannot represent the Phase 1 SQL-only checks. A generated migration that drops them is a Phase 1 defect.
- `ON DELETE RESTRICT` is the Phase 1 foreign-key convention. Cascade delete would remove history.
- A cached available quantity updated outside the quantity transaction can drift from the allocation sum. The pack's reconciliation check reports drift and does not rewrite history.
- Idempotent replay must not append a second ledger row. A rejected business duplicate must append nothing.
- Confirm must not post a second quantity.
- Hard delete of a pool conflicts with principle 6 and with `SS-15` until that decision is made. Historical. `SS-15` is now **CLOSED / IMPLEMENTED** as Option C, without a direct `DELETE` grant.
- Error-log retention of 30 days needs a store and a deletion job. The pack selects no scheduled job. A deletion job for logs is not a release of Reserved space, and it is not approved by this sentence.
- Web UI language is `SS-31`. The only shipped page is English. New labels should not invent a bilingual contract.
- No commit and no push were made.

## 11. Traceability summary

| Classification | Count in the register | Implementation in this audit |
|----------------|----------------------|------------------------------|
| Confirmed | SS-09, SS-19 outcome, SS-28 keys, SS-32 cancellation reason, plus R-01 through R-18 | Not coded. They constrain later work |
| Selected / pending formal design approval | SS-05, SS-06, SS-07 boundary, SS-17, SS-22, SS-26, SS-34 behavior | Blocked by B-01 through B-05 |
| Pending or proposed | SS-01 through SS-04, SS-08, SS-10 through SS-16, SS-18, SS-20, SS-21, SS-23 through SS-25, SS-27, SS-29 through SS-33, and the technical remainder of SS-34 | Not converted into rules. This count is the 3 December classification. `SS-10` and `SS-15` are no longer pending |

## 12. Decisions received on 3 December 2026

| Question | Answer |
|----------|--------|
| Quantity model | The Monthly Pool rules in the implementation request replace the design-pack voyage and coast grain. Recorded in `03-business-rules-register.md`. Requirements §6.7 is unchanged and still describes WC/EC and a Coast Document |
| Masters | The user will specify master fields and who may edit each master in a follow-up. No master table is created in this turn |
| Access split | The user will approve a named permission-matrix change before Historical Balance or error-log screens are built. No key is added in this turn |
| Open effects | The rules written in the implementation request are recorded as SELECTED / PENDING FORMAL DESIGN APPROVAL. `SS-34` technical details stay unresolved because the request says to reconcile them before implementing idempotency. Partial cancellation of an active Actual Booking was not given a new sentence in that request. FD-S18 business rules are CLOSED by user approval on 8 December 2026 |

## 13. Still required before coding

1. Master field lists, and who may edit Carrier, Vessel, Voyage, Destination, Customer, Shipper, and Consignee.
2. The exact permission-matrix text for Historical Balance and Space Allocation Error Logs.
3. The container-type list (`SS-02`) and the quantity unit and numeric type (`SS-01`, `SS-30`).
4. Whether the Coast Document scope remains inside historical balance after the Monthly Pool replacement.
5. The `SS-34` fingerprint, key scope, wait limit, crash recovery, result storage, and HTTP statuses.

No application file, Prisma schema, or migration was changed.
