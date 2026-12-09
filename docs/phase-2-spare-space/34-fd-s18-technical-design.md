# FD-S18 — Technical Design: Actual Booking Quantity Reduction

**Document type:** Technical Design\
**Project:** American Commercial Transport (Thailand)\
**Feature:** Partial Actual Booking Cancellation / Quantity Reduction\
**Decision reference:** FD-S18\
**Status:** APPROVED FOR IMPLEMENTATION — USER AUTHORIZED COMPLETE FD-S18 DELIVERY\
**Date:** 8 December 2026\
**Business-rule authority:** `33-fd-s18-business-rules-specification.md`. BR-01 through BR-22 and Decisions A–D are approved and CLOSED. This document does not reopen them.

The user authorized the complete FD-S18 delivery on 8 December 2026, including this design and its implementation. That authorization is not a separate design review. Business Rules stay CLOSED.

Implemented by migration `20261208160000_actual_booking_quantity_reduction`, `POST /api/v1/actual-bookings/:id/reduce`, Reduction History on the existing detail GET, and the Actual Booking detail screen. FD-S17 and FD-S16 routes are unchanged.

## 1. Purpose

This design specifies one new command, quantity reduction, on top of the current Actual Booking and Allocation implementation. It translates the approved rules into a route, a transaction, a history row, and a detail-screen interaction.

The command is not FD-S17 Full Cancellation and it is not FD-S16 Explicit Release.

| Command | What it changes |
|---|---|
| FD-S18 reduction, new quantity above 0 | The selected Actual Booking quantity, its one linked Allocation quantity, Available (derived), and Reduction History. Allocation stays `confirmed`. Actual Booking stays `active`. |
| FD-S18 Reduction to Zero | The selected Actual Booking becomes `cancelled`. Its one linked Allocation becomes `released`. Available increases by the current matched quantity. Reduction History is written. Other Actual Bookings stay as they are. The parent Spare Booking stays as it is. |
| FD-S17 Full Cancellation | Unchanged. Cancels the selected Actual Booking with kind `user`, cascade-cancels other active Actual Bookings on the same Spare Booking with kind `system_cascade`, releases every reserved or confirmed allocation on that Spare Booking, and cancels the parent Spare Booking. |
| FD-S16 Explicit Release | Unchanged. Releases one whole reserved or confirmed allocation. It does not require Actual Booking cancellation and it is not a partial release. |

## 2. Sources inspected

Authoritative rules and grants:

- `docs/phase-2-spare-space/33-fd-s18-business-rules-specification.md`
- `docs/phase-2-spare-space/03-business-rules-register.md`
- `docs/phase-2-spare-space/08-authorization-matrix.md`
- `docs/requirements/permission-matrix.md`
- `docs/phase-2-spare-space/31-phase-2-final-implementation.md`
- `docs/architecture/customer-uat-technical-design.md` for the FD-S17 UAT boundary only

Current code and schema, which this design follows where they already match the rules:

- `apps/api/src/spare-space/actual-bookings.controller.ts`
- `apps/api/src/spare-space/actual-booking.command.ts`
- `apps/api/src/spare-space/idempotency.ts`
- `apps/api/src/spare-space/reserve.fingerprint.ts`
- `apps/api/src/spare-space/monthly-pool.guards.ts`
- `apps/api/src/spare-space/monthly-pool.rules.ts`
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20261206120000_reserve_workflow/migration.sql`
- `apps/api/prisma/migrations/20261206130000_actual_booking_integration/migration.sql`
- `apps/web/src/features/spare-space/actual-bookings-screen.tsx`

## 3. Current behavior this design must not change

`POST /api/v1/actual-bookings/:id/cancel` stays the FD-S17 command. Its lock order for a linked booking is monthly pool, quantity rows in container-type order, spare booking, every allocation of that spare booking by id, then every linked actual booking by id. It writes `cancellation_kind = 'user'` on the initiator and `system_cascade` on the others, releases every `reserved` or `confirmed` allocation, and sets the spare booking `cancelled_at`.

`PATCH /api/v1/actual-bookings/:id` stays the existing edit. On a linked booking it rejects a container type or quantity that does not match the allocation. It does not return quantity to Available. FD-S18 must not be implemented by weakening that check.

`POST` Explicit Release stays whole-allocation release through `spare_space.update`. Partial Release is not added.

Available is not a stored column. `availableQuantity` is agreed minus reserved minus confirmed. A confirmed allocation whose quantity falls, or whose status becomes `released`, increases Available on the next read. Reduction does not insert a `monthly_pool_quantity_changes` row and does not change agreed quantity. BR-06 forbids an Available pre-check because the command returns space.

One Actual Booking links to at most one Allocation. The trigger `allocations_keep_actual_booking_link` rejects a change to `actual_booking_id` once it is set. Reduction keeps that link.

Idempotency is `withIdempotency`: same user, operation, and key with the same SHA-256 fingerprint replays the stored HTTP 200 body; a different fingerprint returns 409 "Idempotency key was reused with a different request". Business failures roll back and are not stored. Deadlock `40P01` retries up to three times, then 409 `DATABASE_DEADLOCK`. Lock wait `55P03` returns 409 with `QUANTITY_LOCK_TIMEOUT` or `ALLOCATION_LOCK_TIMEOUT`.

There is no `security_audit_events` write in the spare-space commands. BR-17 does not require the central audit log. Reduction History is a dedicated append-only table, the same pattern as `actual_booking_events` and `allocation_events`.

## 4. Conflicts between the approved rules and the current schema

These are implementation constraints. They do not change the business outcome. Migration `20261208160000_actual_booking_quantity_reduction` resolves them.

| Approved outcome | Current database | Design consequence |
|---|---|---|
| New quantity 0 is stored as the Actual Booking quantity, and the booking is `cancelled` | `actual_bookings_quantity_check` requires `quantity >= 1`. The cancel-pair check allows `cancellation_kind` of `user` or `system_cascade` only | A later migration allows quantity `0` only for the reduction cancellation described in section 8. FD-S17 rows stay `quantity >= 1` with kind `user` or `system_cascade` |
| Reduction History stores Previous, New, and Returned quantities, including New = 0 | `actual_booking_events.quantity` and `allocation_events.quantity` must be `>= 1`. Event values are `created`, `updated`, `cancelled` and `reserved`, `confirmed`, `released` | Previous, New, and Returned live on a new append-only reduction table, where New may be 0. Existing event quantity columns stay `>= 1` and store the returned amount, which is always at least 1 |
| Allocation at zero is `released`, not quantity 0 | `allocations_quantity_positive` requires `quantity >= 1`. FD-S17 release keeps the quantity and changes status | Reduction to Zero does not write allocation quantity 0. It sets status `released` and leaves the quantity column at the previous positive quantity. Available rises because a released row leaves the confirmed sum |
| The selected booking is cancelled without cascade | Kind `user` is the FD-S17 initiator today | Reduction to Zero uses a new kind `reduction` so FD-S17 reports that count kind `user` are not mixed with this command. The business result is still one cancelled Actual Booking, one released Allocation, and no cascade |

No Actual Booking number column exists. BR-10 "Actual Booking Number" maps to `actual_bookings.id`. This design does not create a number sequence.

## 5. Architecture and flow

```mermaid
sequenceDiagram
  participant User
  participant Detail as Actual Booking Detail
  participant API as NestJS ActualBookingsController
  participant Cmd as ActualBookingService
  participant DB as PostgreSQL

  User->>Detail: Enter new quantity and reason
  alt New quantity is 0 and the user does not confirm
    Detail-->>User: No request. Nothing changes
  else User submits
    Detail->>API: POST /actual-bookings/:id/reduce
    API->>API: Both manage guards, Zod, Idempotency-Key
    API->>Cmd: reduce
    Cmd->>DB: BEGIN, locks, validate, write, idempotency insert, COMMIT
    DB-->>Cmd: Result or rollback
    Cmd-->>Detail: 200 body or 4xx
    Detail-->>User: Result, or reload on stale data
  end
```

Responsibilities:

- The detail screen collects the quantity, the reason, and, only for zero, the warning acknowledgement. Declining the warning does not call the API.
- The controller parses the body, requires both existing guards, and passes the signed-in user id.
- The service owns the transaction, locks, validation against locked rows, history insert, and idempotency. It does not call `executeCancel`.
- The database commits the booking, the allocation, the reduction row, the ledger events, and the idempotency row together, or rolls all of them back.

Available has no write of its own. It changes because the locked allocation quantity or status changes before commit.

## 6. API contract

One command. No list endpoint and no second history endpoint.

### 6.1 Reduce

`POST /api/v1/actual-bookings/:id/reduce`

Guards, both required, same pair as cancel:

- `BookingUpdateGuard` — `booking.update` at manage
- `MonthlyPoolUpdateGuard` — `spare_space.update` at manage

Header `Idempotency-Key`: required, trimmed, length 1 to 255. Missing or longer is HTTP 400 `{ statusCode: 400, message: "Invalid request" }`.

Request body, strict object:

| Field | Rule |
|---|---|
| `newQuantity` | Integer, `>= 0` |
| `reason` | String, trimmed, length at least 1 |
| `version` | Integer, `>= 1`. The version the screen loaded |
| `confirmZero` | Boolean. Required `true` when `newQuantity` is 0. Required `false` when `newQuantity` is above 0 |

`containerType` is not a field. A body that contains it fails the strict parse with HTTP 400. The server keeps the stored container type.

Success HTTP 200:

```json
{
  "actualBookingId": "uuid",
  "previousQuantity": 10,
  "newQuantity": 6,
  "returnedQuantity": 4,
  "reason": "Customer reduced the order",
  "reasonKind": "reduction",
  "actorUserId": "uuid",
  "reducedAt": "2026-12-08T08:00:00.000Z",
  "allocationId": "uuid",
  "allocationStatus": "confirmed",
  "containerType": "40HC",
  "actualBookingStatus": "active",
  "version": 2
}
```

`reasonKind` is `reduction` when `newQuantity` is above 0 and `cancellation` when it is 0. At zero, `allocationStatus` is `released` and `actualBookingStatus` is `cancelled`. `returnedQuantity` is always `previousQuantity - newQuantity`.

Operation name for idempotency: `actual_booking_reduce`.

Fingerprint, SHA-256 of the canonical JSON already used by `reserve.fingerprint.ts`:

- `operation`: `actual_booking_reduce`
- `resourceId`: the Actual Booking id, lower case
- `userId`: the actor id, lower case
- `payload`: `newQuantity`, trimmed `reason`, `version`, `confirmZero`

The same key and the same fingerprint replay the stored 200 body and write nothing. The same key with a different payload, version, or confirmation flag returns 409 "Idempotency key was reused with a different request" and writes nothing. A failed validation does not store a record, matching the current commands.

### 6.2 Read history

Extend the existing `GET /api/v1/actual-bookings/:id` body. Guard stays `MonthlyPoolViewGuard` (`spare_space.view` at view, which also accepts manage).

Add `reductions`, sorted by `reducedAt` descending and then id descending:

```json
{
  "id": "uuid",
  "containerType": "40HC",
  "quantity": 6,
  "status": "active",
  "version": 2,
  "reductions": [
    {
      "id": "uuid",
      "previousQuantity": 10,
      "newQuantity": 6,
      "returnedQuantity": 4,
      "reason": "Customer reduced the order",
      "reasonKind": "reduction",
      "actorUserId": "uuid",
      "reducedAt": "2026-12-08T08:00:00.000Z"
    }
  ]
}
```

The existing fields stay. Cancelled bookings still return the full `reductions` array. DOC can call this GET and cannot call the POST.

## 7. Validation

Checked in this order. A failure rolls back and does not increment `version`.

| Step | Rule | Result |
|---|---|---|
| Parse | Integer `newQuantity >= 0`, trimmed reason, version, `confirmZero` matches the quantity, no extra fields | 400 "Invalid request" |
| Identity | Actual Booking row exists after the id lock | 404 "Actual Booking not found" |
| Status | `status = 'active'` | 409 "Actual Booking is already cancelled" |
| Link | Exactly one allocation with this `actual_booking_id` | 409 "Actual Booking has no linked Allocation" |
| Allocation status | Status is `confirmed`. `released`, `reserved`, or any other status is rejected | 409 "Allocation is already released" for `released`. 409 "Allocation cannot be reduced" otherwise |
| Match | Booking quantity equals allocation quantity, and container types are equal. Compared only after both rows are locked | 409 "Actual Booking quantity and Allocation quantity must match before reduction" |
| Direction | `newQuantity` is strictly less than the locked booking quantity | 409 "New quantity must be lower than the current quantity" |
| Zero flag | `newQuantity = 0` requires `confirmZero = true`. Above 0 requires `false` | 400 if the flag does not match. The UI never sends the request when the user declines |
| Version | `request.version` equals the locked `actual_bookings.version` | 409 "Actual Booking changed before the command completed" |
| Container type | Not updated. The locked value is copied onto the history row | No client-supplied type is accepted |
| Available | Not read and not rejected | BR-06 |
| Scope | No other Actual Booking id is updated. `spare_bookings.cancelled_at` is not set | BR-12, Decision C |

Returned quantity is computed once from the locked previous quantity: `previousQuantity - newQuantity`. It is at least 1. A later reduction uses the new matched pair. The earlier returned amount is not added again.

When `newQuantity` is above 0 the reason is the Reduction Reason. When it is 0 the same `reason` field is the Cancellation Reason. The server does not accept a second reason field.

## 8. Transaction and locks

The command uses the existing `withIdempotency` transaction. Business writes and the idempotency insert commit together.

Lock order, chosen so it nests inside the FD-S17 order and does not take the other allocations or the other bookings:

1. Read the allocation linked to this Actual Booking. If the read sees a link, lock the monthly pool (`FOR UPDATE`), then its quantity rows in `20GP`, `40DC`, `40HC` order, then the spare booking (`FOR UPDATE`).
2. Lock only that allocation by id (`FOR UPDATE`).
3. Lock only this Actual Booking by id (`FOR UPDATE`).
4. If the first read saw no link, lock this Actual Booking only, then read the link again. A link that appeared throws the existing restart signal and the command retries the linked order, up to three times, then 409 "Actual Booking changed before the command completed". If it is still unlinked, return the not-linked 409.

The spare-booking lock is a serialization point with FD-S17. It is not permission to cancel that booking. After the lock, the command updates one allocation and one actual booking.

Writes when `newQuantity` is above 0:

- `actual_bookings.quantity = newQuantity`, `version = version + 1`, `updated_at` now. Status stays `active`. Cancel columns stay null.
- `allocations.quantity = newQuantity`. Status stays `confirmed`. `container_type`, `actual_booking_id`, voyage, and pool stay unchanged.
- Insert one reduction row.
- Insert one `actual_booking_events` row, event `quantity_reduced`, quantity = returned quantity.
- Insert one `allocation_events` row, event `quantity_reduced`, quantity = returned quantity, reason = the reduction reason.

Writes when `newQuantity` is 0:

- `actual_bookings.status = 'cancelled'`, `quantity = 0`, `cancel_reason` = the reason, `cancelled_at` now, `cancellation_kind = 'reduction'`, `initiated_by_actual_booking_id` null, `cancelled_by_user_id` = the actor, `version = version + 1`.
- `allocations.status = 'released'`, `released_at` now. Quantity, container type, and `actual_booking_id` stay unchanged.
- Insert one reduction row with `new_quantity = 0` and `returned_quantity = previous`.
- Insert one `actual_booking_events` row, event `quantity_reduced`, quantity = returned quantity, `cancellation_kind = 'reduction'`.
- Insert one `allocation_events` row, event `released`, quantity = the allocation quantity column, reason = the cancellation reason. This is the existing release ledger row. It is not a call to the Explicit Release command.

Each update uses a conditional `WHERE` on the locked id, the expected status, and the expected quantity. `rowCount` must be 1. Otherwise the transaction rolls back with 409 "Actual Booking changed before the command completed".

Concurrent reductions of the same booking serialize on the actual-booking row. The second request sees the new version or the new quantity and is rejected, unless it is an idempotent replay of the first request. Concurrent FD-S17 waits on the spare-booking lock. Whichever commits first leaves the other with a cancelled booking, a released allocation, or a version mismatch, and that other command rolls back its own work. FD-S17 still cascades when it is the command that runs. FD-S18 never cascades when it is the command that runs.

A request that still shows the pre-change version is the stale request in BR-13. The server rejects it and leaves the rows unchanged. The screen tells the user to reload.

## 9. Data model impact

No migration is applied by this document. Implementation would add the following. Existing FD-S16 and FD-S17 checks stay valid for their current rows.

### 9.1 New table `actual_booking_reductions`

Append-only. `act_runtime` receives `SELECT` and `INSERT` only. Update, delete, and truncate are rejected by a trigger, the same shape as `actual_booking_events`.

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | Primary key |
| `actual_booking_id` | uuid | Foreign key, restrict |
| `allocation_id` | uuid | Foreign key, restrict. The linked allocation |
| `container_type` | text | Copied from the locked booking. `20GP`, `40DC`, or `40HC` |
| `previous_quantity` | integer | `>= 1` |
| `new_quantity` | integer | `>= 0` and strictly less than `previous_quantity` |
| `returned_quantity` | integer | Equals `previous_quantity - new_quantity`, so `>= 1` |
| `reason` | text | Trimmed, length at least 1 |
| `reason_kind` | text | `reduction` or `cancellation` |
| `actor_user_id` | uuid | Foreign key to `users` |
| `created_at` | timestamptz | Default now. This is the history timestamp |

`reason_kind = 'cancellation'` if and only if `new_quantity = 0`.

### 9.2 Constraint changes required later

- Actual Booking quantity: `active` rows stay `>= 1`. A `cancelled` row with kind `reduction` has quantity `0`. A `cancelled` row with kind `user` or `system_cascade` stays `>= 1`, which is what FD-S17 writes today.
- `cancellation_kind` gains `reduction`. Kind `reduction` requires a null `initiated_by_actual_booking_id`, a cancellation reason, `cancelled_at`, and `cancelled_by_user_id`.
- `actual_booking_events.event` gains `quantity_reduced`. Its `quantity` stays `>= 1` and stores Returned Quantity.
- `allocation_events.event` gains `quantity_reduced` for a reduction that stays `confirmed`. Reduction to Zero uses the existing `released` event and does not need quantity 0.

`allocations.quantity` stays `>= 1`. The link trigger stays. Idempotency stays the existing `idempotency_records` table with the new operation name. No new permission table and no Available column.

## 10. Reduction History

The reduction table is the history BR-10, BR-16, BR-17, and BR-18 describe.

| Business field | Storage |
|---|---|
| Actual Booking Number | `actual_booking_id`. There is no separate number |
| Previous Quantity | `previous_quantity` |
| New Quantity | `new_quantity`, including 0 |
| Returned Quantity | `returned_quantity` |
| Reason | `reason`, with `reason_kind` saying which business reason it is |
| Actor | `actor_user_id` |
| Timestamp | `created_at` |

Rows are inserted, never updated. The detail screen shows every row for that booking, newest first, including after the booking is `cancelled`. The reduce action is hidden when the status is not `active`, so a cancelled booking cannot gain another row. DOC uses the existing view grant to read the GET. The central `security_audit_events` table is not written.

## 11. Frontend

The change is on the existing Actual Booking detail screen. The UI stays English. No language switcher.

Show the reduce form only when the loaded booking is `active`, an allocation id is present, and the session has both `booking.update` manage and `spare_space.update` manage. Hide it for DOC and for anyone missing either grant. The cascade-cancel form stays a separate control with its current warning. The reduce form must not use that warning and must not call `/cancel`.

Fields:

- New quantity, whole number, at least 0 and less than the quantity on screen.
- Reason, required. The label is "Reduction reason" when the quantity is above 0 and "Cancellation reason" when it is 0.
- Container type is shown and not editable.

When the entered quantity is 0, the screen shows a warning before submit: this cancels only this Actual Booking, sets only its linked Allocation to released, and does not cancel other Actual Bookings or the Spare Booking. An acknowledgement checkbox is required. Submit stays disabled until the reason is non-empty and the box is checked. Clearing the box or leaving the page sends no request. Actual Booking, Allocation, Available, and Reduction History stay unchanged.

The screen sends `version` from the GET body. It creates one Idempotency-Key for that submit. A network retry of that same submit reuses the key. A reload after 409 uses a new key.

States:

- Loading: the submit control is disabled and the screen says the reduction is in progress.
- Success: invalidate the detail query, show previous quantity, new quantity, returned quantity, reason, and time from the response.
- Failure: show the server message. Do not change the quantities on screen until a successful reload.
- Stale 409: show "Actual Booking changed before the command completed" and a reload action. Do not retry the old version.

Reduction History sits on the same detail card. Each row shows previous quantity, new quantity, returned quantity, reason, actor id, and timestamp. Cancelled bookings still show the list. Rows are not editable.

## 12. Authorization

No new permission key. No grant changes.

| Action | Super Admin | Admin | CS | DOC | Keys |
|---|---|---|---|---|---|
| Submit reduction | Manage | Manage | Manage | None | `booking.update` manage and `spare_space.update` manage |
| View Reduction History | View | View | View | View | `spare_space.view` |

A DOC call to the POST returns 403. Hiding the button is not the authorization. A caller with only one of the two manage grants returns 403, matching cancel.

## 13. Error handling

| Condition | HTTP | Message |
|---|---|---|
| Malformed body, bad id, bad or missing idempotency key, `confirmZero` does not match the quantity | 400 | Invalid request |
| Missing either manage grant | 403 | Forbidden |
| Unknown Actual Booking | 404 | Actual Booking not found |
| Already cancelled | 409 | Actual Booking is already cancelled |
| No linked allocation | 409 | Actual Booking has no linked Allocation |
| Allocation already released | 409 | Allocation is already released |
| Allocation not confirmed | 409 | Allocation cannot be reduced |
| Quantities or container types differ | 409 | Actual Booking quantity and Allocation quantity must match before reduction |
| New quantity is not lower | 409 | New quantity must be lower than the current quantity |
| Version mismatch or lost update | 409 | Actual Booking changed before the command completed |
| Idempotency key reused with a different fingerprint | 409 | Idempotency key was reused with a different request |
| Same key still running | 409 | Idempotency request is still in progress, code `IDEMPOTENCY_IN_PROGRESS` |
| Lock wait | 409 | Existing quantity or allocation lock-timeout code |
| Deadlock after three attempts | 409 | Database deadlock, code `DATABASE_DEADLOCK` |

Every 4xx above leaves Actual Booking, Allocation, Available, Reduction History, and the idempotency table unchanged, except for a replay, which returns the original 200 and also writes nothing.

## 14. Test plan

These cases are implemented in `apps/api/test/actual-bookings.e2e-spec.ts` and `apps/web/src/features/spare-space/actual-bookings-screen.ui.test.tsx`. The API file also keeps the existing create, update, link, and FD-S17 cancel cases.

API and database:

- Reduce 10 to 6 with matched allocation 10. Booking stays `active` at 6. Allocation stays `confirmed` at 6, same id and container type. Available increases by 4. One reduction row. One `quantity_reduced` booking event and one allocation event, each with quantity 4.
- Second reduction from 6 to 4. Returned quantity is 2. The earlier 4 is not returned again. Available increases by 2 only.
- Reduce matched 10 to 0 with `confirmZero: true`. Booking is `cancelled`, quantity 0, kind `reduction`, reason stored. Allocation is `released`, quantity column still 10, link unchanged. Available increases by 10. Other Actual Bookings and the Spare Booking are unchanged.
- `newQuantity: 0` with `confirmZero: false` returns 400 and writes nothing. The UI decline path is the same: no request.
- Start state booking 10 and allocation 8 returns 409 and writes nothing. No partial-release setup is added to create that state.
- New quantity equal to current, greater than current, or negative: negative is 400; the others are 409. No write.
- Blank reason is 400.
- Unlinked booking, released allocation, and cancelled booking are rejected. History on the cancelled booking is still returned by GET.
- DOC, and a user with only one manage grant, receive 403. DOC GET includes `reductions`.
- Two concurrent reduces of the same booking: one commits, the other returns the stale or not-lower 409. Available increases once.
- A request with the loaded version after another commit returns the stale 409.
- Same idempotency key and same body replays one history row and the same returned quantity. The same key with a different quantity or reason returns 409 and does not add a second history row.
- A forced failure after the booking update and before commit leaves quantity, status, allocation, history, and idempotency as they were. This matches the existing cancellation rollback tests.
- FD-S17 cancel of a different booking on the same spare booking still cascades, releases the remaining reserved and confirmed allocations, and cancels the spare booking. FD-S18 of one booking does not.
- Explicit Release of an unlinked allocation still releases the whole allocation and does not require a reduction.

UI:

- Both manage grants see the reduce form. DOC does not, and DOC sees history.
- Quantity above 0 submits without the zero warning.
- Quantity 0 cannot submit until the warning is acknowledged. Removing the acknowledgement does not call the API.
- Success refreshes the detail and the history list, newest first.
- Stale 409 offers reload and does not keep the rejected quantity as if it had saved.
- The cascade-cancel control still describes the FD-S17 cascade and still calls `/cancel`.

## 15. Rule coverage

| Rule | Where this design enforces it |
|---|---|
| BR-01, Decision D | Confirmed quantity becomes the new quantity. Returned quantity increases Available because that quantity leaves the confirmed sum. Link and container type stay |
| BR-02, BR-08 | New quantity is a lower non-negative integer and cannot exceed the locked allocation quantity. The match rule makes those the same check |
| BR-03, BR-04, BR-19, Decision B | Zero requires `confirmZero` and one cancellation reason. Decline sends no request |
| BR-05, Decision A | Locked quantities must be equal. Returned quantity is previous minus new. The next call uses the new pair |
| BR-06 | No Available pre-check |
| BR-07, BR-21 | Released or missing allocation is rejected. Remaining quantity is the confirmed quantity, at least 1 |
| BR-09 | One trimmed reason on every success |
| BR-10, BR-16, BR-17, BR-18 | Append-only reduction rows, newest first, on the detail GET, still present when cancelled |
| BR-11 | Existing cancel grants. DOC reads history and cannot post |
| BR-12, BR-20, Decision C | One booking and its one allocation. No cascade. Spare booking not cancelled. Zero releases that allocation only |
| BR-13 | `version` must match the locked row |
| BR-14 | One transaction. Failure rolls back booking, allocation, history, and idempotency |
| BR-15 | Existing idempotency helper and a new operation name |
| BR-22 | Only `active` can reduce. `cancelled` is read-only |
| FD-S16, FD-S17 | Their routes, kinds, and cascade or whole-release behavior are not edited |

## 16. Risks and unresolved technical questions

1. Migration `20261208160000_actual_booking_quantity_reduction` is applied to the local test database `act_test` only. It is not applied to the application database, UAT, or production. Prisma does not ship a down migration. Rolling it back means restoring the previous checks and dropping `actual_booking_reductions` only when that table has no rows that must be kept.
2. Kind `reduction` is the implemented discriminator so FD-S17 kind `user` stays the cascade initiator. It is not a new permission and not a new cancellation product.
3. BR-10 names an Actual Booking Number. The database and the screen identify the booking by `id`. No number column was added.
4. A positive reduction writes `quantity_reduced` on both event tables. Reduction to zero writes `quantity_reduced` on the Actual Booking event and `released` on the allocation event, with the previous positive quantity. The business history is `actual_booking_reductions`.
5. The detail screen keeps `version` and sends it with the reduction.
6. Actor display is the user id stored on the history row. No user-name lookup was added.
7. `31-phase-2-final-implementation.md` now points at this design and at `POST /api/v1/actual-bookings/:id/reduce`. The FD-S17 cascade record in that note is unchanged.

## 17. Out of scope

- Changes to FD-S16 Explicit Release or FD-S17 Full Cancellation.
- Partial Release, Actual Booking link creation, Confirmed-to-Reserved reversal, and repeated Reserve.
- New permission keys or grant edits.
- A central audit-log entry for the reduction.
- Deployment.

The user authorized implementation of this design in the same delivery. FD-S16, FD-S17, and the approved business rules stay as recorded above.
