# Vessel Master implementation

**Status:** Implemented from the Vessel Master V1 instruction and the four decisions confirmed in that session.
**Scope:** Vessel, plus the Carrier inactivation count of Vessels. Voyage, Customer, Shipper, Consignee, Monthly Pool, Booking, and Spare Space are not implemented here.

## User-confirmed decisions

These were answered before implementation because the formal sources left them open:

- Vessel view, create/update, and history cells were added to the formal permission matrix. The selected direction was pending formal design approval until that explicit choice. Voyage, Shipper, and Consignee cells were not added.
- Vessel Code uses the Carrier V1 default: trim, uppercase, 1 to 32 letters, digits, and single hyphens. This is a Vessel default. It is not a Voyage rule.
- Super Admin, Admin, and CS may change Vessel Code. The change requires a reason and writes history. There is no separate code-edit permission.
- The Carrier on a Vessel cannot be changed after creation. A request that includes `carrierId` is rejected even when the value matches.
- A booking snapshot of a later Vessel Code edit was not decided. Open question 8 stays open. Booking is not implemented.

## Selected rules used as written

- Fields are Vessel Code, Vessel Name, one Carrier, and Active/Inactive. No other business fields were added.
- One Carrier has many Vessels. A Vessel requires an existing Carrier.
- A new Vessel cannot use an Inactive Carrier. An existing Vessel keeps that Carrier, and stays viewable, if the Carrier is later inactivated.
- Carrier status changes do not change Vessel status. Reactivating a Carrier does not reactivate a Vessel.
- A referenced Carrier cannot be hard-deleted. The foreign key is `ON DELETE RESTRICT`.
- Vessel Code is manual, globally unique across active and inactive vessels, and is not generated.
- Trim and uppercase apply before storage and uniqueness.
- Updates and status changes require a reason. History stores the field, previous value, new value, actor, timestamp, and reason. It is append-only.
- DOC can view only. CS cannot view history.

## Implementation defaults

- Vessel Name is trimmed and kept in the entered case. Maximum length is 200 characters. This matches Carrier Name and was not a separate business decision.
- A reason is required for updates, inactivation, and reactivation. It is not required for the first create. Maximum length is 1000 characters.
- An omitted Vessel Code on update keeps the stored code. A supplied code is normalized.
- Updates require the current Vessel Name and the optimistic `version`. A stale version returns HTTP 409 with message `Version conflict`.
- A no-op update still requires a reason and does not write history or increment `version`.
- Creates return HTTP 200, matching the existing API convention.
- Inactivation uses one confirmation plus a reason, matching Carrier. The Master specification's two-confirmation step was not applied.

## Technical choices

- Permission keys: `vessel.view`, `vessel.create_update`, and `vessel_history.view`.
- DOC `vessel.create_update` is deny. CS and DOC `vessel_history.view` are deny.
- History rows are blocked from update and delete by `vessel_field_changes_append_only`. The API has no history delete route.
- Vessel Code uniqueness is a database unique index on the stored uppercase code. A concurrent duplicate returns HTTP 409 `Vessel code already exists`.
- Creating a Vessel locks the Carrier row, then rejects an Inactive Carrier. Carrier inactivation locks the same row, counts Vessels, then changes Carrier status. The returned `vesselCount` matches the rows committed with that lock.
- `GET /api/v1/carriers/:id/inactivation-preview` returns the current count for users who can inactivate a Carrier. The preview can go stale before confirmation. The inactivation response is the locked count.

## Voyage dependency

Voyage Master V1 exists. Vessel inactivation preview and the locked inactivation response count every Voyage that references the Vessel, Active and Inactive. History rows are not counted. A count of zero is returned when no Voyage rows exist. Booking, Cut-off, and allocation counts are not returned.

Voyage reference counting is **IMPLEMENTED**.

Parent status changes do not change Voyage status. Existing Voyages stay attached when the Vessel or its Carrier becomes Inactive.

## Not formally approved

The Vessel matrix cells are now in the formal matrix because this implementation was explicitly told to add them. Voyage cells were added later in Voyage Master V1. That is not formal design approval of the rest of the Master pack. The booking snapshot and Monthly Pool carrier counting stay open.
