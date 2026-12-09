# Carrier Master implementation

**Status:** Implemented from the Carrier Master V1 instruction.
**Scope:** Carrier only. Vessel, Voyage, Customer, Shipper, Consignee, Monthly Pool, Booking, and Spare Space are not implemented here.

## User-confirmed decisions

These come from the Carrier instruction and the selected Master rules:

- Fields are Carrier ID, Carrier Code, Carrier Name, SCAC, Contact Name, Email, Phone, Address, Status, Created At, and Updated At.
- Carrier Code is entered manually. It is trimmed, stored in uppercase, and unique across active and inactive carriers. It is never generated and cannot be edited after creation.
- SCAC is optional. A supplied value is trimmed, uppercased, and must be four letters or digits.
- Contact Name, Email, Phone, and Address are optional. Email is checked for format when present.
- Status is Active or Inactive. A carrier is not deleted.
- View is allowed for Super Admin, Admin, CS, and DOC.
- Create, ordinary field edits, inactivation, and reactivation are allowed for Super Admin, Admin, and CS. DOC cannot do them.
- History is allowed for Super Admin and Admin only. CS and DOC receive HTTP 403.
- Every field change and every status change requires a reason. History stores the carrier, field, previous value, new value, actor, time, and reason. It is append-only and is not `security_audit_events`.
- Carrier history is permanent.
- An inactive carrier cannot be selected for a new Vessel or Voyage. Existing records keep the original carrier. Reactivation does not cascade. Those rules apply when Vessel and Voyage exist. They are not implemented in this module.

## Implementation defaults

These were not given as exact values by the instruction:

- Carrier Code accepts 1 to 32 characters after trim and uppercase. The characters are letters, digits, and hyphens, and a hyphen cannot start, end, or repeat. ` ab-001 ` is stored as `AB-001`. This is the Carrier V1 default. It is not the Voyage Number rule.
- Carrier Name is trimmed and kept in the entered case. Maximum length is 200 characters.
- Contact Name uses the same trim and 200-character limit. Blank becomes null.
- Address is trimmed free text, not the structured Customer address. Maximum length is 500 characters. Blank becomes null.
- Phone is trimmed, at most 40 characters, and may contain digits, spaces, and `+ ( ) . -`. There is no country-specific phone rule.
- Email is trimmed and must contain one `@` and a dot in the domain. The check is a format check, not mailbox verification. Maximum length is 200 characters. Case is preserved.
- A reason is required for updates, inactivation, and reactivation. It is not required for the first create. Maximum length is 1000 characters.
- An omitted optional field on update keeps the stored value. An explicit null, or a blank string, clears it.
- Updates require the current Carrier Name and the optimistic `version`. A stale version returns HTTP 409 with message `Version conflict`.
- Creates return HTTP 200, matching the existing API convention.
- SCAC syntax does not prove official SCAC registration. No authoritative SCAC dataset exists in this repository.

## Technical choices

- Permission keys added: `carrier.view`, `carrier.create_update`, and `carrier_history.view`.
- DOC `carrier.create_update` is deny. CS and DOC `carrier_history.view` are deny.
- There is no carrier-code edit key, because the code is immutable after creation.
- History rows are blocked from update and delete by a database trigger. The application API has no history delete route.
- Carrier Code uniqueness is a database unique index on the stored uppercase code. A concurrent duplicate returns HTTP 409 `Carrier code already exists`.
- Inactivation locks the carrier row, requires confirmation and a reason, and writes a status history row. It does not delete the carrier.

## Vessel dependency

Vessel Master V1 adds `vessels`. Carrier inactivation now counts every Vessel that references the carrier, both Active and Inactive.

`GET /api/v1/carriers/:id/inactivation-preview` returns `{ vesselCount }`. The inactivation response includes the same count, taken while the carrier row is locked. Creating a Vessel locks that carrier row and rejects an Inactive carrier, so a concurrent create and inactivation cannot disagree about the stored count.

The count does not include Monthly Pools. No Monthly Pool table references Carrier. That category remains **NOT IMPLEMENTED / BLOCKED BY MONTHLY POOL**.

Voyage still does not exist. Carrier inactivation does not return a Voyage count. It does not change Vessel status.
