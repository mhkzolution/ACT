# Phase 2 final implementation

This note records the approved decisions that the working tree implements. It does not replace the earlier review documents, Requirements §6.7, or `docs/requirements/permission-matrix.md`. No permission key was added.

## Implemented

- Actual Booking is a separate record with container type, quantity, active or cancelled status, and append-only events. Confirm does not create one. Explicit Release does not change one.
- One Actual Booking links to one Allocation through `allocations.actual_booking_id`. A partial unique index and a database trigger reject a second link and a later change of an existing link.
- Link is allowed only when the allocation is confirmed, the booking is active, and neither side is already linked. Container type and quantity must match exactly. The check runs inside the link transaction.
- A later Actual Booking edit that changes container type or quantity is rejected when it would no longer match the linked allocation. The previous values stay.
- There is no unlink and no allocation replacement.
- Actual Booking cancellation requires a trimmed, non-empty reason. If the booking is linked, one transaction cancels that booking with kind `user`, cancels every other active Actual Booking on the same Spare Booking with kind `system_cascade` and the same reason, releases every reserved or confirmed allocation, writes one released event each, and cancels the Spare Booking. Already released allocations are left unchanged. The actor is DECIDED / CLOSED as FD-S17 on 8 December 2026: SUPER_ADMIN, ADMIN, and CS may cancel, and DOC may not. The route keeps `booking.update` manage and `spare_space.update` manage. DOC read stays `spare_space.view`. No new permission key is added.
- Reserve rejects a voyage whose vessel carrier differs from the Monthly Pool carrier, including for Super Admin.
- Clearing or changing Voyage ETD does not change allocation status, quantity, or voyage id.
- A new agreed quantity below reserved plus confirmed is rejected. That rule was already enforced.
- Monthly Pool deletion rejects a linked Spare Booking. A pool that has allocations also has that link, because the allocation foreign key requires the Spare Booking and the pool together. The rejection leaves the pool, its allocations, and its quantity history in place.
- Screens for pools, spare bookings, and actual bookings are English. Actual Booking cancellation asks for a reason and an explicit acknowledgement of the whole Spare Booking cascade. There is no language switcher and no as-of balance.

## Operations and locks

New idempotency operations are `actual_booking_link` and `actual_booking_update`. Cancellation uses the existing `actual_booking_cancel`. Successful mutation and the idempotency row commit together. Business 400 and 409 responses are not stored.

Lock order for a linked cancellation or a linked update is monthly pool, quantity rows in container-type order, spare booking, allocations by id, then actual bookings by id. An update or cancellation that first sees no link, then finds a link after locking only the booking, rolls back and retries that order.

## Decision status

| Decision | Approved rule | Status | Evidence | Limitation |
|----------|---------------|--------|----------|------------|
| SS-10 | Move allocations to a replacement voyage and keep identity, quantity, status, pool, spare booking, and actual-booking link | CLOSED / IMPLEMENTED and verified | `POST /api/v1/voyages/:id/replacement` and `voyage-replacement.e2e-spec.ts` | History stores voyage ids only. The voyage version is not incremented. Browser coverage is SUPER_ADMIN only |
| SS-11 | Reserve requires the voyage carrier to match the pool carrier | Implemented and tested | `reserve.e2e-spec.ts` | None in this rule |
| SS-12 | An ETD change does not release or change allocation quantity or status | Implemented and tested | `voyages.e2e-spec.ts` | None in this rule |
| SS-14 | Agreed quantity cannot fall below reserved plus confirmed | Implemented and tested | `phase2-gaps.e2e-spec.ts` race against reserve | None in this rule |
| SS-15 | Delete an eligible pool without deleting quantity history, and without granting `DELETE` | CLOSED / IMPLEMENTED and verified. Option C | `delete_monthly_pool_if_eligible` and `voyage-replacement.e2e-spec.ts` | A pool with any allocation, spare booking, or quantity history stays. Browser coverage is SUPER_ADMIN only |
| SS-20 | No as-of balance | Implemented | No as-of query or screen | Not a separate test file |
| SS-24 | ETD comes from Voyage Master | Implemented and tested | Spare booking detail shows the voyage ETD | None in this rule |
| SS-27 | No Monthly Pool active or inactive status | Implemented | No status column or flag was added | A tombstone would violate this rule |
| SS-31 | English UI, no language switcher | Implemented and tested | Web UI tests and the signed-in browser session | None in this rule |

## SS-10 — voyage replacement

**CLOSED / IMPLEMENTED and verified.**

`POST /api/v1/voyages/:sourceVoyageId/replacement` requires `Idempotency-Key`, `{ targetVoyageId, reason, version }`, `voyage.create_update` manage, and `spare_space.update` manage. Both permissions are required for every role, including Super Admin. DOC remains read-only under the existing permission matrix and receives 403. No new permission key was added.

The command moves every allocation on the source voyage: reserved, confirmed, and released. It updates only `allocations.voyage_id` and inserts one `allocation_voyage_replacements` row per allocation in the same transaction. Allocation id, quantity, container type, status, monthly pool, spare booking, actual-booking link, and `released_at` stay. History stores the source voyage id and the target voyage id only.

The source version is checked under lock and is not incremented. An inactive source and an inactive target are allowed. An empty source returns 409 "Voyage has no allocations", and that 409 is not stored as an idempotent success. A carrier mismatch, a target identity collision, or a stale version rejects the whole set. The same idempotency key with a different request returns 409. `PATCH` with `vesselId` still returns 400 "Vessel cannot be changed".

Lock order is monthly pools by id, quantity rows by pool and container type, spare bookings by id, source allocations by id, then the source and target voyages with `FOR UPDATE OF` the voyage row only. A source set that grows while those locks are taken rolls back and retries.

The signed-in SUPER_ADMIN browser session showed the replacement form, excluded the source voyage from the target list, and showed the empty-source, carrier-mismatch, collision, and stale-version messages on isolated voyages. A user missing one of the two manage permissions, and a DOC session, were **NOT VERIFIED** in the browser. The idempotency-conflict message was **NOT VERIFIED** in the UI, because a changed target, reason, or version receives a new idempotency key. `voyage-replacement.e2e-spec.ts` covers that 409.

## SS-15 — eligible pool deletion

**CLOSED / IMPLEMENTED and verified. The approved approach is Option C.**

Creating a Monthly Pool does not insert an opening `monthly_pool_quantity_changes` row. A later agreed-quantity change appends one history row. `previous_agreed` is the current quantity, or 0 when that quantity row does not exist, and the reason is required. Existing history rows are not rewritten or deleted.

`DELETE /api/v1/monthly-pools/:id` calls `public.delete_monthly_pool_if_eligible(uuid)`. The function is `SECURITY DEFINER`, owned by the migration role, with `search_path = pg_catalog`. It runs only when `session_user` is `act_runtime`. It rejects any allocation, any linked spare booking, or any quantity-history row, then deletes the quantity rows and the pool. There is no pool status column. A missing pool returns HTTP 404. An ineligible pool returns HTTP 409. If a concurrent reserve commits first, deletion returns HTTP 409 and the allocation remains. The recorded gap test races reserve against pool deletion and checks that available does not go negative. This documentation pass did not re-execute those results.

`PUBLIC` has no `EXECUTE` privilege. `act_runtime` has `EXECUTE` and no direct `DELETE` on `monthly_pools`. A direct `DELETE` by `act_runtime` remains `42501`. These checks passed on both `act` and `act_test`.

The signed-in SUPER_ADMIN browser session showed the blocking explanation on an ineligible pool and deleted one disposable eligible pool. DOC and a user missing one required permission were **NOT VERIFIED** in the browser.

## Cascade atomicity

`test/phase2-gaps.e2e-spec.ts` installs test-only database triggers in `act_test` and removes them afterward. They are not part of the API. Each trigger aborts the cancellation transaction at one point: the second actual-booking update, the first allocation release, the second allocation event, the spare-booking update, and the idempotency insert. After each HTTP 500, booking status, allocation status, spare-booking cancellation fields, release events, cancellation events, the idempotency row, and available quantity match the snapshot taken before the call. Two concurrent cancellations of different bookings in one spare booking leave both bookings cancelled, one user reason and one system cascade, two release events, and the restored available quantity.

The same file also races link against release, a mismatched edit against cascade cancellation, reserve against an agreed-quantity reduction, and reserve against pool deletion. Available does not go negative.

## Latest verification

Overall status: **PASS WITH LIMITATIONS**. Web ESLint passed on 9 December 2026. The `@typescript-eslint/no-explicit-any` finding from the 8 December 2026 OpenAPI verification pass is resolved, and this is not closure. An earlier note that the API suite was 308 passed and 3 failed, and a later note of 44 files and 311 tests, are superseded by the count below. That API count was not rerun during the OpenAPI generation task.

- API: 50 test files, 351 tests passed, 0 failed, 0 skipped. Executed earlier on 8 December 2026 after FD-S18 and the test-isolation fixes. Not rerun during the OpenAPI generation task. The Redis abuse tests were included in that earlier run and passed. They were not weakened.
- Web: 21 test files, 119 tests passed. Executed 8 December 2026 during the OpenAPI verification pass.
- API TypeScript check: passed in that same pass. The command also warned that the repository wants Node >= 26 and the local Node was 24.11.1.
- API ESLint: passed in that same pass, with the same Node warning.
- Web ESLint: passed on 9 December 2026 (`pnpm --filter @act/web lint`). The 8 December 2026 OpenAPI verification pass failed at `apps/web/src/components/ui/data-table.tsx` line 27 with `@typescript-eslint/no-explicit-any`. That finding is resolved: line 27 uses `unknown`, and no further source change is required. The Node 24.11.1 versus required Node >= 26 message is an environment warning, not a lint failure.
- Web TypeScript check: passed in that same pass, and passed again on 9 December 2026 (`pnpm --filter @act/web typecheck`). The Node 24.11.1 versus required Node >= 26 message is an environment warning, not a typecheck failure.
- Next.js production build: passed in that same pass, with the same Node warning.
- Database security checks: an earlier pass recorded these as passed on `act` and `act_test`. They were not rerun in the OpenAPI verification pass.
- Browser verification: FD-S18 DOC read-only verification is complete. SS-10, SS-15, and explicit Release remain SUPER_ADMIN-only browser checks.
- Other DOC and missing-permission browser cases: **NOT VERIFIED**.
- Idempotency conflict UI: **NOT VERIFIED**. The API test covers the conflict.

This is not a claim that every browser case passed.

Customer UAT on 8 December 2026, recorded in `docs/architecture/customer-uat-technical-design.md` section 11, is a separate result. Cut-off History UAT is **PASS WITH CONDITIONS**. Actual Booking cancellation UAT, FD-S17, is **PASS WITH CONDITIONS**. The combined Customer UAT result is **PASS WITH CONDITIONS**. No product failure was identified in that run. It closes only those two UAT test scopes. It does not replace the automated counts above, does not claim full browser coverage, and does not authorize deployment or release. FD-S18 business rules are CLOSED by user approval on 8 December 2026. The approved business rules are BR-01 to BR-22 in `33-fd-s18-business-rules-specification.md`, clarified by Decisions A–D on 8 December 2026. The quantity-reduction command is specified in `34-fd-s18-technical-design.md` and implemented as `POST /api/v1/actual-bookings/:id/reduce`. That command does not change the FD-S17 cascade recorded above. The four browser limitations in that section stay documented: ADMIN and CS did not open `UATINACTIVE`; reason validation, idempotency, and linked cascade were API-assisted; UI failure-and-retry was not simulated; and `UATINACTIVE` had no Cut-off History row to display.

Available is enforced in the API transaction after the locks above. It is not a cross-table check constraint or a trigger. The work remains uncommitted. HEAD is still `662bf8b` on `main`.

## Gap-resolution verification

This section is the earlier gap-resolution session. The SS-10 and SS-15 browser results, and the suite counts, are in "Latest verification" above. That later pass does not turn the DOC or missing-permission cases into verified browser results.

Signed-in browser checks used the existing session. Client-side navigation kept the session. A full page load was not used.

Verified in the browser: monthly pool list, create, and detail; delete of a pool that has opening history shows "Monthly Pool quantity history must be retained" and the pool remains; spare booking list, create, and detail; reserve; confirm; link of a matching actual booking; mismatch rejection ("Container type and quantity must match the Allocation") with the allocation left unlinked; edit of a linked actual booking to a different quantity rejected with the saved quantity unchanged; cascade confirmation stays disabled until a reason and the acknowledgement are present; cascade execution cancels the actual booking, cancels the spare booking with that reason, releases the allocation, and restores available quantity. The link remains.

Not verified in the browser: the actual-booking create screen (the two bookings used for link and mismatch were created through the API while the browser stayed signed in); a separate click of Explicit Release (the release control was shown and stayed disabled until acknowledgement; cascade then released the same allocation); a signed-in DOC session (the existing DOC user's password was not reset, and no new user was created). API tests already cover DOC denial, explicit release, and actual-booking creation.

Voyage replacement versus reserve, confirm, release, link, edit, and cancellation is covered by `voyage-replacement.e2e-spec.ts`.

The design review is `32-phase-2-business-decision-review.md`. Its Option B recommendation and its Option C `GRANT DELETE` sentence are superseded by the approved decisions at the top of that note.
