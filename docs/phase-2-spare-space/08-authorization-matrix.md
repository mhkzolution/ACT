# Authorization matrix

**Status:** Confirmed actors mapped onto the existing permission keys. This Spare Space document does not add a permission key.
**Date:** 6 December 2026

Later matrix amendment, same date: Freight Booking cancellation, Booking history, Admin and CS DOC Task access, and inactive-Voyage Cut-off are recorded in `docs/requirements/customer-uat-business-decisions-2026-12-06.md` and in `docs/requirements/permission-matrix.md`. Those decisions do not change the Spare Space rows in this document. Section 3 records the Actual Booking actor closed on 8 December 2026. The FD-S18 sentence in `docs/requirements/permission-matrix.md` was aligned on 8 December 2026. No permission key or grant was changed.

## 1. Keys that already exist

| Action | Super Admin | Admin | CS | DOC | Key |
|--------|-------------|-------|----|-----|-----|
| View a Monthly Pool, its quantities, and transaction history | Manage | Manage | Manage | View | `spare_space.view` |
| Create a pool, change agreed quantity, create a Spare Booking, Reserve, Confirm | Manage | Manage | Manage | None | `spare_space.update` |
| Explicit Release | Manage | Manage | Manage | None | `spare_space.update` |
| Cancel a Spare Booking before Confirm | Manage | Manage | Manage | None | `spare_space.update` |
| Update Spare Space, as already seeded | Manage | Manage | Manage | None | `spare_space.update` |
| Replace a voyage's allocations | Manage, and only together with `spare_space.update` manage | Manage, and only together with `spare_space.update` manage | Manage, and only together with `spare_space.update` manage | None | `voyage.create_update` and `spare_space.update` |

Admin matches CS. DOC cannot create, update, reserve, confirm, release, or cancel. A DOC call to Explicit Release receives HTTP 403 and writes nothing. Explicit Release of a Reserved allocation and of a Confirmed allocation both use `spare_space.update`. Releasing a Confirmed allocation does not require Actual Booking cancellation and does not add a permission key. DOC can view transaction history because the 6 December confirmation includes DOC and `spare_space.view` is already DOC's read key.

No key is added. `spare_space.allocate`, `spare_space.release`, and a history key are not created. Voyage replacement does not add a key and does not change the permission matrix. It requires both existing manage grants. Either grant alone is not enough, including for Super Admin. DOC has neither manage grant for that command.

## 2. Formal matrix gap

`docs/requirements/permission-matrix.md` still says who may view Spare Space history is not in the matrix. **ยังไม่ระบุ** is neither allow nor deny. The 6 December confirmation now states that all four roles may view that history.

This design uses `spare_space.view` for that read. It does not edit the matrix. A later matrix amendment should record the cell so the document and the confirmation match. Until that amendment, implementers must not treat the blank cell as a denial of the confirmed viewers, and must not seed a new permission.

## 3. Actual Booking cancellation

**Status.** DECIDED / CLOSED on 8 December 2026 as FD-S17.

SUPER_ADMIN, ADMIN, and CS may cancel an Actual Booking. DOC may not. DOC keeps Actual Booking read access through `spare_space.view`. No new permission key is added. A reason stays mandatory. The transaction, audit, history, and idempotency behavior in `31-phase-2-final-implementation.md` stays. FD-S18 quantity reduction is specified in `33-fd-s18-business-rules-specification.md`. BR-01 to BR-22 are the approved rule set. FD-S18 business rules are CLOSED by user approval on 8 December 2026. This paragraph does not change the FD-S17 grants.

`booking.update` manage matches those three roles and denies DOC. `spare_space.update` manage matches the same four-role result. The implemented route requires both. Hiding the control is not the authorization. A DOC call returns 403.

FB-04 still covers Freight Booking cancellation only. FB-05 still says Freight Booking cancellation does not release Spare Space. The permission-matrix sentence that Booking แก้ไข does not decide Actual Booking cancellation was not edited.

## 4. Guard behavior

`PermissionGuard` allows only `manage`. A DOC history or pool read cannot use that guard alone. The existing `spare_space.view` behavior uses a view-level check that accepts `view` or `manage`, the same shape as the master view checks. No new permission key is created. This document does not change `PermissionGuard` and does not change `docs/requirements/permission-matrix.md`.

## 5. What authorization does not include

Export of history, an error-log role split, and any change to Booking, Cut-off, Destination, Carrier, Vessel, Voyage, or CRM keys.
