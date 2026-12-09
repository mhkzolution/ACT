# Database design

**Status:** Design note. `allocation_voyage_replacements` and `delete_monthly_pool_if_eligible` are implemented by migration `20261206140000_voyage_replacement_and_pool_delete`. This file is not a second business-rule source.
**Date:** 6 December 2026

`monthly_pool_references` already exists. It points at a Destination and stores no quantity. It is not a Monthly Pool and must not be reused as one.

Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, and Contact tables exist. This design references Carrier, Destination, and Voyage only. It does not copy those masters. Historical scope of this 6 December 2026 design: it does not create an Actual Booking table. Later implementation behavior, including the Actual Booking record, is in `31-phase-2-final-implementation.md`. This design note does not change that schema.

## 1. Relationships

```mermaid
erDiagram
  CARRIERS ||--o{ MONTHLY_POOLS : identifies
  DESTINATIONS ||--o{ MONTHLY_POOLS : identifies
  MONTHLY_POOLS ||--o{ MONTHLY_POOL_QUANTITIES : "one row per used container type"
  MONTHLY_POOLS ||--o| SPARE_BOOKINGS : "at most one Spare Booking"
  SPARE_BOOKINGS ||--o{ ALLOCATIONS : has
  MONTHLY_POOLS ||--o{ ALLOCATIONS : sources
  VOYAGES ||--o{ ALLOCATIONS : receives
  ALLOCATIONS ||--o{ ALLOCATION_EVENTS : records
  USERS ||--o{ IDEMPOTENCY_RECORDS : owns
```

Cardinality that is confirmed:

- One Monthly Pool links to zero Spare Bookings until Reserve, then to exactly one.
- One Spare Booking has many Allocations, and those Allocations use one Monthly Pool and may use many Voyages.
- One Allocation references one Monthly Pool, one Voyage, and one container type.
- Destination is a column on the Monthly Pool only.

## 2. Tables

Names are a technical proposal. They are not a business identifier.

### `monthly_pools`

| Column | Constraint |
|--------|------------|
| `id` | UUID primary key |
| `carrier_id` | not null, foreign key to `carriers`, restrict delete |
| `destination_id` | not null, foreign key to `destinations`, restrict delete. A trigger rejects a change to this column. See section 3 |
| `month_start` | not null date. If the technical assumption in section 6 is retained, a check requires the first calendar day. That check is not a business rule |
| `version` | integer not null, check `>= 1` |
| `created_at`, `updated_at`, `created_by_user_id` | same pattern as the existing masters |

There is no unique constraint on `(carrier_id, destination_id, month_start)`.

### `monthly_pool_quantities`

| Column | Constraint |
|--------|------------|
| `monthly_pool_id` | foreign key, restrict delete |
| `container_type` | check in `20GP`, `40DC`, `40HC` |
| `agreed_quantity` | integer not null, check `>= 0` |

Primary key `(monthly_pool_id, container_type)`. A missing type means agreed quantity 0. This is a technical assumption.

### `monthly_pool_quantity_changes`

Append-only. **SS-15 Option C is CLOSED / IMPLEMENTED.** Creating a Monthly Pool does not insert an opening row. A later agreed-quantity change appends one row. `previous_agreed` on that later row is the current agreed quantity, or 0 when no quantity row exists, and `reason` is required. Rows that already exist with a null previous value and a null reason stay. They are not rewritten or deleted.

The null opening shape in the table below is the historical row shape. It is not the create path for a new pool.

| Column | Constraint |
|--------|------------|
| `id` | UUID primary key |
| `monthly_pool_id`, `container_type` | not null |
| `previous_agreed` | integer null only on a historical opening row |
| `new_agreed` | integer not null, check `>= 0` |
| `actor_user_id` | not null |
| `reason` | null on a historical opening row, not null on a later change |
| `created_at` | not null |

No update and no delete. The same grant pattern used for master field history applies. `security_audit_events` is not this table.

Eligible pool deletion does not grant `DELETE` to `act_runtime`. `DELETE /api/v1/monthly-pools/:id` calls `public.delete_monthly_pool_if_eligible(uuid)`. That function is `SECURITY DEFINER`. `PUBLIC` has no `EXECUTE`. `act_runtime` has `EXECUTE` only. A pool with any allocation, linked spare booking, or quantity-history row is rejected.

### `spare_bookings`

| Column | Constraint |
|--------|------------|
| `id` | UUID primary key |
| `monthly_pool_id` | null until Reserve, then not null and immutable. Unique where not null. Foreign key, restrict delete |
| `cancelled_at` | null until pre-Confirm cancellation |
| `cancel_reason` | null until that cancellation, then not null |
| `version` | integer not null, check `>= 1` |
| `created_at`, `updated_at`, `created_by_user_id` | not null |

The unique `monthly_pool_id` is the one-Spare-Booking rule. A unique `(id, monthly_pool_id)` exists so allocations can reference that pair. No second booking table is created from this row.

### `allocations`

| Column | Constraint |
|--------|------------|
| `id` | UUID primary key |
| `spare_booking_id` | not null, foreign key, restrict delete |
| `monthly_pool_id` | not null. Composite foreign key `(spare_booking_id, monthly_pool_id)` to `spare_bookings (id, monthly_pool_id)`, restrict delete. This is the pool-match rule |
| `voyage_id` | not null, foreign key to `voyages`, restrict delete |
| `container_type` | check in `20GP`, `40DC`, `40HC` |
| `quantity` | integer not null, check `>= 1`. Zero-quantity allocations are a technical assumption to reject |
| `status` | check in `reserved`, `confirmed`, `released` |
| `actual_booking_id` | UUID null. No foreign key until an Actual Booking table is designed |
| `released_at` | null while active |
| `created_at` | not null |

Unique `(monthly_pool_id, voyage_id, container_type)`. That is the allocation key. The same voyage may have two rows only when the container types differ.

`reserved` and `confirmed` are active. `released` is not. Available for one type is `agreed_quantity` minus the sum of `quantity` on active rows of that pool and type.

### `allocation_events`

Append-only. Event names are only the confirmed transitions: `reserved`, `confirmed`, `released`.

Each row stores the allocation id, the event, the quantity, the actor, the time, and a reason when the event comes from a cancellation. Explicit Release does not require a reason because Package 2 does not require one.

### `idempotency_records`

Written only when one of the five operations commits successfully.

| Column | Constraint |
|--------|------------|
| `id` | UUID primary key |
| `user_id` | not null, foreign key to `users`, restrict delete |
| `operation` | check in `reserve`, `confirm`, `release`, `spare_booking_cancel`, `actual_booking_cancel` |
| `idempotency_key` | not null text |
| `fingerprint` | not null, 64-character lowercase hex SHA-256 |
| `resource_id` | not null UUID |
| `http_status` | not null integer |
| `response_body` | not null JSON |
| `completed_at` | not null |

Unique `(user_id, operation, idempotency_key)`. No expiry column. No delete and no update.

There is no committed in-progress status. An open transaction is the in-progress state. A rolled-back transaction leaves no row.

No database lock in this section exists in the application. The order below is a proposed design.

## 3. Integrity enforcement

Each rule has one enforcing layer. A second layer is used only where a constraint cannot see the rows it would need, or where the application must return a specific HTTP response before the statement is sent.

| Rule | Enforcement | Not also enforced by |
|------|-------------|----------------------|
| Referential integrity for carrier, destination, voyage, user, spare booking, and pool | Foreign keys, `ON DELETE RESTRICT` | A second application lookup that only repeats the foreign key |
| First calendar day of `month_start`, if that assumption is retained | `CHECK (month_start = date_trunc('month', month_start)::date)` | A new business rule. Review can still reject this representation |
| Immutable Destination | `BEFORE UPDATE` trigger on `monthly_pools` that raises when `destination_id` changes | A second trigger. The application returns HTTP 409 and does not send the update |
| Allocation pool equals its Spare Booking pool | Unique `(id, monthly_pool_id)` on `spare_bookings`, and the composite foreign key on `allocations` | A matching trigger |
| One Spare Booking for one pool | Unique `monthly_pool_id` where not null | — |
| Allocation key | Unique `(monthly_pool_id, voyage_id, container_type)` | — |
| Container type list | `CHECK` on quantity rows and allocation rows | — |
| Agreed quantity integer and at least 0 | Integer column and `CHECK (agreed_quantity >= 0)`, including history `new_agreed` | — |
| Allocation quantity at least 1 | Integer column and `CHECK (quantity >= 1)` | An application check that only repeats the same bound |
| Allocation status | `CHECK` in `reserved`, `confirmed`, `released` | — |
| Append-only quantity history, allocation events, and successful idempotency rows | The existing master-history pattern: a `BEFORE UPDATE OR DELETE` row trigger and a `BEFORE TRUNCATE` statement trigger that raise, plus `REVOKE UPDATE, DELETE, TRUNCATE` from the runtime role. The existing functions are `customer_field_changes_reject_mutation` and the matching shipper, consignee, and contact functions | A second history table or an application-only promise |
| Active quantity does not exceed agreed quantity | Transaction invariant, after the locks in section 4 | A check constraint. The sum is across allocation rows and is valid only while those locks are held |
| One successful transition writes one history row | The same transaction inserts the event only after the locked status check succeeds | A unique event key that would also forbid a later, different event on that allocation |
| Idempotency scope | Unique `(user_id, operation, idempotency_key)` | The advisory lock. A hash collision must not merge two scopes |

`security_audit_events` is not the quantity ledger and is not the idempotency store.

A missing `monthly_pool_quantities` row means agreed quantity 0. That remains a technical assumption. The application adds zero for a missing type when it evaluates the formula. It does not insert a row merely to represent zero.

## 4. Lock order

Every operation that changes a Monthly Pool, its quantities, its Spare Booking link, or its allocations takes locks in this order. The order is the same for every operation. An operation that does not need a later level skips that level. It never takes a later level before an earlier one.

1. Monthly Pool row, `SELECT … FOR UPDATE`, one pool in ascending `id` when an operation touches more than one pool.
2. `monthly_pool_quantities` rows for the types the operation reads or writes, ordered by container type `20GP`, then `40DC`, then `40HC`.
3. Spare Booking row, when the operation reads or writes that booking, its link, or its cancellation.
4. Allocation rows, `SELECT … FOR UPDATE`, ordered by allocation `id`.

This order covers the operations below. No operation needs a different order.

| Operation | Locks it takes | What it re-reads after the locks |
|-----------|----------------|----------------------------------|
| Reserve | Pool, quantity rows for the requested types, Spare Booking. New allocation rows are inserted after those locks | Agreed quantity and the active sum for each requested type. The pool must still be unlinked or already linked to this Spare Booking |
| Confirm | Pool, quantity rows for the allocation types, Spare Booking, then that booking's allocation rows by `id` | Every allocation status. Confirm proceeds only when every row is still `reserved` and the booking is not cancelled |
| Explicit Release | Pool, the quantity row for that allocation's type, Spare Booking, then that allocation | The allocation status. The transition proceeds only when it is still `reserved` or `confirmed`. A row that is already `released` is rejected |
| Pre-Confirm Spare Booking cancellation | Pool, quantity rows for the allocation types, Spare Booking, then allocation rows by `id` | Every allocation status. Cancellation proceeds only when every row is still `reserved` |
| Actual Booking cancellation | Not specified as an executable operation. The unresolved questions stay in section 5. If a later decision names the allocations, those pools are locked in ascending pool `id`, then their quantity rows, then their Spare Bookings by `id`, then the allocations by `id` | Not specified. This sentence does not choose a status transition |
| Agreed quantity change | Pool, then the quantity rows being changed, ordered by container type | The active sum. The new agreed quantity must be at least that sum |

After the quantity locks, active quantity is calculated again inside the transaction:

`active = SUM(quantity)` for allocations of that pool and container type whose status is `reserved` or `confirmed`.

A sum read before those locks is not used. Available is agreed minus that active sum. The write is rejected when the result would be negative.

Competing transitions are rejected inside the same transaction. Confirm and pre-Confirm cancellation lock the same rows. The request that acquires them first changes the statuses and writes one history row per allocation. The request that acquires them second reads the new statuses, rolls back, and writes no history and no idempotency row. Two Confirm requests with different keys behave the same way: one commits, the other finds the allocations are no longer `reserved`.

A history row is inserted only in that successful branch, once per allocation, in the same transaction as the status change. The append-only triggers then reject any update or delete of that row. A rolled-back loser does not leave a second event.

Two Spare Bookings that reserve the same unlinked pool both lock that pool row first. The first links the pool. The second reads the link and is rejected. The partial unique index on `spare_bookings.monthly_pool_id` is the constraint behind that check.

Deadlock avoidance is the order itself. Quantity rows are never locked out of container-type order. Allocations are never locked out of `id` order. A Spare Booking is never locked before its pool. An allocation is never locked before its pool and quantity row.

A genuine database deadlock, PostgreSQL `40P01`, is not an idempotency collision. The transaction rolls back and the same business transaction is tried again, up to 3 times. Three is a technical parameter, not a business rule. If the attempts are exhausted, the response is HTTP 409 with code `DATABASE_DEADLOCK`. Nothing is stored. The client may send the same key again.

## 5. Explicit Release predicate, and decisions this lock design does not make

Explicit Release uses the lock order above. After the allocation lock, the status must be `reserved` or `confirmed`. The transaction then sets `released`, sets `released_at`, and inserts one `released` event for the full quantity. It does not change `actual_booking_id`. A second release reads `released`, rolls back, and writes no second event. Available rises once because the row leaves the active sum.

That predicate does not require an Actual Booking cancellation. It also does not define Actual Booking creation, the writer of `actual_booking_id`, the cancellation actor, partial cancellation, a Confirmed-to-Reserved transition, or what a later Actual Booking cancellation does with an allocation that Explicit Release has already released. Actual Booking cancellation remains a blocked operation. The confirmed space effect, for a link that already exists, stays the business rule in `03-business-rules-register.md`. The lock sentence in section 4 does not turn that blocked operation into a specification. FD-S18 business rules are CLOSED on 8 December 2026. This lock section does not define that reduction and does not change FD-S16.

Other Monthly Pool work, including Explicit Release, does not wait on that operation.

## 6. Idempotency wait and business lock waits

The confirmed 10-second wait applies only to the same user, operation, and `Idempotency-Key`. It is not `lock_timeout` for the transaction, and it is not the wait for a Monthly Pool or allocation lock.

The wait does not hold a business transaction or a pooled connection:

1. A short read, on a connection that is then returned, looks for a committed `idempotency_records` row. A matching fingerprint returns the stored status and body. A different fingerprint returns HTTP 409. Neither case starts business work.
2. If no row exists, the same connection tries `pg_try_advisory_lock` for the scope and returns immediately. The proposed hash is PostgreSQL 18 `hashtextextended`. A hash collision is a technical assumption. It can serialize unrelated keys. It cannot merge their rows, because the unique key is still `(user_id, operation, idempotency_key)`.
3. If the lock is not acquired, the connection is returned to the pool before the process sleeps. The sleep is in the application. The loop repeats until 10 seconds from the first attempt.
4. If the deadline passes with no committed row, the response is HTTP 409 with code `IDEMPOTENCY_IN_PROGRESS`. No row lock was taken and nothing is stored.
5. If the session lock is acquired, that same connection is kept out of the pool. `BEGIN` starts only then.

Inside that transaction the row is read again. The holder that committed before releasing the session lock is replayed, and this transaction rolls back without a second write. Otherwise the business statements run, the idempotency row is inserted, and one `COMMIT` stores both. `pg_advisory_unlock` runs after commit, including when the response cannot be sent. A crash after commit and before the response leaves the row committed, so a replay returns it. A crash before commit rolls the transaction back and drops the session lock with the connection. Neither the business rows nor the idempotency row remain.

`lock_timeout` is set only around one class of statement, then cleared. It is never set for the whole transaction.

| Wait | What times out | Response | Stored |
|------|----------------|----------|--------|
| Idempotency scope | The 10-second application deadline for the same user, operation, and key | HTTP 409 `IDEMPOTENCY_IN_PROGRESS` | No |
| Monthly Pool quantity row | `lock_timeout` on that `FOR UPDATE` only. PostgreSQL `55P03` from that statement | HTTP 409 `QUANTITY_LOCK_TIMEOUT` | No |
| Allocation row | `lock_timeout` on that `FOR UPDATE` only. PostgreSQL `55P03` from that statement | HTTP 409 `ALLOCATION_LOCK_TIMEOUT` | No |
| Genuine deadlock | PostgreSQL `40P01`, after the bounded retries | HTTP 409 `DATABASE_DEADLOCK` | No |
| Business validation | The rule fails after the locks, including insufficient quantity and a losing state transition | HTTP 409 with no `IDEMPOTENCY_IN_PROGRESS` code | No |

`QUANTITY_LOCK_TIMEOUT`, `ALLOCATION_LOCK_TIMEOUT`, and `DATABASE_DEADLOCK` are technical response codes for this design. They are not new permission keys and they are not business outcomes. A quantity-lock timeout is not an idempotency collision.

The duration of the row-lock `lock_timeout` is a technical parameter. It is not 10 seconds and it is not the confirmed idempotency wait. This design proposes 2 seconds so a busy pool fails quickly and the client can retry. That number is not a business rule.

Monthly Pool creation and an agreed-quantity change are separate transactions. They are not in the five-operation contract. They use the same pool and quantity lock order. They do not take an idempotency advisory lock.

## 7. What this design does not add

- A unique key on Carrier + Destination + Month.
- A coast, a vessel table, TEU, or another container type.
- A Spare Space status other than the allocation states and Spare Booking cancellation.
- An as-of balance table.
- A delete of pools, allocations, history, or idempotency rows.
- Redis as the idempotency store.
- A foreign key from `actual_booking_id` to a Booking table.
- A claim that any of these locks, triggers, or checks already exist in Prisma or SQL.

## 8. Assumptions that need review

- `month_start` is the first day of a calendar month. The display zone for that month is Asia/Bangkok, matching the existing Voyage display rule. The column itself is a date, not a timestamp. This remains a technical assumption. It is not promoted to a business rule.
- Allocation quantity must be at least 1. The check constraint is the proposed enforcement of that existing design assumption.
- A container type with no quantity row has agreed quantity 0.
- The repeated-Reserve rejection from the earlier `SS-05` selection remains in force and was not restated on 6 December 2026. It stays listed for review.
- Inactive Carrier, Destination, or Voyage rows are not given a new acceptance rule. The foreign key only requires the row to exist.
- A Voyage whose current carrier differs from the pool carrier is not rejected. That mismatch is still `SS-11`.
- The 2-second row-lock timeout and the 3 deadlock retries are technical parameters.
