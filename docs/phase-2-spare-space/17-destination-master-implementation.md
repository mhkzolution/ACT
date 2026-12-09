# Destination Master implementation

**Status:** Implemented from the 3 December 2026 Destination instruction.
**Scope:** Destination only. Carrier, Vessel, Voyage, Customer, Shipper, Consignee, Spare Space, and the Monthly Pool quantity model are not implemented here.

## User-confirmed decisions

These come from the Destination implementation instruction:

- Fields are Destination ID, Destination Code, Destination Name, Country, Port Code, Port Name, Status, Created At, and Updated At.
- Destination has no postal address, AFDS Customer Code, or CS Owners.
- Destination Code is `DST-` plus six digits, starting at `DST-000001`. Numbers are never reused. Gaps are accepted. A failed allocation stays consumed.
- Only Super Admin and Admin may edit the six-digit portion. The prefix stays `DST-`. A code edit requires a reason and an append-only history row.
- A manually assigned future number is reserved permanently. The generator skips reserved numbers. The previous code stays reserved after an edit.
- Port Code is optional. When present it is trimmed, uppercased, five alphanumeric characters, globally unique without regard to case, and its first two characters match the Country.
- A Country change that would disagree with the current Port Code is rejected. The Port Code is not cleared or rewritten.
- Country is stored as ISO 3166-1 alpha-2.
- View is allowed for Super Admin, Admin, CS, and DOC.
- Create, ordinary field edits, inactivation, and reactivation are allowed for Super Admin, Admin, and CS. DOC cannot do them.
- Destination Code edits and Destination history are allowed for Super Admin and Admin only.
- Every field change and every status change requires a reason. History stores the destination, field, previous value, new value, actor, time, and reason. It is append-only and is not `security_audit_events`.
- Inactivation is allowed while Monthly Pools reference the Destination. The server counts Active and Inactive references, the user confirms, and a reason is required. Inactivation does not delete the Destination, delete pools, or change pool status.
- Reactivation requires a reason and does not create or change a Monthly Pool.
- A new Monthly Pool requires an Active Destination. An existing pool keeps the same Destination ID and reads the current Name, Country, Port Code, and Port Name. The Destination on an existing pool is not replaced.

## Implementation defaults

These were not given as exact values by the instruction:

- Destination Name is trimmed and kept in the entered case. It is not forced to uppercase. Maximum length is 200 characters.
- Port Name is trimmed and kept in the entered case. Maximum length is 200 characters. Blank becomes null.
- A reason is required for updates, code edits, inactivation, and reactivation. It is not required for the first create, because create is not a change of an existing value. Maximum length is 1000 characters.
- Country is accepted when it matches `^[A-Z]{2}$`. The repository has no maintained ISO 3166-1 assignment list, so this check does not prove the code is an officially assigned country.
- Port Code validation has three separate checks. V1 performs the first two only. Syntax validation accepts five letters or digits after trim and uppercase. Country-prefix validation requires the first two characters to equal the Country. Official UN/LOCODE dataset verification is not performed. V1 does not prove that a code is officially assigned. No UN/LOCODE dataset exists in this repository.
- `destination.import_export` stays granted to Super Admin and Admin and denied to CS and DOC. No import or export endpoint exists. The feature is not implemented and requires a later implementation. The Excel and CSV rules in requirements §6.6 remain the future specification.
- Code exhaustion warns Super Admin and Admin when fewer than 1,000 unreserved codes remain. Exactly 1,000 does not warn. The warning appears on the Destination list and on the create response, and it includes the remaining count. CS and DOC do not receive that count. The count is the unused numbers after the current sequence position, minus permanently reserved future numbers. The warning does not block creation. Creation stops at DST-999999 with HTTP 409 `Destination codes are exhausted`. Reserved numbers are never reused. The `DST-` prefix and six-digit format do not change, and the sequence is not extended past 999999.
- List search matches Destination Code, Name, and Port Code. Page size defaults to 20 and cannot exceed 100.
- Updates use the existing optimistic `version` field. A stale version returns HTTP 409 with message `Version conflict`.
- Creates return HTTP 200, matching the existing API convention.

## Technical choices

- Permission keys added: `destination.view` and `destination.code_update`.
- DOC `destination.create_update` is now deny. CS and DOC `destination_history.view` are now deny.
- `destination.import_export` and `destination_history.export` are unchanged.
- `PermissionGuard` stays manage-only. Destination view and history use separate guards.
- Code allocation uses PostgreSQL sequence `destination_code_seq` and table `destination_code_reservations`. The reservation is committed before the Destination insert. A manual reservation is committed only in the same transaction as the code change. A rolled-back manual edit does not reserve the unused number. A consumed `nextval` is never returned.
- History rows are blocked from update and delete by a database trigger. The application API has no history delete route.
- `monthly_pool_references` stores only the Destination link and Active/Inactive status. It is the reference anchor required by the inactivation and display rules. It is not the Monthly Pool quantity model: it has no Agreed, Reserved, Confirmed, container type, carrier, or month.
