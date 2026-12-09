# API specification

**Status:** Design note. The implemented replacement route is `POST /api/v1/voyages/:id/replacement`. Eligible pool deletion stays `DELETE /api/v1/monthly-pools/:id`. This file is not a second business-rule source.
**Date:** 6 December 2026

Prefix `/api/v1`. Bearer access token. Zod validation. Errors are `{ "statusCode", "message" }` unless a technical conflict adds `code`. Successful commands return HTTP 200, consistent with the existing controllers. Replay of a successful command returns that stored 200 and the original body.

View routes require `spare_space.view` through a view-level check that accepts `view` or `manage`. `PermissionGuard` is not the DOC read path. Write routes require `spare_space.update` at manage level. No new permission key is created.

`month` is `YYYY-MM` on the request. Storing the first calendar day is the technical assumption in `06-database-design.md`. It is not a business rule. The fingerprint algorithm is in `05-technical-architecture.md`. Scope and replay are unchanged. Reordered Reserve lines with the same voyage, type, and quantity are the same fingerprint.

The collection for pools is `/api/v1/monthly-pools`. The absent route `GET /api/v1/spare-space` stays absent until a later implementation replaces that test.

## 1. Shared values

Container type is `20GP`, `40DC`, or `40HC`. Quantities are JSON integers. `month` on a request is `YYYY-MM`. The first-day storage assumption is stated above and is not repeated as a business rule.

Pool response, per container type:

```json
{
  "containerType": "20GP",
  "agreedQuantity": 40,
  "reservedQuantity": 10,
  "confirmedQuantity": 15,
  "availableQuantity": 15
}
```

`availableQuantity` is agreed minus reserved minus confirmed. A released allocation is in neither sum.

List envelope, matching the existing master lists:

```json
{ "items": [], "page": 1, "limit": 20, "total": 0 }
```

## 2. Monthly Pool maintenance

These two commands are not in the five-operation idempotency contract.

### `POST /api/v1/monthly-pools`

Permission: `spare_space.update`.

```json
{
  "carrierId": "uuid",
  "destinationId": "uuid",
  "month": "2026-12",
  "quantities": [
    { "containerType": "20GP", "agreedQuantity": 40 },
    { "containerType": "40DC", "agreedQuantity": 0 },
    { "containerType": "40HC", "agreedQuantity": 10 }
  ]
}
```

Validation: carrier and destination exist, month is `YYYY-MM`, types are the three confirmed types, quantities are integers `>= 0`, and a type is not repeated. Duplicate pools with the same carrier, destination, and month are allowed. Response HTTP 200 with the pool id. Pool creation writes no opening quantity-history row. A later agreed-quantity change appends history. Historical design sentence, superseded by SS-15 Option C: an opening history row is written for each submitted type.

### `POST /api/v1/monthly-pools/:id/agreed-quantity`

Permission: `spare_space.update`.

```json
{
  "version": 1,
  "reason": "Carrier agreement increased",
  "quantities": [{ "containerType": "20GP", "agreedQuantity": 45 }]
}
```

Validation: version matches, reason is present, the new agreed quantity is an integer `>= 0`, and it is not below Reserved plus Confirmed for that type. Success writes history and returns HTTP 200. A stale version or a quantity that is too low returns HTTP 409 and writes nothing. Destination, carrier, and month are not accepted on this body.

### `DELETE /api/v1/monthly-pools/:id`

Permission: `spare_space.update`. No new permission key. The route calls `public.delete_monthly_pool_if_eligible`. `act_runtime` has no direct `DELETE`. A missing pool returns HTTP 404. A pool with any allocation, a linked spare booking, or a quantity-history record returns HTTP 409. An eligible pool is deleted. If a concurrent reserve commits first, the delete returns HTTP 409 and the allocation remains. This documentation note records those approved results and does not re-execute them.

### `GET /api/v1/monthly-pools` and `GET /api/v1/monthly-pools/:id`

Permission: `spare_space.view`.

### `GET /api/v1/monthly-pools/:id/history` and `GET /api/v1/allocations/:id/history`

Permission: `spare_space.view`. Super Admin, Admin, CS, and DOC can call them. The response is the append-only rows. This is not an as-of balance.

## 3. Spare Booking

### `POST /api/v1/spare-bookings`

Permission: `spare_space.update`. No business fields are required. HTTP 200 returns the Spare Booking id. This create is outside the five-operation contract. No customer, shipper, consignee, or booking number is accepted.

## 4. The five idempotent operations

Header on every call: `Idempotency-Key`. A missing header is HTTP 400 `Invalid request` and is not stored.

### `POST /api/v1/spare-bookings/:id/reserve`

Resource id for the fingerprint: the Spare Booking id.

```json
{
  "monthlyPoolId": "uuid",
  "lines": [
    { "voyageId": "uuid", "containerType": "20GP", "quantity": 10 },
    { "voyageId": "uuid", "containerType": "20GP", "quantity": 15 }
  ]
}
```

Validation:

- The Spare Booking is not cancelled and has no allocations yet.
- Every line uses the same `monthlyPoolId`.
- That pool is unlinked, or is already linked only to this Spare Booking.
- Each voyage exists. The pair of voyage and container type is unique in the request and is not already used on that pool.
- Each quantity is an integer `>= 1`.
- For each container type, the sum of new quantities plus existing active quantity is less than or equal to agreed quantity.

Success HTTP 200. The body contains the Spare Booking id and the created allocation ids, with status `reserved`. The pool link, the allocations, the events, and the idempotency row commit together. Any failure rolls all of them back.

A second Reserve command, with a new key, is HTTP 409 and is not stored.

### `POST /api/v1/spare-bookings/:id/confirm`

Body: `{}`. Resource id: the Spare Booking id.

The Spare Booking must have at least one allocation, and every allocation must be `reserved`. Success sets each of those rows to `confirmed`, writes one `confirmed` event per row, and returns HTTP 200. Available quantities in the body are unchanged from before the call. No allocation id is created.

If any allocation is not `reserved`, the response is HTTP 409 and nothing is stored or changed. Partial Confirm is rejected. The operation does not confirm some rows and release the rest. The Spare Booking remains a Spare Booking.

### `POST /api/v1/allocations/:id/release`

Body: `{}`.

`Idempotency-Key` is required. Resource id for the fingerprint: the allocation id. Permission: `spare_space.update` at manage level. Super Admin, Admin, and CS may call it. DOC, and any caller without manage on that key, receives HTTP 403 `Forbidden`. Nothing is stored.

Success requires the allocation status to be `reserved` or `confirmed`. Success sets it to `released`, sets the release time, writes one `released` event for the full quantity, and returns HTTP 200. Available for that container type increases by the whole allocation quantity, once. The operation does not require an Actual Booking cancellation, does not change an Actual Booking, and does not write `actual_booking_id`.

A body that contains `quantity` is HTTP 400. Partial Release is not representable. An allocation that is already `released`, or any status other than `reserved` or `confirmed`, is HTTP 409. That rejection writes nothing and is not stored when the key is new. A missing allocation is HTTP 404 and is not stored.

A second release with a new key is HTTP 409, writes no second history row, and does not increase Available again. The same key and the same empty payload replay the first HTTP 200 and the original body and do not release again.

The route does not define Actual Booking creation, linkage, the cancellation actor, partial Actual Booking cancellation, a Confirmed-to-Reserved transition, or a later Actual Booking cancellation of an allocation this route has already released. FD-S18 business rules are CLOSED on 8 December 2026. This release route does not implement that reduction and does not change FD-S16.

### `POST /api/v1/spare-bookings/:id/cancel`

```json
{ "reason": "Customer stopped the spare booking" }
```

Resource id: the Spare Booking id. Permission: `spare_space.update`.

Allowed only when the Spare Booking is not cancelled and every allocation is `reserved`. Success releases all of them, stores the reason and time, keeps the rows, and returns HTTP 200.

A repeated cancellation with a new key is HTTP 409 and is not stored. It does not increase available quantity.

### `POST /api/v1/spare-space/actual-booking-cancellations`

```json
{
  "actualBookingId": "uuid",
  "reason": "Booking cancelled"
}
```

Resource id: `actualBookingId`. Historical contract, 6 December 2026: this route is blocked. It is not an implementable contract. That sentence describes this design note. It is not the current implementation.

The confirmed business effect, when a link already exists, is recorded in `03-business-rules-register.md`: each linked Reserved allocation and each linked Confirmed allocation is returned once, history stays, and a repeat returns nothing. This section does not turn that effect into a request schema, a status code, or a lock predicate.

Historical list from this design note: Actual Booking creation, who writes `actual_booking_id`, the cancellation actor, partial cancellation, a Confirmed-to-Reserved transition, and an allocation that is already released were not specified here. DOC remains unable to write. Current implementation behavior is in `31-phase-2-final-implementation.md`: Actual Booking creation, detail, eligible-allocation lookup, update, cancellation, allocation linking, and cascade cancellation are implemented there. The cancellation actor is DECIDED / CLOSED as FD-S17 on 8 December 2026. FD-S18 business rules are CLOSED on 8 December 2026. This note does not define the reduction command and does not claim browser verification. Monthly Pool, Reserve, Confirm, pre-Confirm cancellation, and history reads do not wait on this route.

## 5. Replay and conflicts

| Situation | Result | Stored |
|-----------|--------|--------|
| Same user, operation, key, and fingerprint after success | Original HTTP 200 and original body | Already stored |
| Same user, operation, and key, different fingerprint | HTTP 409 | No |
| Same key, different operation, same user | Independent scope | Only if that operation succeeds |
| Same key, same operation, different user | Independent scope | Only if that operation succeeds |
| Second request still waiting after 10 seconds for the same user, operation, and key | HTTP 409, `code` `IDEMPOTENCY_IN_PROGRESS` | No |
| Quantity-row lock wait | HTTP 409, `code` `QUANTITY_LOCK_TIMEOUT` | No |
| Allocation-row lock wait | HTTP 409, `code` `ALLOCATION_LOCK_TIMEOUT` | No |
| Deadlock retries exhausted | HTTP 409, `code` `DATABASE_DEADLOCK` | No |
| Business rule rejects the write | HTTP 409, no `IDEMPOTENCY_IN_PROGRESS` code | No |
| First transaction rolls back or the process crashes before commit | No stored result | No |
| Commit succeeds and the process stops before the response | Stored result. A replay returns it | Already stored |

The client retries `IDEMPOTENCY_IN_PROGRESS` with the same key and the same payload.
