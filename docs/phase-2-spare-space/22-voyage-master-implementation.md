# Voyage Master V1 implementation

**Status:** IMPLEMENTED for the confirmed Voyage decisions. D4 remains **OPEN / PENDING USER DECISION**. Clearing ETD against a real Space Allocation is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**.
**Date:** 3 December 2026
**Decisions:** `21-voyage-master-decision-specification.md`

## Confirmed and implemented

- D1. Voyage Number is required, manually entered, trimmed, and stored in uppercase. It is 1 to 16 English letters or digits. It is unique within one Vessel across Active and Inactive rows. The same number may exist on another Vessel.
- D2. `voyage.view` is view for Super Admin, Admin, CS, and DOC. `voyage.create_update` is manage for Super Admin, Admin, and CS, and deny for DOC. It includes Voyage Number edits. `voyage_history.view` is view for Super Admin and Admin, and deny for CS and DOC. Changing Vessel is denied for every role. There is no delete key.
- D3. Every Voyage belongs to exactly one Vessel. A create request without a Vessel is rejected. An update that contains `vesselId` is rejected with HTTP 400 even when the value matches the current Vessel. Carrier is returned through Voyage, Vessel, and Carrier. Voyage does not store `carrier_id`. A new Voyage cannot use an Inactive Vessel or a Vessel whose Carrier is Inactive. Existing Voyages keep their Vessel when a parent becomes Inactive. Parent status changes do not change Voyage status.
- D5. Vessel inactivation preview and the locked inactivation response count Active and Inactive Voyages. History rows are not counted. A count of zero is a real count. Booking, Cut-off, and allocation counts are not returned.
- D6. There is no hard delete. Inactivation and reactivation require a reason. Inactivation uses one confirmation. Relationships and history stay. Reactivation does not change Vessel or Carrier status.
- D7. ETD is optional at creation, stored as a UTC timestamp, and displayed in Asia/Bangkok. An omitted ETD on update keeps the stored value. An explicit null clears it. Every ETD change requires a reason and writes history with the previous value, new value, actor, timestamp, and reason.

## Open

- D4, open question 8, and FD-S33 stay **OPEN / PENDING USER DECISION**. No Booking model and no Vessel Code snapshot were added.
- `SS-10`, `SS-12`, `SS-24`, and `SS-33` stay open. D3 does not decide a Spare Space voyage move. An ETD edit does not decide an allocation side effect.

## Database

Migration `20261203180000_voyage_master` creates `voyages` and append-only `voyage_field_changes`.

- `vessel_id` is required and references `vessels` with `ON DELETE RESTRICT`.
- The unique key is `(vessel_id, voyage_number)`.
- A check requires the stored number to be uppercase, 1 to 16 characters, and `^[A-Z0-9]+$`.
- The history triggers reject `UPDATE`, `DELETE`, and `TRUNCATE` for a normal session. The table owner and a PostgreSQL superuser can still bypass that protection. See `docs/architecture/master-history-database-security.md`.
- Permissions `027` through `029` are seeded in the same migration.

## API

Authenticated routes:

- `GET /api/v1/voyages`
- `GET /api/v1/voyages/:id`
- `POST /api/v1/voyages`
- `PATCH /api/v1/voyages/:id`
- `POST /api/v1/voyages/:id/inactivate`
- `POST /api/v1/voyages/:id/reactivate`
- `GET /api/v1/voyages/:id/history`

List search covers Voyage Number, Vessel Code, Vessel Name, Carrier Code, and Carrier Name. Filters are status and Vessel. Results are paginated. Each record includes the Vessel and the derived Carrier. A body that contains `carrierId` is rejected.

Voyage creation locks the Vessel row, rejects an Inactive Vessel, then locks the Carrier row and rejects an Inactive Carrier. Vessel inactivation locks the Vessel row and counts Voyages inside that transaction.

## ETD and Space Allocation

`SpaceAllocationLookup.hasSpaceAllocation` is the service boundary for the clear check. It currently returns false because no Space Allocation table exists. `etdClearRejection` returns `ETD cannot be cleared while a space allocation exists` when that lookup is true. The rejection branch is unit-tested. It is not enforced against database rows.

Status of the allocation check: **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**.

## Frontend

Routes are `/voyages`, `/voyages/new`, and `/voyages/[id]`.

The create screen offers Active Vessels whose Carrier is also Active. The detail screen still shows an Inactive parent. Vessel is shown as fixed after creation. ETD is entered and shown in Asia/Bangkok. Clearing ETD is a separate action. Edits and status changes require a reason. Inactivation uses one confirmation. History is shown only when `voyage_history.view` is view or manage.

Signed-in browser verification is **NOT VERIFIED**. The web session is in-memory and there is no login page.

## Not implemented

- Booking snapshots.
- Space Allocation rows and the database check that would reject clearing ETD.
- Booking, Cut-off, and allocation reference counts.
- Inactive Voyage selection rules for downstream modules that do not exist yet.
