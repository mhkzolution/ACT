# Customer UAT technical design

**Status:** Technical design for review, corrected after the design review. Not implementation approval.\
**Date:** 6 December 2026\
**Business decisions:** `docs/requirements/customer-uat-business-decisions-2026-12-06.md`\
**Permission source of truth:** `docs/requirements/permission-matrix.md`\
**This document does not add a permission key and does not change a permission grant.** OD-CO-01 and FD-S17 were closed on 8 December 2026. `docs/requirements/permission-matrix.md` was not edited.

Approved decisions, technical recommendations, and open decisions are separate. A recommendation is not a business rule. An open decision is not approved by being listed here.

## 1. What already exists

There is no Freight Booking table, Cut-off table, DOC Task table, or route. The permission keys already exist in `20261201160000_phase_1b1_permission_foundation`:

| Key | Permission id |
|-----|----------------|
| `booking.view` | `20000000-0000-4000-8000-000000000006` |
| `booking.update` | `20000000-0000-4000-8000-000000000007` |
| `cutoff.create` | `20000000-0000-4000-8000-000000000014` |
| `cutoff.update` | `20000000-0000-4000-8000-000000000015` |
| `cutoff.delete` | `20000000-0000-4000-8000-000000000016` |
| `doc_task.manage` | `20000000-0000-4000-8000-000000000017` |

Role ids are `…0001` SUPER_ADMIN, `…0002` ADMIN, `…0003` CS, and `…0004` DOC.

`doc_task.manage` is seeded `manage` for SUPER_ADMIN and DOC only. ADMIN and CS have no row. `apps/api/test/permission-foundation.e2e-spec.ts` asserts that omission. There is no `prisma/seed` script. Migrations are the only permission write. `AuthService.authenticateAccessToken` reloads role permissions from the database on every request. `GET /api/v1/auth/session` returns that map. A missing key is omitted. `allows` treats `missing` and `deny` as not allowed. `manage` satisfies a view check. `PermissionGuard` allows only `manage`.

History elsewhere is one append-only row per changed field, with a non-empty reason, actor, and timestamp. Triggers reject update and delete, and `act_runtime` lacks `UPDATE` and `DELETE` on those tables. Idempotent commands use `Idempotency-Key`, a SHA-256 fingerprint, and `idempotency_records`. The same key and fingerprint return the stored response. A different fingerprint returns 409 `Idempotency key was reused with a different request`. A failed command is not stored.

Voyage status is `active` or `inactive`. Contact belongs to one parent through `parent_type` and `parent_id`, and has separate `phone` and `mobile` columns. List responses use `{ items, page, limit, total }`. Errors use `{ statusCode, message }` and add `code` only for a technical conflict. Routes are `/api/v1/...`.

The existing `BookingUpdateGuard` in `apps/api/src/spare-space/monthly-pool.guards.ts` guards Actual Booking writes. Freight Booking needs its own guards. It must not call Spare Space commands.

## 2. Permission reconciliation

### 2.1 Gap

| Key | SUPER_ADMIN | ADMIN | CS | DOC | Matrix | Seed today |
|-----|-------------|-------|----|-----|--------|------------|
| `booking.view` | manage | manage | manage | view | Matches | Matches |
| `booking.update` | manage | manage | manage | deny | Matches. FB-04 uses this key for Freight Booking cancellation | Matches |
| `cutoff.create` | manage | manage | manage | manage | Matches | Matches |
| `cutoff.update` | manage | manage | manage | manage | Matches | Matches |
| `cutoff.delete` | manage | manage | manage | manage | Matches | Matches |
| `doc_task.manage` | manage | manage | manage | manage | FB-06 | ADMIN and CS rows are absent |

No other key changes. Destination, Spare Space, notification settings, and the historical Phase 1 seed file stay as they are.

### 2.2 Reconciliation

**Technical recommendation.** Add a new migration. Do not edit `20261201160000_phase_1b1_permission_foundation`. Do not insert a permission key.

The only grants this migration may add are:

| Role | Role id | Permission | Effect |
|------|---------|------------|--------|
| ADMIN | `10000000-0000-4000-8000-000000000002` | `doc_task.manage` (`…0017`) | `manage` |
| CS | `10000000-0000-4000-8000-000000000003` | `doc_task.manage` (`…0017`) | `manage` |

The migration first creates a tracking table. A row in that table means this migration inserted the grant. A pre-existing grant has no tracking row.

```sql
CREATE TABLE "doc_task_manage_reconciliation" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "migration_name" TEXT NOT NULL,
    "inserted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_task_manage_reconciliation_pkey" PRIMARY KEY ("role_id", "permission_id")
);
```

Then, in the same transaction, inspect both roles before any insert. If either row exists with an effect other than `manage`, raise an exception. The transaction rolls back. The unexpected effect stays, and neither role receives a grant or a tracking row.

If that check passes, then for each role:

1. No `role_permissions` row: insert `manage` and one tracking row with `migration_name = '20261206200000_doc_task_manage_admin_cs'`.
2. The row exists and `effect = 'manage'`: insert nothing and write no tracking row.

SUPER_ADMIN and DOC are not read or written. No other permission id is written. The tracking table is not a permission and is not read by a guard.

A second run finds the grants already `manage`. It inserts nothing. `ON CONFLICT DO NOTHING` on the tracking primary key covers a tracking row that is already present. Prisma records the migration name, so a normal deploy runs the file once. The conflict clause covers a manual re-run.

Suggested migration name: `20261206200000_doc_task_manage_admin_cs`. The name is a recommendation. This design does not create the file.

### 2.3 Before and after

`doc_task.manage` only:

| Role | Before | After |
|------|--------|-------|
| SUPER_ADMIN | manage | manage |
| ADMIN | missing | manage |
| CS | missing | manage |
| DOC | manage | manage |

`AuthService.authenticateAccessToken` reads `role_permissions` on every request. After the migration, `GET /api/v1/auth/session` as ADMIN and as CS must include `doc_task.manage: "manage"`. `GET /api/v1/permissions` must list those two effects as `manage`. SUPER_ADMIN and DOC stay `manage`. DOC `booking.update` stays `deny`.

The implementation that adds this migration updates `apps/api/test/permission-foundation.e2e-spec.ts`. The test `does not seed an unspecified cell as allow or deny` currently lists `["ADMIN", "doc_task.manage"]` and `["CS", "doc_task.manage"]`. Those two pairs are removed from that list. A new assertion expects `effectivePermission` `manage` for ADMIN and CS. The other pairs in that unspecified list stay unspecified. This design does not edit the test.

### 2.4 Rollback

Rollback is a later forward migration. It deletes a `role_permissions` row only when a tracking row names this migration, and only while that grant is still `manage`. It then deletes those tracking rows.

```sql
WITH removed AS (
    DELETE FROM "role_permissions" AS grant
    USING "doc_task_manage_reconciliation" AS owned
    WHERE grant."role_id" = owned."role_id"
      AND grant."permission_id" = owned."permission_id"
      AND grant."effect" = 'manage'
      AND owned."migration_name" = '20261206200000_doc_task_manage_admin_cs'
    RETURNING grant."role_id", grant."permission_id"
)
DELETE FROM "doc_task_manage_reconciliation" AS owned
USING removed
WHERE owned."role_id" = removed."role_id"
  AND owned."permission_id" = removed."permission_id";
```

A pre-existing `manage` grant has no tracking row, so it remains. SUPER_ADMIN and DOC have no tracking row. An unexpected effect is never given a tracking row because that migration did not commit. If a tracked grant is no longer `manage`, the delete matches no grant row, the tracking row stays, and the changed effect stays. The tracking delete runs only for grant rows this statement removed.

| Case | Before | After migration | After rollback |
|------|--------|-----------------|----------------|
| 1. Both absent | No ADMIN row. No CS row | Both `manage`. Two tracking rows | Both grants gone. No tracking rows |
| 2. ADMIN already `manage`. CS absent | ADMIN `manage`, no tracking. No CS row | ADMIN unchanged and still untracked. CS `manage` with one tracking row | ADMIN `manage` remains. CS grant and its tracking row are gone |
| 3. CS already `manage`. ADMIN absent | CS `manage`, no tracking. No ADMIN row | CS unchanged and still untracked. ADMIN `manage` with one tracking row | CS `manage` remains. ADMIN grant and its tracking row are gone |
| 4. Both already `manage` | Both `manage`, no tracking | No insert. No tracking rows | No delete. Both `manage` remain |
| 5. One unexpected effect | For example ADMIN `deny`, CS absent | Migration fails and rolls back. ADMIN stays `deny`. CS stays absent. No tracking row | Nothing to roll back |
| 6. Rerun after 1, 2, 3, or 4 | The committed state of that case | No new grant. No second tracking row | Same rollback result as the first run of that case |
| 7. Rollback of each success | — | Cases 1 through 4 and their rerun | The After rollback column above. Case 5 has no committed migration |

Session check after case 1: ADMIN and CS `GET /api/v1/auth/session` include `doc_task.manage: "manage"`. After that rollback, both maps omit the key. After case 2 rollback, ADMIN still has `manage` and CS omits it.

### 2.5 Authorization boundaries

| Action | Key | Level | Inactive Voyage |
|--------|-----|-------|-----------------|
| List or read a Freight Booking, including its history | `booking.view` | view | Not a Voyage-status rule |
| Create, update, or cancel a Freight Booking | `booking.update` | manage | Not a Voyage-status rule |
| List or update a DOC Task | `doc_task.manage` | manage | Not a Voyage-status rule |
| List Cut-off records | None. Role check below | CO-03 read | Allowed on an active or inactive Voyage |
| Read one Cut-off | None. Role check below | CO-03 read | Allowed on an active or inactive Voyage |
| Create a Cut-off | `cutoff.create` | manage | 409 `Voyage is inactive` |
| Update a Cut-off | `cutoff.update` | manage | 409 `Voyage is inactive` |
| Delete a Cut-off | `cutoff.delete` | manage | 409 `Voyage is inactive` |
| Read Cut-off history | None. Same four-role read check as list and detail | CO-03 read | Allowed on an active or inactive Voyage. OD-CO-01, 8 December 2026 |

`doc_task.manage` is not consulted by a Freight Booking guard. `booking.update` is not consulted by a DOC Task guard. `cutoff.create` does not grant update, delete, or read. `cutoff.*` is not a Destination permission.

CO-03 is the read rule: SUPER_ADMIN, ADMIN, CS, and DOC may view existing Cut-off records, including on an inactive Voyage. The same rule denies create, update, and delete on an inactive Voyage for every role. Write authorization stays on the three existing keys and is checked only by the write guards.

**Technical mechanism, not a new permission.** List and detail use a read guard that runs after `AccessTokenGuard`. The session user already carries `user.role` from `publicUser`. The guard allows the request only when that code is `SUPER_ADMIN`, `ADMIN`, `CS`, or `DOC`. It does not read `request.auth.permissions`. It does not call `allows`. It does not use `PermissionGuard`, because that guard allows only `manage` and would bind the read to a write key. No `cutoff.view` key is added. The permission seed and `effectivePermission` are unchanged.

This fits the current architecture because CO-03 names the four existing roles rather than a permission key, and Phase 1 says a key authorizes only its own verb. The role check covers Cut-off list, detail, and, from OD-CO-01, Cut-off history. It is not used for Freight Booking, DOC Tasks, or Destination. An unauthenticated call remains 401. An authenticated caller whose role code is outside those four receives 403. No such role exists today. A later role does not receive this read until CO-03 is changed.

OD-CO-02 is not an open business question. The earlier deferral of the GET routes contradicted CO-03 and is withdrawn. OD-CO-01 is DECIDED / CLOSED. SUPER_ADMIN, ADMIN, CS, and DOC may read Cut-off history. The write keys do not grant that read, and the read does not grant create, update, or delete.

DOC with `booking.view` and without `booking.update` receives 403 on create, update, and cancel. DOC with `doc_task.manage` can still update a task.

## 3. Freight Booking domain

Resource name is `freight-bookings`, so the routes stay distinct from `spare-bookings` and `actual-bookings`.

### 3.1 `freight_bookings`

| Column | Type | Null | Notes |
|--------|------|------|-------|
| `id` | uuid | no | `gen_random_uuid()` |
| `booking_number` | text | yes | Trimmed manual AFDS number. Empty becomes null |
| `status` | enum `draft`, `cancelled` | no | FB-01. Default `draft` |
| `customer_id` | uuid | no | FK `customers`, `ON DELETE RESTRICT` |
| `shipper_id` | uuid | yes | FK `shippers`, `ON DELETE RESTRICT` |
| `consignee_id` | uuid | yes | FK `consignees`, `ON DELETE RESTRICT` |
| `voyage_id` | uuid | no | FK `voyages`, `ON DELETE RESTRICT` |
| `customer_contact_id` | uuid | yes | Live FK `contacts` |
| `shipper_contact_id` | uuid | yes | Live FK `contacts` |
| `consignee_contact_id` | uuid | yes | Live FK `contacts` |
| `customer_contact_name` | text | yes | Snapshot. FB-02 |
| `customer_contact_email` | text | yes | Snapshot |
| `customer_contact_phone` | text | yes | Snapshot of `contacts.phone` |
| `shipper_contact_name` | text | yes | Snapshot |
| `shipper_contact_email` | text | yes | Snapshot |
| `shipper_contact_phone` | text | yes | Snapshot of `contacts.phone` |
| `consignee_contact_name` | text | yes | Snapshot |
| `consignee_contact_email` | text | yes | Snapshot |
| `consignee_contact_phone` | text | yes | Snapshot of `contacts.phone` |
| `version` | integer | no | Default 1. Check `version >= 1` |
| `cancel_reason` | text | yes | Required only when cancelled |
| `cancelled_at` | timestamptz | yes | Server time |
| `cancelled_by_user_id` | uuid | yes | FK `users` |
| `created_at`, `updated_at` | timestamptz | no | |
| `created_by_user_id` | uuid | no | FK `users` |

Checks:

- `status = cancelled` requires reason, actor, and timestamp. `status = draft` requires all three to be null.
- A contact id and its three snapshot columns are all null or all present together. The snapshot is copied from the contact row inside the transaction. `phone` is `contacts.phone`. `contacts.mobile` is not copied.
- Customer contact parent is `customer` and `parent_id = customer_id`. Shipper and consignee contacts follow the same rule. A contact without its parent is 400 `Contact does not belong to the selected master`.
- There is no Vessel Code column. That snapshot is OD-VS-01.
- There is no ETD column and no space column. Those words in §6.8 have no field definition. That is OD-FB-01.

Indexes: `customer_id`, `shipper_id`, `consignee_id`, `voyage_id`, each contact id, `status`, `created_by_user_id`.

```sql
CREATE UNIQUE INDEX "freight_bookings_active_booking_number_key"
ON "freight_bookings" ("booking_number")
WHERE "status" <> 'cancelled' AND "booking_number" IS NOT NULL;
```

### 3.1.1 Booking Number

Requirements §6.8 says a Draft can be saved without a Booking Number. FB-03 does not make the number mandatory. The column stays nullable. An omitted or blank value is stored as null. This is the approved optional rule, not a new requirement that the number is required.

The partial index includes a row only when `status <> 'cancelled'` and `booking_number` is not null. PostgreSQL unique indexes treat null as distinct, so more than one Draft may have a null number. Two non-cancelled rows cannot store the same non-null number. A cancelled row is outside the index, so its number can be stored again on a new insert. That insert is a new `id`. No update of the cancelled row clears `cancelled` or reuses the row.

The insert of the booking, the three tasks, and the history is one transaction. Two concurrent creates with the same number both pass an application read, then one commit wins the index. The loser receives unique violation `23505`, the transaction rolls back, and the API returns 409 `Booking number is already in use`. No task or history row remains for the loser. A create that omits the number does not take a lock on other null numbers.

### 3.2 `doc_tasks`

Created only with the booking. There is no separate create endpoint.

| Column | Type | Null | Notes |
|--------|------|------|-------|
| `id` | uuid | no | |
| `freight_booking_id` | uuid | no | FK restrict |
| `task_type` | enum `si`, `vgm`, `bl` | no | SI, VGM, B/L |
| `status` | enum `pending`, `completed`, `cancelled` | no | Default `pending`. `cancelled` is written only by booking cancellation |
| `completed_on` | date | yes | §6.9 evidence |
| `document_number` | text | yes | |
| `remarks` | text | yes | |
| `completed_at` | timestamptz | yes | Server time |
| `completed_by_user_id` | uuid | yes | FK `users` |
| `version` | integer | no | Default 1 |

Unique `(freight_booking_id, task_type)` enforces the one-of-each creation rule. File bytes are not a column. Attachment storage is OD-DT-01. Which evidence fields are mandatory is OD-DT-02. Until that decision, the API accepts the evidence fields and does not add a required-field rule. The server sets `completed_by_user_id` and `completed_at` when the status becomes `completed`.

### 3.3 History

`freight_booking_field_changes` and `doc_task_field_changes` follow `customer_field_changes`: `id`, parent id, `field_name`, `previous_value`, `new_value`, `actor_user_id`, `reason`, `created_at`. Reason is non-empty. Triggers and privilege revocation make them append-only.

Booking history has no `source` column. FB-07 does not define one. Task history is not booking history.

Create writes one row per stored field. The application sets the reason to `Created`. The client cannot send that reason. Update and cancel use the client's reason. A task change writes task history only.

### 3.4 Create transaction

```mermaid
sequenceDiagram
  participant API
  participant DB
  API->>DB: BEGIN
  API->>DB: Insert freight_bookings
  API->>DB: Insert SI, VGM, and B/L
  API->>DB: Insert booking history
  API->>DB: Insert task history
  API->>DB: COMMIT
```

One database transaction. Any failure rolls back the booking, the tasks, and the history. A stored booking cannot have fewer than three tasks. The transaction does not read or write Spare Space tables.

Idempotency operation `freight_booking_create`. Header `Idempotency-Key` is required, length 1 to 255. The fingerprint covers the request body and the user id. This is the existing technical contract, not a new business rule.

### 3.5 Update

`PATCH /api/v1/freight-bookings/:id` changes only a Draft. Body includes `version` and `reason`, plus any of the live foreign keys and `bookingNumber`. Status is not a field. A cancelled booking returns 409 `Booking is cancelled`. A stale version returns 409 `Version conflict`.

Changing a parent clears that parent's contact and snapshot in the same transaction when the contact no longer matches, and writes history for the cleared fields. Replacing a contact copies the snapshot again. A later edit of Contact Master does not update the snapshot.

### 3.6 Cancel

`POST /api/v1/freight-bookings/:id/cancel` with `Idempotency-Key`, `{ "reason", "version" }`. Permission `booking.update` at manage.

The transaction locks the booking row, checks the version, sets `cancelled`, stores reason, actor, and timestamp, and writes booking history. It increments `version`. It does not update `allocations`, `spare_bookings`, `actual_bookings`, or monthly pools. FB-05 is that boundary. FB-06 still means a task patch does not change booking status.

Requirements §6.8 and §6.9 already say that cancelling a Booking sets every DOC Task to Cancelled and keeps the history. Those sentences are the source. FB-01 through FB-07 do not create a second task-cancellation rule, and they do not remove those sentences. The same transaction therefore sets each task to `cancelled` and writes task history. A task request cannot send `cancelled`. Only this booking-cancel transaction writes that task status.

A second cancel with the same key and fingerprint returns the stored response. A second cancel with a new key returns 409 `Booking is already cancelled` and is not stored. A cancel that loses the version check returns 409 `Version conflict`.

### 3.7 API

| Method | Path | Permission | Success |
|--------|------|------------|---------|
| GET | `/api/v1/freight-bookings` | `booking.view` view | 200 list |
| POST | `/api/v1/freight-bookings` | `booking.update` manage | 201 |
| GET | `/api/v1/freight-bookings/:id` | `booking.view` view | 200 |
| PATCH | `/api/v1/freight-bookings/:id` | `booking.update` manage | 200 |
| POST | `/api/v1/freight-bookings/:id/cancel` | `booking.update` manage | 200 |
| GET | `/api/v1/freight-bookings/:id/history` | `booking.view` view | 200 |
| GET | `/api/v1/freight-bookings/:id/tasks` | `doc_task.manage` manage | 200 |
| GET | `/api/v1/doc-tasks/:id` | `doc_task.manage` manage | 200 |
| PATCH | `/api/v1/doc-tasks/:id` | `doc_task.manage` manage | 200 |

List query: `q`, `status` of `draft` or `cancelled`, `page` default 1, `limit` default 20 and maximum 100. `q` matches booking number, customer code, or customer company name. Invalid query is 400 `Invalid request`. Unknown id is 404 `Freight Booking not found`.

Create body:

```json
{
  "customerId": "uuid",
  "voyageId": "uuid",
  "bookingNumber": "AFDS-100",
  "shipperId": null,
  "consigneeId": null,
  "customerContactId": null,
  "shipperContactId": null,
  "consigneeContactId": null
}
```

`customerId` and `voyageId` are required. The other ids are optional on a Draft. There is no status field and no transition out of Draft.

Create response `201`:

```json
{
  "id": "uuid",
  "bookingNumber": "AFDS-100",
  "status": "draft",
  "version": 1,
  "customerId": "uuid",
  "voyageId": "uuid",
  "shipperId": null,
  "consigneeId": null,
  "customerContactId": null,
  "customerContactName": null,
  "customerContactEmail": null,
  "customerContactPhone": null,
  "tasks": [
    { "id": "uuid", "taskType": "si", "status": "pending", "version": 1 },
    { "id": "uuid", "taskType": "vgm", "status": "pending", "version": 1 },
    { "id": "uuid", "taskType": "bl", "status": "pending", "version": 1 }
  ]
}
```

The shipper and consignee snapshot fields use the same shape. Detail returns the live ids and the snapshot fields together.

Cancel body `{ "reason": "Customer withdrew", "version": 1 }`. Response is the cancelled booking. `cancelReason`, `cancelledAt`, and `cancelledByUserId` are set. Booking status changes only to `cancelled`. The tasks in that response are `cancelled` because §6.8 and §6.9 say so.

Task patch body:

```json
{
  "version": 1,
  "reason": "SI received",
  "status": "completed",
  "completedOn": "2026-12-06",
  "documentNumber": "SI-100",
  "remarks": null
}
```

`status` may be `pending` or `completed`. `cancelled` in the body is 400 `Invalid request`. Returning from `completed` to `pending` requires `reason`, which the body already requires for every task change. The booking row is not locked for update and its status is not written. If the booking is already cancelled, the task patch returns 409 `Booking is cancelled`.

History response:

```json
{
  "items": [
    {
      "id": "uuid",
      "fieldName": "status",
      "previousValue": "draft",
      "newValue": "cancelled",
      "reason": "Customer withdrew",
      "actorUserId": "uuid",
      "createdAt": "2026-12-06T14:00:00.000Z"
    }
  ]
}
```

Common errors: 401 `Unauthorized`, 403 `Forbidden`, 400 `Invalid request`, 404 as named above, 409 `Version conflict`, 409 `Booking number is already in use`, 409 `Booking is cancelled`, 409 `Booking is already cancelled`, 409 `Idempotency key was reused with a different request`.

## 4. Cut-off domain

### 4.1 `voyage_cutoffs`

| Column | Type | Null | Notes |
|--------|------|------|-------|
| `id` | uuid | no | |
| `voyage_id` | uuid | no | FK `voyages`, restrict |
| `cutoff_type` | enum `cy`, `si_esi`, `vgm` | no | CY, SI/eSI, VGM |
| `cutoff_at` | timestamptz | no | Stored in UTC. The UI shows Asia/Bangkok |
| `version` | integer | no | Default 1 |
| `deleted_at` | timestamptz | yes | Technical retention for history |
| `created_at`, `updated_at` | timestamptz | no | |
| `created_by_user_id` | uuid | no | |

There is no unique constraint on `(voyage_id, cutoff_type)`. A non-unique index on `(voyage_id, cutoff_type)` supports the list. A Voyage is not deleted, so the FK is restrict.

**Technical recommendation, not an approved business status.** Delete sets `deleted_at` and leaves the row so history keeps a parent. A physical delete would remove the parent or leave history without one. `deleted_at` is not a Cut-off type and is not returned as a status.

Normal list and detail omit a row whose `deleted_at` is set. Detail of that id is 404 `Cut-off not found`. History rows stay in `voyage_cutoff_field_changes`. `GET /api/v1/cut-offs/:id/history` is the approved read, including after soft delete. It uses the same four-role read guard as list and detail and does not clear `deleted_at`. `GET /api/v1/voyages/:voyageId/cut-offs/deleted` returns only `id`, `cutoffType`, `cutoffAt`, and `deletedAt` for deleted rows, ordered by `deleted_at` then `id`. The voyage screen shows those rows in a separate Deleted cut-offs section with the history panel and no restore or mutation control. The history rows themselves stay in the table.

A second delete, with a new idempotency key, locks the cutoff row, sees `deleted_at`, and returns 409 `Cut-off is already deleted`. It does not write another history row. The same key and fingerprint replay the first success. Two concurrent deletes lock the cutoff row with `FOR UPDATE` after the Voyage lock. One sets `deleted_at` and writes history. The other waits, then returns 409. Both outcomes commit or roll back with their own history. A failed delete leaves `deleted_at` null and adds no history row.

### 4.2 `voyage_cutoff_field_changes`

Columns: `id`, `voyage_cutoff_id`, `field_name`, `previous_value`, `new_value`, `reason`, `actor_user_id`, `source`, `created_at`.

`source` is enum `manual` or `system`. The API spells the approved values `MANUAL` and `SYSTEM`. The client has no source field. Create, update, and delete from these routes set `manual`. No route in this design writes `system`, because CO-04 removes the jobs that would have written it.

One row per changed field. Each row stores the previous value, the new value, the reason, the actor, the timestamp, and the source. Create, update, and delete from these routes set source `manual`, which the API calls `MANUAL`. The client cannot send source. A body that includes source is 400 `Invalid request`. No route writes `system` (`SYSTEM`). CO-04 leaves that value without a writer.

| Mutation | Previous value | New value |
|----------|----------------|-----------|
| Create | `null` for each stored field | The inserted value |
| Update | The locked row's current value, and only for a field that changes | The submitted value |
| Delete | The locked row's current value for each remaining field, and `null` for `deleted_at` | `null` for the cleared fields, and the timestamp for `deleted_at` |

The cutoff change and its history rows are one transaction. A rollback leaves the previous cutoff row and no new history. Triggers and revoked privileges reject update and delete of history. OD-CO-01 allows SUPER_ADMIN, ADMIN, CS, and DOC to read the rows. The read is not a write permission.

### 4.3 Inactive Voyage

`VoyagesService.changeStatus` already locks the Voyage with `SELECT ... FROM voyages WHERE id = $1 FOR UPDATE` inside `lockVoyage` before it writes `status`. That path does not need a code change for the lock itself.

A Cut-off create, update, or delete uses the same statement on the same `voyages` row, in the same transaction, before it reads `status` and before it locks or writes the cutoff row. `inactive` returns 409 `Voyage is inactive` and writes no cutoff row and no history. The UI also hides the buttons. Hiding is not the control.

The two transactions serialize on that row lock. If inactivation commits first, the cutoff command sees `inactive` and returns 409. If the cutoff command locks first, it finishes against the active row, and inactivation waits. A plain `SELECT` without `FOR UPDATE` is not sufficient. List, detail, and history do not take this lock and do not reject an inactive Voyage. CO-03 and OD-CO-01 require that view.

### 4.4 API

| Method | Path | Permission | Success |
|--------|------|------------|---------|
| GET | `/api/v1/voyages/:voyageId/cut-offs` | CO-03 role check. Not a write key | 200 |
| GET | `/api/v1/voyages/:voyageId/cut-offs/deleted` | OD-CO-01. Same four-role read check. Not a write key | 200 |
| POST | `/api/v1/voyages/:voyageId/cut-offs` | `cutoff.create` manage | 201 |
| GET | `/api/v1/cut-offs/:id` | CO-03 role check. Not a write key | 200 |
| GET | `/api/v1/cut-offs/:id/history` | OD-CO-01. Same four-role read check. Not a write key | 200 |
| PATCH | `/api/v1/cut-offs/:id` | `cutoff.update` manage | 200 |
| POST | `/api/v1/cut-offs/:id/delete` | `cutoff.delete` manage | 200 |

`POST .../delete` is the technical form of delete because the approved rule requires a reason. A body-less HTTP DELETE cannot carry it. Idempotency operation names are `cutoff_create`, `cutoff_update`, and `cutoff_delete`.

Create body:

```json
{ "cutoffType": "cy", "cutoffAt": "2026-12-20T10:00:00.000Z", "reason": "Carrier notice" }
```

Response `201`:

```json
{
  "id": "uuid",
  "voyageId": "uuid",
  "cutoffType": "cy",
  "cutoffAt": "2026-12-20T10:00:00.000Z",
  "version": 1
}
```

A second CY on the same Voyage is another `201` and another `id`. Update body is `{ "cutoffType", "cutoffAt", "reason", "version" }`. Delete body is `{ "reason", "version" }`. Deleted detail returns 404 `Cut-off not found`. Unknown Voyage returns 404 `Voyage not found`.

History storage is in this design. `GET /api/v1/cut-offs/:id/history` returns the append-only rows for that Cut-off to SUPER_ADMIN, ADMIN, CS, and DOC. The response includes the previous value, the new value, the reason, the actor, the timestamp, and the source. The UI shows that history to the same four roles and does not show a sent notification.

No notification table, job, email, or LINE call is in this design.

## 5. Frontend

Follow the current destination list and the current voyage screen: cards, badges, bordered inputs, `max-w-5xl`, English labels, and `{ items, page, limit, total }`. Add links from the existing home list. This design does not add a new visual system.

| Route | Responsibility |
|-------|----------------|
| `/freight-bookings` | Search, status filter, pager, empty, loading, and error text |
| `/freight-bookings/new` | Draft form. Customer and Voyage required. Parties and contacts optional |
| `/freight-bookings/[id]` | Detail, edit for `booking.update`, history, tasks, cancel |
| Existing voyage detail | Cut-off list and Cut-off history for all four roles. Create, edit, and delete only on an active Voyage |

Contact choices come from the existing contact list filtered by `parentType` and `parentId`. The detail shows the snapshot values stored on the booking, not a fresh read of the contact, next to the live master link.

Cancel opens a confirmation and requires a reason before `POST .../cancel`. The button is rendered only when the session has `booking.update` at manage and the status is `draft`. DOC still sees the detail and the history.

Task controls render only when the session has `doc_task.manage` and the booking is `draft`. Completing a task does not show a booking-status change. There is no file-upload control while OD-DT-01 is open.

Cut-off rows of the same type are separate rows. The active list and the history panel are shown to all four roles on an active or inactive Voyage. Deleted Cut-offs appear only in the Deleted cut-offs section, with history and no restore control. Create and edit require reason and a UTC instant. The screen formats that instant in Asia/Bangkok. Mutation controls are absent when the Voyage is inactive. A 409 `Voyage is inactive` is shown if inactivation wins the lock. The history panel stays visible on an inactive Voyage. There is no reminder control and no "notification sent" text.

Session permissions hide the controls. The API remains the security boundary. A direct URL to the form still loads and then shows the existing denial sentence when the key is absent.

Desktop width is the UAT check. The forms use the same stacked layout the contact screens already use when the window is narrow.

## 6. Test strategy

Tests run against the isolated test database, as the current API suite does. Each case creates its own masters and deletes nothing that the suite does not already own. Browser coverage is separate and is not claimed by an API test.

| Case | Layer | Expected |
|------|-------|----------|
| Draft without a number | Integration | 201 with `bookingNumber` null. A second null Draft is also 201 |
| Two drafts, one number | Integration | Second response 409. One row |
| Same number after cancel | Integration | New id. Cancelled row remains and is not reopened |
| Concurrent creates | Integration | One 201 and one 409. The loser has no task rows |
| Snapshot copy | Integration | Name, email, and `phone` match the contact. A later contact edit does not change them. A mismatched parent is 400 |
| Three tasks | Integration | Create returns SI, VGM, and B/L. A forced task insert failure leaves no booking |
| Cancel | Integration | Reason, actor, timestamp, and booking history. Tasks become `cancelled` because §6.8 and §6.9 say so. No allocation row changes |
| Cancel twice | Integration | Same key replays. A new key is 409 and does not write again |
| History mutation | Integration | UPDATE and DELETE on history fail |
| DOC booking write | Integration | 403 on create, update, and cancel. GET and history succeed |
| Spare Space untouched | Integration | Allocation count and status are unchanged by booking cancel |
| DOC task roles | Integration | Before the migration, ADMIN and CS omit `doc_task.manage`. After it, both are `manage`. A second run does not add rows. An existing non-manage effect fails the migration and is left unchanged |
| Task patch | Integration | Booking status and version stay put. `doc_task.manage` does not make `booking.update` succeed |
| Two cut-offs, one type | Integration | Both stored. No unique violation |
| Active Voyage mutations | Integration | Create, update, and delete for all four roles, each on its own key |
| Inactive Voyage | Integration | All four roles can list and read the record. Create, update, and delete return 409. A status change that commits first leaves no cutoff history |
| Cut-off read guard | Integration | List, detail, and history do not require `cutoff.create`, `cutoff.update`, or `cutoff.delete`. An unauthenticated call is 401. All four roles receive the history. A role outside those four receives 403 |
| Cut-off delete twice | Integration | Same key replays. A new key is 409 and does not append history |
| Source | Integration | Stored source is `manual` when the body omits it and 400 when the body includes it |
| History failure | Integration | A failed cutoff update leaves the previous row and no new history |
| Cut-off history GET | Integration | `GET /api/v1/cut-offs/:id/history` succeeds for all four roles on an active Voyage and on an inactive Voyage. It does not make create, update, or delete succeed on an inactive Voyage |
| Unrelated grants | Integration | Destination, Spare Space, and notification rows are unchanged. No new permission key |

The current permission-foundation assertion that ADMIN and CS omit `doc_task.manage` is updated only in the implementation that adds the migration. This design does not edit that test.

## 7. Closed on 8 December 2026

| ID | Decision | API | UI |
|----|----------|-----|----|
| OD-CO-01 | SUPER_ADMIN, ADMIN, CS, and DOC may read Cut-off history. No new key. Write grants are unchanged. Inactive-Voyage mutations stay denied | `GET /api/v1/cut-offs/:id/history` uses the four-role read guard | History panel on the Voyage Cut-off section for all four roles, including an inactive Voyage. Mutation controls stay hidden when the Voyage is inactive |
| FD-S17 | SUPER_ADMIN, ADMIN, and CS may cancel an Actual Booking. DOC may not. Reason stays required. FD-S18 business rules are CLOSED on 8 December 2026. This row does not change FD-S17 | `POST /api/v1/actual-bookings/:id/cancel` requires `booking.update` manage and `spare_space.update` manage. DOC read stays `spare_space.view` | The cancel control is shown only when both manage grants are present. A direct DOC call is 403 |

## 8. Open decisions

| ID | Facts | Options | Impact | Recommendation | Approval |
|----|-------|---------|--------|----------------|----------|
| OD-VS-01 | FB-02 does not approve a Vessel Code Snapshot. Open question 8 and FD-S33 stay open | Snapshot the code, or keep only `voyage_id` | No column in this design | Keep only the live Voyage id | Required before any snapshot column |
| OD-FB-01 | §6.8 says ETD and space can be added later. No field list is approved | Add columns later, or leave them off the Draft | No columns | Leave them off | Required before a column |
| OD-DT-01 | §6.9 lists an optional file attachment. No file store exists | Defer the file, or approve storage | No upload control and no file column | Defer the file | Required before upload |
| OD-DT-02 | §6.9 lists completion evidence and does not say which fields are mandatory | Require a subset, or accept all as optional | The API accepts the fields and adds no required-field rule | Do not add a required-field rule yet | Required before a required field |
| OD-FB-03 | FB-01 leaves every transition out of Draft unapproved. Open questions 4 and 5 | A later state machine | No transition endpoint | Do not add a status | Required before a status or a transition |

### 8.1 OD-FB-02 Inactive selection

No subject below is decided. The master Active/Inactive rules stay as they are. Freight Booking create and update do not add a status check, and they do not treat a missing check as approval to use an inactive record. The UI does not add a booking-specific inactive filter.

| Subject | Approved rule | Unknown | API impact | UI impact | Approval |
|---------|---------------|---------|------------|-----------|----------|
| Inactive Customer | A Customer has Active/Inactive. A Draft requires a Customer id. No sentence says the Customer must be active | Whether an inactive Customer id may be stored | No status check is added | The existing Customer list is not given a new booking filter | Required before a reject or an allow |
| Inactive Shipper | A Shipper has Active/Inactive. Shipper is optional on a Draft | Whether an inactive Shipper id may be stored | No status check is added | No new filter | Required before a reject or an allow |
| Inactive Consignee | A Consignee has Active/Inactive. Consignee is optional on a Draft | Whether an inactive Consignee id may be stored | No status check is added | No new filter | Required before a reject or an allow |
| Inactive Contact | A Contact has Active/Inactive and belongs to one master. A selected contact must match that master | Whether an inactive Contact id may be stored | Parent match stays. No status check is added | No new filter | Required before a reject or an allow |
| Inactive Vessel | A Vessel has Active/Inactive. A Freight Booking stores `voyage_id` and does not store `vessel_id` | Whether a Voyage whose Vessel is inactive may be stored | No Vessel status check is added | No Vessel picker is added to the booking form | Required before a reject or an allow |
| Inactive Voyage | A Voyage has Active/Inactive. A Draft requires a Voyage id. CO-03 limits Cut-off mutations and does not limit Booking selection | Whether an inactive Voyage id may be stored on a Booking | No Voyage status check is added on Booking create or update | The Voyage control is not given a new active-only rule | Required before a reject or an allow |

### 8.2 Approved Spare Space decisions

These are approved. The meaning is the approved rule recorded in `docs/phase-2-spare-space/31-phase-2-final-implementation.md`. This design does not rewrite them and does not list them as open.

| ID | Approved rule |
|----|----------------|
| SS-11 | Reserve requires the voyage carrier to match the pool carrier |
| SS-12 | An ETD change does not release or change allocation quantity or status |
| SS-14 | Agreed quantity cannot fall below reserved plus confirmed |
| SS-20 | No as-of balance |
| SS-24 | ETD comes from Voyage Master |
| SS-27 | No Monthly Pool active or inactive status |
| SS-31 | English UI, no language switcher |

SS-10 and SS-15 stay closed and implemented. FD-S17, the Actual Booking cancellation actor, is DECIDED / CLOSED. A transition out of Draft stays open. FD-S18 partial cancellation business rules are CLOSED on 8 December 2026. They are not these seven rules.

## 9. Conflicts left in place

- Requirements §6.8 still says cancellation returns space immediately. FB-05 qualifies that sentence for Spare Space. This design follows FB-05 and does not delete the older sentence.
- Requirements §6.10 still describes notifications and reminders. CO-04 defers them. This design does not add that behavior.
- The Phase 1 seed and its audit table still omit ADMIN and CS `doc_task.manage`. The matrix is the current grant. Section 2 is the reconciliation. The seed file is not rewritten.
- Earlier Spare Space register sentences that still call SS-11, SS-12, SS-14, SS-20, SS-24, SS-27, or SS-31 open are the earlier question text. Section 7.1 is the current status for this design. The question wording is not deleted.
- `docs/phase-2-spare-space/08-authorization-matrix.md` records FD-S17. FB-04 still applies to Freight Booking only. The Actual Booking route requires both `booking.update` manage and `spare_space.update` manage. DOC remains denied. No new key is added.

## 10. Implementation readiness checklist

- [ ] Reviewer accepts the technical recommendations: partial unique index, snapshot columns, `freight-bookings` routes, application reason `Created`, `deleted_at` without a new status, and `POST .../delete`.
- [ ] Reviewer accepts that Cut-off list, detail, and history use the four-role check, not a write key and not a new key, and that inactive-Voyage mutations stay denied.
- [ ] Reviewer accepts that OD-VS-01, OD-FB-01, the six OD-FB-02 subjects, OD-DT-01, OD-DT-02, and OD-FB-03 stay out of the first implementation.
- [ ] Reconciliation migration is a new file and does not edit the Phase 1 seed.
- [ ] No new permission key, and no change to Destination, Spare Space, or notification grants.
- [ ] Freight Booking cancellation has no Spare Space statement.
- [ ] No notification job or "sent" state.

This checklist is the review gate. It is not permission to implement.

## 11. Customer UAT execution, 8 December 2026

This section records the Customer UAT run for Cut-off History and Actual Booking cancellation. It closes only those two UAT test scopes. It does not authorize deployment or release. Automated test counts stay as reported in `docs/phase-2-spare-space/31-phase-2-final-implementation.md`. No product failure was identified in this run. This is not full browser coverage.

The run used UAT Web `http://localhost:3003`, UAT API `http://localhost:3002`, database `act_uat`, and Redis DB 1. Development Web port 3000, Development API port 3001, and the development database were not used.

| Scope | UAT result |
|-------|------------|
| Cut-off History, including active, inactive, and soft-deleted Cut-offs | PASS WITH CONDITIONS |
| Actual Booking cancellation, FD-S17 | PASS WITH CONDITIONS |
| Combined Customer UAT result | PASS WITH CONDITIONS |

FD-S18 business rules are CLOSED by user approval on 8 December 2026. This section does not start an FD-S18 technical design. Unrelated Phase 2 requirements and workstreams stay as they were.

### 11.1 Cut-off History

**UAT status: PASS WITH CONDITIONS.**

Browser PASS:

- Active Cut-off History was verified in the browser.
- SUPER_ADMIN, ADMIN, CS, and DOC can view History.
- History fields and ordering match the persisted records. The columns are Field, Previous, New, Reason, Actor, When, and Source. Order is oldest to newest. Rows with the same timestamp follow record id. Source displays the stored value `manual`.
- Asia/Bangkok date/time formatting was verified. The When column uses Asia/Bangkok. The changed value keeps the stored instant.
- The soft-deleted Cut-off disappears from the active list.
- The deleted Cut-off appears in the Deleted cut-offs section.
- Deleted History remains accessible after navigation and reload.
- The deleted record has no Restore, Edit, or Delete control.
- The deleted timestamp remains unchanged.
- All four roles can access `GET /api/v1/voyages/:voyageId/cut-offs/deleted`. `GET /api/v1/cut-offs/:id/history` returned the same persisted rows for all four roles.

PASS WITH CONDITIONS. These items are not Browser PASS:

- The inactive Voyage screen was opened by SUPER_ADMIN and DOC.
- ADMIN and CS inactive-voyage UI coverage was not completed.
- Inactive Voyage mutation denial was API-verified for all four roles. `POST /api/v1/voyages/:voyageId/cut-offs` on `UATINACTIVE` returned 409 `Voyage is inactive`, and that Voyage still has no Cut-off row.
- `UATINACTIVE` had no Cut-off record, so there was no History row to inspect.
- UI request failure and Retry were not simulated.

### 11.2 Actual Booking cancellation

**UAT status: PASS WITH CONDITIONS.**

Browser PASS:

- SUPER_ADMIN cancellation succeeded for `54901c28-642e-4244-a933-17379cd74b7a`. Reason: `UAT browser SA cancel`. Actor: `uat-super-admin@example.com`. Time: 2026-12-08 11:39:13 Asia/Bangkok. The booking is unlinked.
- ADMIN cancellation succeeded for `330fbc19-e398-4e7e-acf8-7a6bb35af73e`. Reason: `UAT browser ADMIN cancel`. Actor: `uat-admin@example.com`. Time: 2026-12-08 11:42:36 Asia/Bangkok. The booking is unlinked.
- CS cancellation succeeded for `cd2f53e6-34eb-4068-a5a8-b4ff6a160d02`. Reason: `UAT browser CS cancel`. Actor: `uat-cs@example.com`. Time: 2026-12-08 11:45:16 Asia/Bangkok. The booking is unlinked.
- DOC can read Actual Booking detail for `2964a4b2-3dc1-4e8d-b7a8-c489caa62145`. The booking stays Active. The cancellation control is hidden.
- A direct DOC call to `POST /api/v1/actual-bookings/2964a4b2-3dc1-4e8d-b7a8-c489caa62145/cancel` returned 403. Booking status, version, event count, and idempotency count stayed unchanged.

API-assisted PASS. These cases were run on UAT API port 3002 because the screen creates a new idempotency key for each submit and the linked cascade is not one browser form. They are not Browser PASS:

- A missing reason, a blank reason, and a whitespace-only reason return 400. Those rejected calls did not store an idempotency row.
- The normalized reason is stored. A reason with surrounding spaces was stored as `UAT replay reason` on `92a74caa-3efd-43f5-a628-795c5f4586f9`.
- The same idempotency key and the same normalized reason replay the original result. One cancellation event and one idempotency row remain.
- The same key with a different reason returns 409 `Idempotency key was reused with a different request`.
- A new key on an already cancelled booking returns 409 `Actual Booking is already cancelled`.
- An unlinked cancellation leaves `spareBookingId` null.
- Linked cascade cancellation released confirmed allocation `fff0b7bc-4355-4eaa-bb52-12b8a90f8c08` and cancelled parent Spare Booking `12f136f2-7e74-42f4-bd1e-b0006a836f9a`. Actual Booking `d7776c65-5e05-44ba-adf5-d44fc7fd2959` was cancelled with reason `UAT linked cascade cancel`. The allocation had been reserved, then confirmed, before that cancellation. A reserved allocation was not left beside the confirmed one, because confirm converts every reserved allocation before a booking can be linked.

The detail screen shows cancellation status and reason. Actor and time were confirmed from the stored booking rows.

### 11.3 Limitations

These four limitations stay visible. They are not Browser PASS:

1. ADMIN and CS did not open `UATINACTIVE` in the browser.
2. Reason validation, idempotency, and linked cascade were API-assisted.
3. UI failure-and-retry behavior was not simulated.
4. `UATINACTIVE` had no Cut-off History record to display.

### 11.4 Disposable UAT records

These records were created in `act_uat` for this run. This document does not delete, restore, or modify them.

| Record | Id | Final status |
|--------|----|--------------|
| Soft-deleted Cut-off on `UATACTIVE` | `567be273-a6c9-45fb-97fe-6794b35dfb13` | Soft-deleted. `deleted_at` is `2026-12-08T04:35:17.824Z` |
| SUPER_ADMIN Actual Booking | `54901c28-642e-4244-a933-17379cd74b7a` | Cancelled, unlinked |
| ADMIN Actual Booking | `330fbc19-e398-4e7e-acf8-7a6bb35af73e` | Cancelled, unlinked |
| CS Actual Booking | `cd2f53e6-34eb-4068-a5a8-b4ff6a160d02` | Cancelled, unlinked |
| DOC Actual Booking | `2964a4b2-3dc1-4e8d-b7a8-c489caa62145` | Active, unlinked |
| Validation Actual Booking | `92a74caa-3efd-43f5-a628-795c5f4586f9` | Cancelled, unlinked |
| Cascade Actual Booking | `d7776c65-5e05-44ba-adf5-d44fc7fd2959` | Cancelled by the linked cascade |
| Monthly Pool, month 2033-07 | `64402d13-ee00-47c7-a250-b76371b035f1` | Present |
| Spare Booking | `12f136f2-7e74-42f4-bd1e-b0006a836f9a` | Cancelled |
| Allocation | `fff0b7bc-4355-4eaa-bb52-12b8a90f8c08` | Released |

Existing customer UAT records were not cancelled, deleted, or restored. `UATACTIVE` stayed active with an empty ETD. Freight Booking rows were unchanged.
