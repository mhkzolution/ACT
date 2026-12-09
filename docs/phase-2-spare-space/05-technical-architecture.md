# Technical architecture

**Status:** Design note. The implemented replacement command and eligible-pool delete are recorded in `31-phase-2-final-implementation.md`. This file is not a second business-rule source.
**Date:** 6 December 2026

## 1. Boundary

A future Spare Space module in the existing NestJS API owns Monthly Pools, Spare Bookings, Allocations, their history, and the five idempotent commands. It reads Carrier, Destination, and Voyage. It does not change those masters, authentication, the permission seed, or `PermissionGuard`.

The web app calls the API with the bearer token already used by the master screens. It does not decide availability.

`monthly_pool_references` stays a Destination inactivation anchor.

## 2. Module responsibilities

- Validate the confirmed container types and integer quantities.
- Keep Destination immutable on a pool.
- Link a pool to at most one Spare Booking.
- Compute available quantity per container type inside the locked transaction.
- Write append-only quantity history and allocation events.
- Store a successful idempotency result in the same commit as the business write.

Historical design boundary, 6 December 2026: the module does not create an Actual Booking, does not change a Booking snapshot, and does not reconstruct an as-of balance. That sentence is the boundary of this design note. It is not a statement that the working tree lacks Actual Booking. Current implementation behavior is in `31-phase-2-final-implementation.md`. The Booking snapshot question and as-of balance stay open.

## 3. Read model

For each container type on a pool:

`available = agreed - (reserved + confirmed)`

Reserved and Confirmed are statuses of different allocation rows, or of the same row at different times. One row has one status. A released row is excluded from the sum.

The read path uses `spare_space.view` through a view-level check that accepts `view` or `manage`. `PermissionGuard` requires `manage` and is not the DOC read path. Super Admin, Admin, and CS hold that key as manage. DOC holds it as view. History reads use the same check. No new permission key is created. That mapping is explained in `08-authorization-matrix.md`.

## 4. Idempotency

The contract is technical. It does not add a business outcome. Scope and replay are unchanged.

Fingerprint input is one JSON object, UTF-8, with lexicographically sorted keys at every object and no insignificant whitespace:

```json
{"operation":"reserve","payload":{},"resourceId":"...","userId":"..."}
```

1. `operation` is `reserve`, `confirm`, `release`, `spare_booking_cancel`, or `actual_booking_cancel`.
2. `userId` is the requesting user id, lowercase UUID.
3. `resourceId` is a lowercase UUID. Reserve, Confirm, and pre-Confirm cancellation use the Spare Booking id. Release uses the Allocation id. Actual Booking cancellation uses the Actual Booking id.
4. `payload` is the canonical payload below.

SHA-256 of those bytes is stored as 64 lowercase hex characters.

Scope is `(user_id, operation, idempotency_key)`. The resource is inside the fingerprint, not inside the unique scope. The same user, same operation, and same key with a different resource produces a different fingerprint and returns HTTP 409.

### Canonical payload

Canonicalization is deterministic. The same semantic Reserve payload produces the same SHA-256 when its lines arrive in a different order.

- UUID strings are lowercase.
- Object keys are sorted lexicographically at every level.
- Integers are base-10 digits with no leading zeros, no decimal point, and no exponent.
- A key the client omits is absent from the canonical object.
- A key the client sends as JSON `null` is present and is `null`. Omission and `null` are different fingerprints.
- Reserve `lines` are sorted by `voyageId`, then by `containerType`, before the hash. Other arrays are not reordered, because no other command has a line array.
- After that sort, two lines with the same `voyageId` and `containerType` are a duplicate allocation key. The request is HTTP 400 `Invalid request`. It is not executed and it is not stored. A later copy of that invalid payload is also HTTP 400. It is not a replay.

Confirm uses `{}` when the body is empty. Explicit Release uses `{}`. Those two empty objects have the same canonical payload bytes and remain different operations, so they remain different fingerprints.

The 10-second wait, the separate business-lock timeouts, crash behavior, and the single commit of the business write with the idempotency row are specified in `06-database-design.md` sections 4 and 6. This document does not give the 10-second wait to quantity locks or allocation locks. Only the idempotency scope may return HTTP 409 `IDEMPOTENCY_IN_PROGRESS`.

### States

| State | What exists |
|-------|-------------|
| Completed success | A committed `idempotency_records` row |
| Currently executing | The session advisory lock is held and the business transaction is open. No committed row yet. The 10-second wait before that lock holds neither a transaction nor a pooled connection |
| Failed or rolled back | No row and no lock |

Business validation failure rolls back. The key is not consumed. The client may send the same key and the same payload after the condition changes.

### Crash

PostgreSQL rolls back an uncommitted transaction when the session dies. The advisory lock ends with it. A later request reads the database. If the commit happened, it replays the stored status and body. If the commit did not happen, it finds no row and may execute.

No Redis key and no process-local map is consulted.

### HTTP status

A successful command stores HTTP 200, matching every existing ACT create and command. Replay returns 200 and the stored body. It does not rewrite that status.

HTTP 409 is used for a fingerprint mismatch, for `IDEMPOTENCY_IN_PROGRESS`, and for a business conflict such as insufficient quantity or a repeated release. A business 409 is not stored. An idempotency 409 from a mismatch is also not stored as a successful result. The `IDEMPOTENCY_IN_PROGRESS` response is not stored.

A missing `Idempotency-Key` is HTTP 400 `Invalid request`, the existing invalid-request response. Nothing is stored.

Error bodies stay `{ "statusCode", "message" }`. The code `IDEMPOTENCY_IN_PROGRESS` is added only for the idempotency-scope deadline. A quantity-lock timeout, an allocation-lock timeout, a deadlock, and a business validation failure do not use that code. Their codes are in `06-database-design.md`.

## 5. Authorization inside the module

Writes use `spare_space.update` at manage level. The confirmed actors for pre-Confirm cancellation and for Explicit Release are Super Admin, Admin, and CS. DOC does not write. Explicit Release accepts a whole `reserved` or `confirmed` allocation and does not require Actual Booking cancellation. A caller without manage receives HTTP 403.

Actual Booking cancellation's actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. SUPER_ADMIN, ADMIN, and CS may cancel. DOC may not. No new permission key is added. `31-phase-2-final-implementation.md` records the transaction, reason, audit, and idempotency behavior. FD-S18 business rules are CLOSED on 8 December 2026. This section does not start that design.

## 6. Left out on purpose

Automatic expiry, partial release, partial Confirm, automatic remainder release, manual quantity adjustment, a new pool lifecycle, as-of reconstruction, extra container types, new permission keys, and Booking status transitions. Historical design boundary, 6 December 2026: the space effect of an already linked Actual Booking cancellation stays a confirmed business rule and a blocked operation. Current implementation behavior is in `31-phase-2-final-implementation.md`. FD-S18 business rules are CLOSED on 8 December 2026. This section does not rewrite them and does not start technical design. `SS-11`, `SS-12`, `SS-14`, `SS-20`, `SS-24`, `SS-27`, and `SS-31` are approved. Their rule text is in `31-phase-2-final-implementation.md`. This section does not rewrite those rules.
