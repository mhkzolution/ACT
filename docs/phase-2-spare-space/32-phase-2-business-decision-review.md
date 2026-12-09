# Phase 2 business decision review

This note designs the two operations that the current domain model cannot perform, and it records the verification that followed `31-phase-2-final-implementation.md`. It does not change Vessel immutability, add a Monthly Pool status, or change the permission matrix.

**Superseded by the later approval.** The recommendation to keep SS-15 Option B, and the statement that Option C needs `GRANT DELETE` to `act_runtime`, are not the approved design. The owner approved SS-10 Alternative A and SS-15 Option C with these decisions:

1. `POST /api/v1/voyages/:sourceVoyageId/replacement` moves every allocation on the source voyage. Reserved, confirmed, and released rows all move. The allocation id, quantity, container type, status, monthly pool, spare booking, actual booking link, and `released_at` stay. Only `allocations.voyage_id` changes.
2. Any target identity conflict rejects the whole operation. Inactive source and target voyages are allowed. The source version is checked under lock and is not incremented. An empty source returns 409 and that 409 is not stored as an idempotent success. History stores the source voyage id and the target voyage id only.
3. Both `voyage.create_update` and `spare_space.update` are required at manage level, including for Super Admin. No new permission key is added. `PATCH` with `vesselId` still returns 400 "Vessel cannot be changed".
4. New monthly pools do not insert an opening `monthly_pool_quantity_changes` row. Existing history rows stay. Later agreed-quantity changes still append history.
5. Physical delete uses `DELETE /api/v1/monthly-pools/:id` and `public.delete_monthly_pool_if_eligible(uuid)`. The function is `SECURITY DEFINER`, owned by the migration role, with `search_path = pg_catalog`, and it runs only when `session_user` is `act_runtime`. It rejects any allocation, any linked spare booking, or any quantity-history row.
6. `act_runtime` does not receive `DELETE` on `monthly_pools`. `EXECUTE` is granted only to `act_runtime`. A stolen runtime credential can call the function, and it still cannot delete history or an ineligible pool.

The alternative text below stays as the historical design record. **It is not the current recommendation.** Option B is not the approved SS-15 choice. A direct `DELETE` grant to `act_runtime` is not the approved grant. Do not implement either sentence. Sections 1 through 9 retain the review as it was written. Each recommendation heading below is marked superseded. The latest verification is in `31-phase-2-final-implementation.md`: overall status **PASS WITH LIMITATIONS**.

The older register in `03-business-rules-register.md` still marks several of these rows pending. The later implementation assignment stated narrower rules. Where those two documents disagree, this note says so and does not pick a silent reading.

## 1. Executive verdict

**Historical verdict, superseded.** SS-10 and SS-15 are now **CLOSED / IMPLEMENTED**. The paragraph below describes the tree before that implementation. It is not the current status.

Phase 2 is not ready for acceptance. SS-10 and SS-15 are still unimplemented.

The allocation row can store a different `voyage_id` without changing the allocation id, its quantity, its status, its Monthly Pool, its Spare Booking, or its Actual Booking link. The missing piece is an explicit replacement operation and an append-only history row that names both voyages. `PATCH /api/v1/voyages/:id` is not that operation. It edits the voyage number and ETD on the same voyage id, and it rejects `vesselId` with "Vessel cannot be changed".

A Monthly Pool created by the API always has at least one `monthly_pool_quantity_changes` row. That table rejects `UPDATE` and `DELETE`, and its foreign key to the pool is `ON DELETE RESTRICT`. `act_runtime` also has `DELETE` revoked on `monthly_pools`. Physical deletion of an API-created pool therefore conflicts with append-only history. No deletion change was made.

## 2. SS-10 alternatives and recommended decision

**Historical alternatives. The current decision is Alternative A, CLOSED / IMPLEMENTED.** Alternative B and Alternative C were not approved. The "What exists today" inventory below is the pre-implementation inventory.

Approved behavior already stated for implementation: when a voyage is replaced by another voyage, move the affected allocations and keep their ids, quantities, statuses, pool, spare booking, and actual-booking link, with append-only history of the old and new voyage.

What exists today:

- `voyages.vessel_id` is immutable in `VoyagesController`. Inactivate and reactivate change `status` on the same id.
- Carrier is not stored on the voyage. It is `voyages.vessel_id → vessels.carrier_id`.
- Allocation identity for a container type is unique on `(monthly_pool_id, voyage_id, container_type)`.
- `allocation_events.event` allows only `reserved`, `confirmed`, and `released`. The row has quantity and an optional reason. It cannot name two voyages.
- `voyage_field_changes` records fields of one voyage. It is not an allocation ledger.
- Reserve, release, link, edit, and cascade lock a Monthly Pool, then its quantity rows in container-type order, then the Spare Booking, then allocations by id. Reserve does not lock the voyage row, and it does not reject an inactive voyage. It does reject a voyage whose vessel carrier differs from the pool carrier.
- Idempotency operations are `reserve`, `confirm`, `release`, `spare_booking_cancel`, `actual_booking_cancel`, `actual_booking_link`, and `actual_booking_update`.

### Alternative A — new replacement command (recommended shape)

Do not change `PATCH /api/v1/voyages/:id`. Add a separate command, proposed as `POST /api/v1/voyages/:sourceVoyageId/replacement`, with body `{ targetVoyageId, reason, version }`.

The command:

- Requires a trimmed, non-empty reason.
- Requires the source voyage version, using the same version conflict as other voyage writes.
- Rejects a target that is missing, or that is the source id.
- Does not write `voyages.vessel_id`. Vessel immutability stays on the existing voyage row.
- Loads every allocation whose `voyage_id` is the source, including reserved, confirmed, and released rows, unless the owner narrows that set in the decisions below.
- For every affected Monthly Pool, requires the target voyage's vessel carrier to equal that pool's carrier. One mismatch rolls the whole command back. The message already used by Reserve is "Voyage carrier does not match the Monthly Pool carrier".
- Rejects the whole command if any move would duplicate `(monthly_pool_id, target_voyage_id, container_type)`. Quantities are not merged.
- Updates `allocations.voyage_id` only. Allocation id, quantity, status, `monthly_pool_id`, `spare_booking_id`, `actual_booking_id`, and `released_at` stay.
- Inserts one append-only history row per moved allocation, in the same transaction, naming the old voyage id and the new voyage id, the actor, and the reason.
- Uses one PostgreSQL transaction. Any failure rolls the voyage-id updates and the history inserts back. The source voyage row is not rewritten, so there is no voyage-row change to roll back.
- Uses the existing idempotency helper. The operation name `voyage_replacement` has to be added to `idempotency_records_operation_check`. A business 409 is not stored. The successful mutation and the idempotency row commit together.

Lock order, chosen so it does not invert the order already used by Reserve:

1. Read the pools touched by the source voyage.
2. Lock those Monthly Pools by id, then their quantity rows in container-type order, then their Spare Bookings by id, then the allocations by id.
3. Read the source allocations again. If a new allocation appeared on a pool that was not locked, roll back and retry with that pool included, up to the existing three-attempt bound.
4. Lock the source and target voyages by id only after the pools. Reserve does not lock voyages, so this does not cycle with Reserve. Two replacements lock pools by id first, then voyages by id.
5. Re-check that every locked allocation still points at the source. Then validate the target, carriers, and the unique key, then update and insert history.

A concurrent Reserve, Release, Link, Actual Booking edit, or cascade on one of those pools waits on the pool lock. A concurrent voyage number or ETD update waits on the voyage lock at the end. ETD updates still do not release or reassign allocations.

Authorization uses two existing keys, both at manage: `voyage.create_update` and `spare_space.update`. No new key. DOC is read-only for Voyage and Spare Space in the permission matrix, so DOC is denied.

Smallest schema change: a new append-only table, not a reuse of `allocation_events`. Proposed columns: `allocation_id`, `previous_voyage_id`, `new_voyage_id`, `actor_user_id`, `reason`, `created_at`. Grants for `act_runtime` are `SELECT, INSERT`, with `UPDATE`, `DELETE`, and `TRUNCATE` revoked, and a `BEFORE UPDATE OR DELETE OR TRUNCATE` trigger that rejects mutation. `allocation_events` stays limited to the quantity lifecycle.

### Alternative B — keep the current PATCH

This is the current system. A voyage id never changes meaning, and allocations never move. It does not implement the replacement behavior. No schema change.

### Alternative C — encode the move as an allocation event

Add `voyage_replaced` to `allocation_events_event_check` and add nullable previous and new voyage columns. This avoids a new table, but it mixes a quantity ledger with an identity change and puts empty voyage columns on reserved, confirmed, and released rows. It is a larger change to a table that already has a closed event list.

### Recommended decision

**Superseded as an instruction to wait.** Alternative A was approved and is **CLOSED / IMPLEMENTED**. The historical recommendation was:

Approve Alternative A, and confirm the three points in section 8 before any code is written. Do not approve a merge of colliding allocations. Do not approve a change to `voyages.vessel_id`. Colliding allocations are still not merged, and `voyages.vessel_id` is still not changed.

## 3. SS-15 alternatives and recommended decision

**Historical alternatives. The current decision is Option C, CLOSED / IMPLEMENTED.** Option B is not the current recommendation. The `GRANT DELETE` sentences in Option A and Option C below were not approved. `act_runtime` has `EXECUTE` on `delete_monthly_pool_if_eligible` and no direct `DELETE`. `PUBLIC` has no `EXECUTE`.

Approved sentences that are in conflict for an API-created pool:

- A pool may be deleted only when it has no allocations and no linked Spare Booking.
- History stays append-only.

Creation always inserts a `monthly_pool_quantity_changes` row. The opening shape is `previous_agreed IS NULL` and `reason IS NULL`. Later adjustments have both a previous value and a reason. The append-only trigger rejects every `UPDATE` and `DELETE`. The foreign key is `ON DELETE RESTRICT`. `act_runtime` cannot `DELETE` from `monthly_pools` or from the history table. The current `DELETE /api/v1/monthly-pools/:id` returns 409 "Monthly Pool quantity history must be retained" for an API-created pool with no allocation and no spare booking. A pool with a spare booking returns 409 "Monthly Pool is linked to a Spare Booking". An owner-inserted pool with no history still fails for the runtime role because `DELETE` is revoked. `phase2-gaps.e2e-spec.ts` covers those cases.

SS-27 disallows an Active/Inactive pool status. A tombstone is that status and is not an option.

### Option A — delete the opening history row only

**Historical option. Not approved.** Its `GRANT DELETE` sentence is not a current recommendation.

Allow `DELETE` of a history row only when it is the opening row, it is the pool's only history row, the pool has no allocation, and the pool has no spare booking. Then `GRANT DELETE` on `monthly_pools` and `monthly_pool_quantities` to `act_runtime`. Delete the quantity rows and the pool in the same transaction that deletes the opening row.

- Audit: the creation record is removed. Later adjustment rows are never deleted. A pool that has been adjusted still cannot be deleted, even with no allocation and no spare booking, because those rows and `ON DELETE RESTRICT` remain.
- Integrity: the trigger must be rewritten so that only that opening-row case passes. A broader delete still raises. Foreign keys from allocations and spare bookings stay `ON DELETE RESTRICT`.
- Grants: `DELETE` on the pool and quantity tables. No general `DELETE` on the history table; the trigger is the gate. `TRUNCATE` stays revoked.
- Locking: lock the pool, then confirm zero allocations, zero spare bookings, and exactly one opening history row, then delete. The same pool lock used by Reserve serializes a concurrent reserve. If reserve commits first, the delete returns 409 and the allocation remains.
- API: 200 only for that narrow case. 409 for a link, an allocation, or any later history row. 404 if the pool is already gone.
- Migration: replace the unconditional append-only trigger, add the grant, and do not cascade.
- Tests: the current "opening history is retained" test must be replaced by an explicit approved case. Keep the linked, allocated, concurrent-reserve, and later-adjustment cases as 409.

This option deletes a historical row. It needs an explicit approval that the opening row is not retained.

### Option B — preserve history and reject physical deletion

**Superseded. This is not the current recommendation.** The historical option was:

Leave the trigger, the foreign key, and the `REVOKE DELETE` as they are. The delete endpoint keeps returning 409 for every API-created pool. The unreachable `delete` after the history check stays unreachable.

- Audit: every opening row and every adjustment stays.
- Integrity: no foreign key or grant change.
- Grants: none.
- Locking: the current pool lock and the 409 checks stay.
- API: no successful delete. The response explains why.
- Migration: none.
- Tests: the current `phase2-gaps.e2e-spec.ts` cases stay.

This option does not implement "a pool may be deleted when it has no allocation and no spare booking".

### Option C — stop writing opening history for future pools

**The creation rule in this option was approved. The `GRANT DELETE` sentence was not.** The implemented function is `SECURITY DEFINER`. It does not grant direct `DELETE` to `act_runtime`. The historical option text, including the grant that was not approved, was:

Keep the append-only trigger and do not delete existing history. Change creation so the initial agreed quantity lives only on `monthly_pool_quantities`. Insert a history row only when a later adjustment changes that quantity. `GRANT DELETE` on the pool and quantity tables. Delete succeeds only when the history count is zero and there is no allocation and no spare booking.

- Audit: existing opening rows stay. Future pools have no creation row in the ledger. A later adjustment is still append-only and blocks deletion through `ON DELETE RESTRICT`.
- Integrity: unchanged for existing history. New pools can disappear with their current quantity rows.
- Grants: `DELETE` on `monthly_pools` and `monthly_pool_quantities` only.
- Locking: same as Option A.
- API: 200 only when the pool has no history row, no allocation, and no spare booking. Existing pools that already have an opening row still return 409.
- Migration: a grant plus a create-path change. No rewrite of old rows.
- Tests: new pools with no later adjustment can be deleted. Adjusted pools, linked pools, and the concurrent reserve case stay 409. Existing rows are not backfilled.

Option C does not add a pool status. It also does not delete a pool that already has history, so it does not meet the delete sentence for pools already created.

### Recommended decision

**Superseded.** Do not keep Option B, and do not treat a direct `DELETE` grant as the current recommendation. The owner approved Option C without that grant. It is **CLOSED / IMPLEMENTED**. The historical recommendation was:

Keep Option B until the owner explicitly approves deleting a historical row or dropping the opening row from the ledger. Option A is the only option that deletes history, and it still cannot delete a pool that has a later adjustment. Option C avoids deleting existing rows but changes what "history" contains for new pools and still needs `GRANT DELETE`. None of the three options was implemented.

## 4. Technical implications

**Historical implications, written before implementation.** Alternative A and Option C are now implemented. Option C did not add a direct `DELETE` grant.

SS-10 Alternative A needs a migration for the history table, its trigger, its grants, and the idempotency check constraint. It needs a command service that follows the lock order above, plus tests for carrier mismatch, duplicate identity, released allocations, actual-booking links, rollback, and a race with Reserve. Voyage `PATCH`, vessel immutability, and the allocation unique key stay. That work is now implemented.

Historical implication, superseded as a recommendation to wait or to choose Option B: SS-15 needs no migration if Option B is confirmed. Option A or C needs a grant migration. Option A also needs a different trigger. Either of those waits for an explicit approval to delete or stop writing the opening record. That wait is over for the approved Option C path: the opening row is not written for a new pool, existing history stays, and deletion goes through `delete_monthly_pool_if_eligible` without `GRANT DELETE`.

Available quantity stays an application check after the pool and quantity locks. This design does not add a cross-table check.

## 5. Existing implementation verification

**Historical inspection, made before SS-10 and SS-15 were implemented.** The two rows that say the replacement command does not exist, and that pool deletion cannot succeed without breaking append-only history, are superseded. Both are now implemented. The rest of this table is that earlier inspection.

Checked against the code on this working tree before SS-10 and SS-15. Behavior was not changed in that inspection. The full suites were not re-run in that pass. Section 6 records that earlier run, not the later verification.

| Rule | Code | Tests already present | Discrepancy |
|------|------|----------------------|-------------|
| SS-11 carrier match on Reserve | `reserve.command.ts` returns 409 "Voyage carrier does not match the Monthly Pool carrier" | `reserve.e2e-spec.ts` | The register still says the mismatch rule is open. The implementation follows the later assignment. |
| SS-12 ETD change does not move allocations | `etdClearRejection` ignores the allocation flag and returns null. Voyage update still writes ETD history. | `voyages.e2e-spec.ts` | The register still marks the allocation effect pending. |
| SS-14 agreed floor | Agreed quantity below reserved plus confirmed returns 409 "Agreed quantity is below active allocations" | `phase2-gaps.e2e-spec.ts` | The register's separate "manual adjustment" action is still absent. That action was not part of the later floor rule. |
| SS-20 no as-of balance | No as-of query or screen | No separate test file | The register still marks the feature open. The later assignment says not to build it. |
| SS-24 Voyage Master ETD | Spare booking reads `voyage.etd`. There is no Spare Space ETD column. | Spare booking API and the signed-in detail screen | None against the later assignment. |
| SS-27 no pool status | `MonthlyPool` has no status column | Delete tests do not use a status | The register still discusses a lifecycle status. SS-27 forbids copying it. |
| SS-31 English UI | Screens are English and have no language switcher | Web UI tests | The register still marks the language rule open. |
| Actual Booking create, edit, link, cancel | Separate table, exact type and quantity match, no unlink, full cancel with a reason | `actual-bookings.e2e-spec.ts` | None found in this inspection. |
| Cascade rollback and two concurrent cancels | Production path unchanged. Fault triggers exist only in the test file and were removed after the suite. | `phase2-gaps.e2e-spec.ts` | None found. |
| Explicit Release | Whole quantity, reserved or confirmed to released, available increases once, actual-booking id kept | `release.e2e-spec.ts` | Browser submit of Release was not completed. |
| DOC | `spare_space.update` and `booking.update` are required at manage. The matrix gives DOC view only. | API 403 cases | No signed-in DOC browser session. |
| Available invariant | Enforced after the pool lock on write paths | Race test in `phase2-gaps.e2e-spec.ts` | Not a database constraint. An owner session can still write a negative available value. |
| Append-only history | Triggers and `REVOKE UPDATE, DELETE` on quantity changes, allocation events, actual-booking events, and voyage field changes | `history-security.e2e-spec.ts` | Historical finding, superseded: the pool delete path cannot succeed without breaking this. Eligible deletion now uses `delete_monthly_pool_if_eligible` and does not grant direct `DELETE`. |
| Idempotency and lock order | PostgreSQL idempotency. Pool, quantity rows, spare booking, allocations by id, then actual bookings by id. | Command suites and `phase2-gaps.e2e-spec.ts` | Historical finding, superseded: voyage replacement is not in the operation check, because the command does not exist. `voyage_replacement` is now in the check. |

`GET /api/v1/spare-space` and `GET /api/v1/bookings` remain 404.

## 6. Test results

**Historical run, superseded.** These numbers are not the latest verification. The latest results are in `31-phase-2-final-implementation.md`: API 44 files and 311 tests passed, 0 failed, 0 skipped; web 16 files and 78 tests passed; API TypeScript check, both ESLint runs, and the Next.js production build passed; database security passed on `act` and `act_test`. Overall status: **PASS WITH LIMITATIONS**. Browser verification is SUPER_ADMIN only. DOC, a missing-permission browser session, and the idempotency-conflict UI are **NOT VERIFIED**.

These runs were already completed before this review. This pass did not start them again.

- API: 43 files, 299 passed, 2 failed. Both failures are `test/abuse-redis.e2e-spec.ts` Redis persistence tests. Command: `docker run` against a daemon that is not running. The tests were not skipped or weakened.
- Web: 16 files, 77 passed.
- API `tsc` emit and `eslint .` in `apps/api`: passed. The emit directory was removed.
- Next.js production build and `eslint .` in `apps/web`: passed. The isolated `.next-verify` directory was removed, and `next-env.d.ts` points at `.next/types` again.

Docker was checked again during that earlier review, not during the later 311-test run. `docker info` exited 1:

`Cannot connect to the Docker daemon at unix:///Users/kritsadanambunraung/.docker/run/docker.sock. Is the docker daemon running?`

The two tests to rerun after the daemon is up, from `apps/api`, with Redis on `127.0.0.1:6379`:

`env -u REDIS_PORT REDIS_HOST=127.0.0.1 REDIS_PORT=6379 fnm exec --using 26 pnpm exec vitest run test/abuse-redis.e2e-spec.ts`

Local Redis answered `PONG` on the earlier check. No environment change was made.

## 7. Remaining blockers

**Historical blocker list.** SS-10 and SS-15 are **CLOSED / IMPLEMENTED**. The Redis abuse tests later passed inside the 311-test API run. The work is still uncommitted on `662bf8b`. DOC and missing-permission browser cases remain **NOT VERIFIED**.

- Historical: SS-10 has a design and no implementation. The three confirmations in section 8 are still open.
- Historical: SS-15 has three options and no approved choice. The current 409 behavior remains.
- Historical: the two Abuse Protection persistence tests have not run, because Docker is down. They later passed in the 311-test API run.
- Historical: the signed-in browser session is gone. The open page `http://localhost:3000/monthly-pools` shows "Unauthorized" and a Retry control. Remaining browser checks are the Actual Booking create screen, a submitted Explicit Release, and a DOC session that cannot create, edit, link, release, cancel, or manage Spare Space. A DOC user was not created and no password was reset. DOC and missing-permission browser cases for replacement and pool deletion remain **NOT VERIFIED**.
- The work is uncommitted. HEAD is still `662bf8b` on `main`.

## 8. Explicit decisions required from the business owner

**Answered. CLOSED / IMPLEMENTED.** The questions are preserved. The approved answers are the six decisions at the top of this note. Item 6's direct `DELETE` grant was not approved; Option C was implemented with `SECURITY DEFINER` instead.

1. SS-10. Approve Alternative A, the separate replacement command, or keep Alternative B and leave allocations on the original voyage id. **Approved: Alternative A.**
2. SS-10 scope. Confirm that released allocations move with reserved and confirmed allocations. The stated rule says all affected allocations. Excluding released rows would be a narrower rule. **Approved: reserved, confirmed, and released all move.**
3. SS-10 collisions. Confirm that a duplicate pool, target voyage, and container type rejects the whole replacement and does not merge quantities. **Approved: the whole operation is rejected.**
4. SS-10 target status. Reserve currently allows an inactive voyage. Confirm that replacement does the same, or explicitly add a status rule. This design does not add one. **Approved: inactive source and target are allowed.**
5. SS-15. Choose Option A, B, or C. Option A deletes the opening history row and needs that sentence approved in writing. Option B keeps today's 409. Option C changes future creation and still cannot delete pools that already have history. **Approved: Option C. Option B is not the choice.**
6. SS-15 grants. If A or C is chosen, approve `DELETE` for `act_runtime` on `monthly_pools` and `monthly_pool_quantities` only. Do not approve `DELETE` on the history table as a general grant. **Not approved.** The implemented grant is `EXECUTE` on `delete_monthly_pool_if_eligible` for `act_runtime` only. `PUBLIC` has no `EXECUTE`. Direct `DELETE` stays revoked.

No other rule is proposed. Vessel immutability, SS-27, the permission matrix, and append-only adjustment history stay as they are.

## 9. Acceptance checklist for the next implementation pass

The SS-10 and SS-15 implementation items below are done in the working tree. The latest suite and database checks passed. Browser checks for DOC, a user missing one permission, and the idempotency-conflict UI remain **NOT VERIFIED**.

- [x] Implement only the approved SS-10 alternative. Leave voyage `PATCH` and vessel immutability unchanged.
- [x] History names the old and new voyage, is append-only, and commits in the same transaction as the allocation updates.
- [x] A carrier mismatch or a duplicate identity rolls every allocation back.
- [x] Allocation ids, quantities, statuses, pools, spare bookings, and actual-booking links survive a successful move.
- [x] Idempotency uses the existing PostgreSQL helper and the lock order in Alternative A.
- [x] Tests cover rollback, the Reserve race, released rows, and a linked Actual Booking.
- [x] Implement only the approved SS-15 option. Do not add a pool status. Do not delete adjustment history under Option A.
- [x] Re-run the two Redis persistence tests after Docker is available. They passed inside the later 311-test API run.
- [ ] Sign in again and finish the Actual Booking create screen, a submitted Explicit Release, and a DOC read-only session without resetting an existing user unless that is authorized. DOC browser verification for replacement and pool deletion remains **NOT VERIFIED**.
- [x] Re-run the API suite, the web suite, both typechecks, ESLint, and the isolated production builds. Results are in `31-phase-2-final-implementation.md`. The API typecheck passed. A separate web typecheck command was not part of that recorded run; the Next.js production build included its TypeScript step and passed.
- [x] Update `31-phase-2-final-implementation.md` only after those commands have been executed. Do not mark SS-10 or SS-15 complete before that. They are marked **CLOSED / IMPLEMENTED**, with the browser limitations stated.
