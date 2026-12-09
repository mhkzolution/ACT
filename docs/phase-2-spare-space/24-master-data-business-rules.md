# Master Data Business Rules

**Status:** Consolidation. Status labels are defined in `23-master-data-consolidated-requirements.md`.
**Date:** 4 December 2026
**Sources:** requirements §§6.1–6.6, `13-master-data-specification.md`, `14-master-code-generation-specification.md`, `16-final-open-decisions.md`, and the implementation records `17` through `22`.

This file records the rules. It does not replace a rule that a later confirmed implementation already closed for one Master.

## 1. Code generation and uniqueness

| ID | Rule | Masters | Status |
|----|------|---------|--------|
| MD-03 | Global uniqueness, except Voyage Number, which is unique inside its Vessel including inactive rows | Seven codes | Voyage Number **CONFIRMED** and **IMPLEMENTED**. The other global codes are **SELECTED / PENDING FORMAL DESIGN APPROVAL**, and Destination, Carrier, and Vessel uniqueness are **IMPLEMENTED** |
| CG-01 to CG-08 | Independent sequences, `000001`, no reuse, reserved original and future numbers, accepted gaps, database uniqueness, exhaustion warning, no automatic format growth | Shipper, Consignee, Destination | **SELECTED / PENDING FORMAL DESIGN APPROVAL**. Destination generation is **IMPLEMENTED** |
| Customer sequence | `CUS-` plus six digits. Start at `CUS-000001` when none exist. Continue after the highest existing number when some exist. PostgreSQL sequence. Failed-create gaps are accepted. Used and reserved codes are not reused. Original and edited codes stay reserved | Customer | **SELECTED / PENDING FORMAL DESIGN APPROVAL**. These sentences close the questions previously recorded as FD-C01, FD-C02, and FD-C03. They are not asked again |
| CG-04 | Only Super Admin and Admin edit the six-digit portion. A reason is required | Shipper, Consignee, Destination | **SELECTED** for Shipper and Consignee. **CONFIRMED** and **IMPLEMENTED** for Destination through `destination.code_update` |
| FD-C04 | Super Admin, Admin, and CS may edit Customer Code. DOC may not. A reason and history are still required by specification §5 | Customer | **SELECTED / PENDING FORMAL DESIGN APPROVAL**. This does not change CG-04 |
| Carrier code | Entered, trimmed, uppercased, 1 to 32 letters, digits, and single hyphens, unique across active and inactive rows, immutable after create | Carrier | **IMPLEMENTED**. The character set is a V1 default, not a shared rule for other manual codes |
| Vessel code | Same V1 character default as Carrier, and it may be edited. Carrier cannot be changed after create | Vessel | **IMPLEMENTED** |
| Voyage Number | Trimmed uppercase, 1 to 16 letters or digits, unique inside one Vessel including inactive rows. Editable. Vessel cannot be changed after create | Voyage | **CONFIRMED** and **IMPLEMENTED**. Not a shared rule |

The reservation table in code-generation specification section 12 remains **PROPOSED** as a mechanism. Destination V1 implemented `destination_code_seq` and `destination_code_reservations`. That implementation is evidence for Destination only.

Normalization MD-12, trim and uppercase before storage and uniqueness, is **SELECTED / PENDING FORMAL DESIGN APPROVAL** for all seven codes and **IMPLEMENTED** for the four built Masters. Customer, Shipper, and Consignee codes are prefix plus digits, so uppercase applies to the prefix.

## 2. Duplicate detection

MD-13 and FD-S29 apply only to Customer. Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

- Tax ID and Company Name both match: block creation.
- Tax ID missing and Company Name matches: warning, and creation may continue.
- Tax ID matches and Company Name differs: warning plus manual review, and creation may continue after the user reviews and confirms.

Company Name is trimmed and compared without case. Tax ID comparison uses digits only after separators and whitespace are removed. Alphanumeric Tax IDs are outside this direction. Length and country formats remain **OPEN** as FD-S30 and FD-S28.

Shipper and Consignee have optional Tax ID fields and no selected duplicate rule. Do not copy FD-S29 onto them.

Contact duplicate detection is MD-21. It is scoped to one parent Master. Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL**. Email is trimmed and compared without case. Active and Inactive rows both count. The same Email on another Master is allowed. A Contact with no Email is not blocked. Contact Name is not unique. A matching Inactive Contact is reactivated. Further format constraints are **OPEN**.

## 3. Structured address

MD-15 through MD-18. Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

Customer, Shipper, and Consignee each require Address, Sub-district, District, Province, Postal Code, and Country. Postal Code is text. Country is ISO 3166-1 alpha-2. Ends are trimmed. Internal spaces stay. There is no external lookup.

The source of country-specific Postal Code rules is **OPEN** as FD-V01 and FD-V02. A country that has no Postal Code rule is **OPEN** as FD-V03. The required-component rule is not waived by that open item, and no exception is invented here.

Carrier Address is optional free text, maximum 500 characters in Carrier V1. It is not this structured address. **IMPLEMENTED** for Carrier. Destination stores Country and optional Port Code and Port Name. It has no postal address. **IMPLEMENTED**.

## 4. Inactivation and reactivation

### Selected procedure that was not replaced

Specification §11 and MD-23 and MD-24:

- Inactive records remain. They are not deleted.
- An Inactive Master cannot be selected for a new record or a new relationship.
- Existing references remain and stay viewable.
- Inactivation is allowed while references exist.
- The warning shows counts by type and does not show the full list.
- The user confirms twice and enters a reason. Without that, the operation is cancelled.
- Inactivation and reactivation each write an append-only status event: previous status, new status, actor, timestamp, and reason.
- Only Super Admin and Admin may view that status history.

The specification states that the counted types are an open design item and does not name them. `16-final-open-decisions.md` section D repeats that gap as FD-I01 through FD-I08. No later document selects a Contacts-and-Bookings-only count. That simplified count is not adopted.

For Customer, Shipper, Consignee, and Contacts, the two-confirmation procedure remains **SELECTED / PENDING FORMAL DESIGN APPROVAL**. The categories that are counted remain **OPEN**. FD-I08 also leaves open whether inactive children and history rows are included. History rows are not named as children by any selected sentence.

Contact-specific lifecycle, MD-22, is also **SELECTED / PENDING FORMAL DESIGN APPROVAL**:

- Inactive Contacts are hidden until the user chooses to see them.
- Super Admin, Admin, and CS may reactivate a Contact only while the parent Master is Active.
- Parent inactivation does not change Contact status.
- A Contact under an Inactive parent cannot be used on a new record and cannot be reactivated until the parent is Active again.

### Procedure already confirmed for the built Masters

These implementations did not close MD-24 for the Masters that are not built. Voyage D6 says that explicitly.

| Master | Confirmation | Counts that are implemented | Counts that remain open | Source |
|--------|--------------|-----------------------------|-------------------------|--------|
| Destination | One confirmation and a reason | Active and Inactive Monthly Pool reference rows | Voyages are not a Destination foreign key in V1. FD-I04 stays open for any Booking link | `17-destination-master-implementation.md` |
| Carrier | One confirmation and a reason | Every Vessel, Active and Inactive | Monthly Pool carrier references. No such table exists | `19-carrier-master-implementation.md` |
| Vessel | One confirmation and a reason | Every Voyage, Active and Inactive. History rows are not counted | Booking, Cut-off, and allocation | `22-voyage-master-implementation.md` D5 |
| Voyage | One confirmation and a reason. D6-A is **CONFIRMED** | None. Missing categories are not fabricated | Bookings, Cut-off, Spare Booking, and Monthly Pool voyage allocation. FD-I03 | `21-voyage-master-decision-specification.md` D6 |

## 5. History

MD-25, MD-26, MD-27, MD-28, and MD-29. Status for Customer, Shipper, Consignee, and Contacts: **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

Every field edit requires a reason. Each changed field stores the Master or Contact reference, field name, previous value, new value, actor, timestamp, and reason. Status changes store previous status, new status, actor, timestamp, and reason. Retention is permanent. Deletion is not permitted. The store is not `security_audit_events`.

Viewers of Master history, status history, Contact history, and Customer Code history are Super Admin and Admin only. CS and DOC are not viewers under that selected rule. FD-P04 and FD-P06 restate the DOC half. They do not grant CS history access.

Destination, Carrier, Vessel, and Voyage history are **IMPLEMENTED**. Each has a `*_field_changes` table, an append-only trigger, and a `BEFORE TRUNCATE` trigger. History routes require the matching `*_history.view` permission. CS and DOC are deny. Evidence: the four Master migrations under `apps/api/prisma/migrations/` and the history guards in each API module.

Requirements §6.6 once said Destination history could expire after five years. The 3 December 2026 requirements text and the matrix now say Destination history is permanent and cannot be exported. That amendment is **CONFIRMED** for Destination. The older five-year sentence is not the current Destination rule.

## 6. Import and export

| Subject | What the source says | Status |
|---------|----------------------|--------|
| General | §6.1 says each Master supports Excel import and export according to its own rules and permissions | **CONFIRMED** as a capability statement. The per-Master procedure is not implied |
| Customer | §6.2 names import, export, and duplicate detection | **NOT SPECIFIED** for template, preview, partial success, and role |
| Shipper, Consignee, Contacts | No procedure | **NOT SPECIFIED** |
| Destination | §6.6 is the future specification: Create Only, Excel and CSV, required Name and Country, optional Port Code, skip duplicate code and Port Code, warn on duplicate name, keep rows already committed if processing stops | **CONFIRMED** as the future specification. **NOT IMPLEMENTED**. The key `destination.import_export` is granted to Super Admin and Admin and denied to CS and DOC |
| Destination history export | Matrix: no role may export it | **CONFIRMED**. No export endpoint exists |
| Role cells for Customer, Shipper, and Consignee import | Matrix section "Not in this matrix" | **NOT SPECIFIED**. A missing cell is neither allow nor deny |

## 7. Relationships that are confirmed or selected

- One Carrier has many Vessels. One Vessel has one Carrier. **IMPLEMENTED**.
- One Vessel has many Voyages. One Voyage has one Vessel, fixed after create. Carrier is derived through Vessel. **IMPLEMENTED**. A later Vessel carrier edit does not move the Voyage.
- Destination may appear on many Voyages in the requirements text. Voyage V1 does not store Destination. That link is not implemented.
- A Monthly Pool reference row points at one Destination. It is not the quantity model. **IMPLEMENTED** as the reference anchor only.
- Booking will select Customer, Shipper, Consignee, their Contacts, and Voyage. Booking is not implemented. Voyage D4 remains the open snapshot question.
