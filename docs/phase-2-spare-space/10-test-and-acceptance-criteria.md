# Test and acceptance criteria

**Status:** Test design for the 6 December 2026 confirmation. No application test is added or run by this document.
**Date:** 6 December 2026

A later implementation uses the existing API Vitest and Supertest setup, and the web Vitest setup. These scenarios are the acceptance list. They are not executed here.

## 1. Quantity and types

- A fractional quantity is rejected for agreed quantity, reserve, and any other quantity field.
- A non-integer JSON number is rejected.
- `20GP`, `40DC`, and `40HC` are accepted.
- `40GP`, `20RF`, `40RF`, and any other type are rejected.
- Agreed, reserved, confirmed, and available quantities are integers.
- Available for one type equals agreed minus reserved minus confirmed.
- A released allocation is in neither reserved nor confirmed.
- Confirm does not change available quantity and does not insert a second allocation.
- Two concurrent reserves of the last available container result in one success and one rejection. The agreed quantity is not exceeded.

## 2. Pool and allocation identity

- Two Monthly Pools may share carrier, destination, and month.
- Destination cannot be changed after create.
- A pool with a Spare Booking rejects a Reserve from a different Spare Booking.
- One Spare Booking can reserve V001 `20GP` 10 and V002 `20GP` 15 in one all-or-nothing request.
- The same voyage and the same container type cannot be reserved twice on one pool.
- The same voyage can have `20GP` and `40DC` as two allocations.
- A destination value on the allocation request is rejected.
- If one line in a Reserve does not fit, no allocation from that request is stored.
- A release request that includes a quantity is rejected. Partial Release is not allowed.

## 3. Cancellation

- Pre-Confirm cancellation requires a reason, releases every remaining Reserved allocation of that Spare Booking, keeps the rows, and a second cancellation does not release again.
- Super Admin, Admin, and CS can release a whole Reserved allocation and a whole Confirmed allocation, and can cancel before Confirm. DOC cannot release.
- The confirmed Actual Booking space effect, once a link exists, returns each linked Reserved allocation and each linked Confirmed allocation once. A repeat returns nothing. The API scenario is not executable while that operation is blocked.
- DOC can read pool history and allocation history and cannot call a write route. The read uses a view-level check that accepts `view` or `manage`. No new permission key is required.

## 4. Idempotency

- The five write operations reject a missing `Idempotency-Key` and store nothing.
- A replay with the same user, operation, key, and fingerprint returns the original HTTP 200 and the original body and does not write again.
- The same key with a different payload returns HTTP 409 and does not write.
- The same user may use the same key for Reserve and for Confirm as two scopes.
- A different user may use the same key for the same operation.
- The same user cannot use the same key for a second Reserve against another Spare Booking.
- A second request that waits longer than 10 seconds for the same user, operation, and key receives HTTP 409 with code `IDEMPOTENCY_IN_PROGRESS` and writes nothing. A wait for a quantity lock or an allocation lock does not use that code.
- A business rejection rolls back and leaves no idempotency row. The same key and payload can succeed later if the business condition then allows it.
- If the process stops before commit, the database contains neither the business rows nor the idempotency row. A later request may execute.
- After commit, restarting the process still returns the stored result for the same key and fingerprint.
- Stored rows have no expiry.

## 5. Races, locks, fingerprint, and integrity

These scenarios are acceptance design only. No test is created by this document.

- Confirm and pre-Confirm cancellation of the same Spare Booking run together. One succeeds. The other is rejected and writes no allocation event and no idempotency row. Allocations are not both Confirmed and released.
- Two Confirm requests for the same Spare Booking use different idempotency keys. One succeeds. The other is a business HTTP 409 and is not stored.
- Explicit Release and Reserve that need the same quantity row are serialized by the lock order in `06-database-design.md`. The Reserve that runs after a successful release recalculates the active sum. The two operations do not both change the same quantity, and the loser writes no second history row.
- Two Spare Bookings try to reserve the same unlinked pool. One links the pool. The other is rejected and writes no allocation.
- A request that waits on a Monthly Pool quantity lock or an allocation lock receives a business lock conflict. The code is not `IDEMPOTENCY_IN_PROGRESS`.
- Reserve lines that are reordered but semantically identical replay the original result for the same user, operation, and key. The fingerprint matches.
- The process stops after commit and before the response. A replay with the same key and fingerprint returns the stored status and body and does not write again.
- An agreed-quantity decrease below the active Reserved plus Confirmed quantity is rejected and writes no history row.
- A container type with no quantity row has agreed quantity 0. That remains a technical assumption.
- An allocation quantity of 0 is rejected.
- Destination cannot be changed after the pool is created. A direct update of `destination_id` is rejected by the proposed trigger.
- DOC can read Spare Space transaction history. DOC cannot Reserve, Confirm, Release, cancel, create a pool, or change agreed quantity. A DOC Release call receives HTTP 403 and writes nothing.

## 6. Explicit Release

These scenarios are acceptance design only. No test is created by this document.

- Super Admin, Admin, and CS can release a Reserved allocation. The status becomes `released`, one `released` history event stores the full quantity, and Available increases by that quantity once.
- Super Admin, Admin, and CS can release a Confirmed allocation in full without an Actual Booking cancellation. The status becomes `released`, one history event stores the full quantity, and Available increases by that quantity once. The allocation does not return to Reserved.
- A request that supplies a smaller quantity is rejected. No status change and no history row are written.
- Release of an allocation that is already `released`, or that is in any status other than `reserved` or `confirmed`, is rejected. Available does not increase again, and no second history row is written.
- Two concurrent Release requests for the same allocation, and a Release racing a Reserve of the same pool and container type, leave one quantity effect and one successful history event. The loser writes neither a second quantity change nor a second history row.
- A replay with the same user, operation, key, and fingerprint returns the original HTTP 200 and body and does not release again.
- DOC receives HTTP 403 when attempting Release. Super Admin, Admin, and CS can execute a permitted Release.

## 7. Not acceptance tests for this design

These items were outside the acceptance-test scope of the 6 December 2026 design: as-of balance, automatic expiry, partial release, partial Confirm, automatic remainder release, manual adjustment, a new pool status, extra container types, a new permission key, Actual Booking creation, Actual Booking linkage, the Actual Booking cancellation actor, partial Actual Booking cancellation, a Confirmed-to-Reserved transition, and the behavior of an already released linked allocation. Historical statement for that design: the system is not implementation-ready. That sentence is the scope of this acceptance list. It is not the latest implementation evidence. Current implementation and verification are in `31-phase-2-final-implementation.md`, with overall status **PASS WITH LIMITATIONS**. The cancellation actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. FD-S18 business rules are CLOSED on 8 December 2026. This acceptance list does not add the reduction tests. `SS-11`, `SS-12`, `SS-14`, `SS-20`, `SS-24`, `SS-27`, and `SS-31` are approved. Their rule text is in `31-phase-2-final-implementation.md`. This acceptance list does not reopen them.
