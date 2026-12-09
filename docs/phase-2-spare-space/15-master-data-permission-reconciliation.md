# Master Data and Permission Reconciliation

**Status:** Historical reconciliation snapshot, 3 December 2026. It is not a second permission source. The current source is `docs/requirements/permission-matrix.md`.
**Date:** 3 December 2026
**Formal matrix at the later record:** Destination view, ordinary edit, code edit, and history cells were applied on 3 December 2026. Carrier, Vessel, and Voyage view, ordinary edit, and history cells were applied the same day. See `17-destination-master-implementation.md`, `19-carrier-master-implementation.md`, `20-vessel-master-implementation.md`, and `22-voyage-master-implementation.md`. Historical snapshot sentence, superseded: Customer, Shipper, Consignee, and Contact cells were not applied. Those cells are in the current matrix, dated 4 December 2026 there.
**Proposed amendment:** `permission-matrix-amendment-proposal.md` is a historical proposal. Destination cells from that proposal are in the formal matrix. Historical snapshot sentence, superseded: the other proposed cells remain unapplied. The current matrix records Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contact. DOC Destination is read-only. Cut-off is unchanged.

## 1. Scope

This document compares the selected Master, Contact, history, and code rules with the formal permission matrix, requirements §§6.1–6.6, and the Phase 2 design pack.

It covers Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee, their three Contact types, Master change history, Master status history, Contact change history, Contact status history, and Destination history.

## 2. Source documents

- `00-phase-2-overview.md` through `12-open-questions.md`
- `13-master-data-specification.md`
- `14-master-code-generation-specification.md`
- `master-data-specification-review.md`
- `master-code-generation-review.md`
- `implementation-readiness-report.md`
- `docs/requirements/permission-matrix.md`
- `docs/requirements/requirements-and-architecture.md` §§6.1–6.6, §6.7, §6.8, §14 questions 6, 7, 8, and 13
- Phase 1 permission seed in `apps/api/prisma/migrations/20261201160000_phase_1b1_permission_foundation/migration.sql`, inspected only

## 3. Decision status definitions

| Class | Meaning |
|-------|---------|
| CONFIRMED EXISTING | Stated by the formal matrix or the requirements document |
| SELECTED / PENDING FORMAL DESIGN APPROVAL | Chosen for this design pack. Not formally approved |
| PROPOSED | A technical or product approach that is not selected |
| OPEN | Needs a decision or more technical investigation |
| CONFLICT | Two documents state incompatible rules. Neither is silently discarded |

## 4. Master field reconciliation

The field lists in `13-master-data-specification.md` section 3 stay as selected. No field was added in this reconciliation.

| Master | Required fields | Optional fields | Code | Status |
|--------|-----------------|-----------------|------|--------|
| Carrier | Code, Name, Status | SCAC, Contact Name, Email, Phone, Address | Manual. Globally unique | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Vessel | Code, Name, Carrier, Status | None | Manual. Globally unique | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Voyage | Voyage Number, Vessel, Status | ETD at creation | Manual. Unique within the Vessel | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Destination | Code, Name, Country, Status | Port Code, Port Name | Generated `DST-` plus six digits | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Customer | Code, Company Name, Structured Address, Status | Tax ID, Phone, Email | Generated `CUS-` plus six digits | SELECTED / PENDING FORMAL DESIGN APPROVAL for the fields. Sequence mechanism is OPEN |
| Shipper | Code, Company Name, Structured Address, Status | Tax ID, Phone, Email | Generated `SHP-` plus six digits | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Consignee | Code, Company Name, Structured Address, Status | Tax ID, Phone, Email | Generated `CNE-` plus six digits | SELECTED / PENDING FORMAL DESIGN APPROVAL |

Structured address, for Customer, Shipper, and Consignee, requires Address, Sub-district, District, Province, Postal Code, and Country. Country is ISO 3166-1 alpha-2. Postal Code is text. Ends are trimmed. Internal spaces stay. There is no external address lookup.

Customer duplicate detection blocks creation when Tax ID and Company Name both match. Company Name is trimmed and compared without case. A missing Tax ID with a matching Company Name warns and allows creation. Tax ID comparison uses digits only.

Codes are trimmed and uppercased before storage and uniqueness comparison.

Unresolved field items stay open: OI-01 through OI-13 and OI-16 through OI-23 in `13-master-data-specification.md`. OI-14 and OI-15 are closed as code-format conflicts. They are not formal approval.

Requirements §6.2 still lists AFDS Customer Code and CS Owners. Those fields are not in the selected field matrix. That is a CONFLICT. This reconciliation does not drop them from the requirements and does not add them to the matrix of selected fields.

## 5. Master relationship reconciliation

| Relationship | Selected rule | Other source | Result |
|--------------|---------------|--------------|--------|
| One Carrier, many Vessels. One Vessel, one Carrier | Selected | Requirements §6.5 | Consistent |
| One Vessel, many Voyages. One Voyage, one Vessel | Selected | Requirements §6.5 | Consistent |
| Voyage carrier is derived through Vessel | Selected in MD-07 | Register `SS-33` is still PROPOSED | CONFLICT of status. The register was not rewritten |
| Destination is immutable after Monthly Pool creation | Selected | Register, 3 December 2026 | Consistent |
| Customer, Shipper, and Consignee are separate. A Contact has one parent of its own type | Selected | Requirements §6.1 and §6.3 | Consistent |
| An Inactive Master cannot be used on a new record. Existing references remain | Selected | No requirements sentence names the reference categories | OPEN for which types are counted before inactivation |
| Voyage ETD is optional at creation and required before Space Allocation | Selected | Requirements §6.5 and §6.7. Register `SS-12` has no allocation effect | History is consistent. The allocation effect stays OPEN |

## 6. Master code reconciliation

| Code | Selected rule | Status |
|------|---------------|--------|
| Shipper `SHP-000001` | Independent sequence. Never reused. Only SUPER_ADMIN and ADMIN edit the six digits. Reason and append-only history | SELECTED / PENDING FORMAL DESIGN APPROVAL. CG-01 through CG-08 |
| Consignee `CNE-000001` | Same | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Destination `DST-000001` | Same | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| Customer `CUS-000001` | Unchanged. Initial sequence, concurrency, and whether CS may edit it | OPEN. OI-03, OI-04, OI-13 |
| Carrier, Vessel, Voyage | Manual | SELECTED / PENDING FORMAL DESIGN APPROVAL for manual entry. Length and character set are OPEN |

The reservation table in `14-master-code-generation-specification.md` section 12 is PROPOSED. It is not a selected business rule.

A plain sequence cannot store a future manual number or keep a reservation after the Master insert rolls back. That limitation stays a technical proposal.

Open technical questions from that specification stay open: warning threshold, warning location, later Destination import reservation, and physical sequence names.

CG-04 conflicts with a single manage key. The formal matrix has no code-edit cell. CS has `destination.create_update` at manage and `customer.manage` at manage. Those keys do not distinguish a code from another field. The selected code-edit limit is not applied to the matrix.

## 7. Contact specification reconciliation

Customer Contact, Shipper Contact, and Consignee Contact use the same fields. Contact Name and Status are required. Position / Job Title, Department, Email, Phone, Mobile, and Notes are optional. Status is Active or Inactive.

Selected behavior, all **SELECTED / PENDING FORMAL DESIGN APPROVAL**:

- The Contact belongs to exactly one parent of the matching Master type.
- Duplicate Email is scoped to that parent. Comparison trims the ends and ignores case.
- A duplicate Email blocks creation. The same Email on another Master is allowed.
- Contact Name is not unique. A blank Email is not blocked by the Email rule.
- Active and Inactive Contacts both count. An Inactive duplicate is reactivated, not recreated.
- Inactive Contacts stay stored and can be shown with an Inactive filter.
- An Inactive parent blocks new use and blocks reactivation. The Contact's own status does not change when the parent is inactivated.

No Contact field was added. Requirements §6.3 also says a Booking stores a Contact snapshot. That sentence is not changed. List filtering beyond the Inactive filter remains OPEN.

Historical snapshot, 3 December 2026, superseded for Contact Master: permission cells for Contacts are not in the formal matrix. Requirements open question 13 and matrix binding rule 6 leave DOC Contact access unresolved. The selected DOC view direction conflicts with that open binding rule. Both are recorded. The matrix was not changed by this reconciliation. Current rule: binding rule 6 and the Contact rows in `docs/requirements/permission-matrix.md`. DOC may view Contacts and Contact details. DOC may not create, edit, change status, or view Contact history. This file remains the 3 December reconciliation snapshot and is not a second permission source.

## 8. Inactive behavior

Selected for all seven Masters and all three Contact types:

- No hard delete.
- Inactivation and reactivation require a reason and an append-only status event with previous status, new status, actor, timestamp, and reason.
- Before Master inactivation, show counts by type, require two confirmations, and require a reason. The categories that are counted are OPEN.
- Existing business references remain viewable.

This matches the matrix business rule that Customer, Shipper, Consignee, and Destination are not deleted. The 3 December Monthly Pool hard-delete rule applies to a pool with no Voyage Allocation. It does not authorize deleting a Master. That pool rule was not changed.

## 9. Master and Contact history

The four history types cover all seven Masters and all three Contact types.

| History | Contents | Retention | Viewers |
|---------|----------|-----------|---------|
| Master change | Every changed field, previous value, new value, actor, timestamp, reason | Permanent. No expiry. No deletion through normal application use | SUPER_ADMIN and ADMIN |
| Master status | Previous status, new status, actor, timestamp, reason | Same | SUPER_ADMIN and ADMIN |
| Contact change | Same field contents, for the Contact | Same | SUPER_ADMIN and ADMIN |
| Contact status | Same status contents, for the Contact | Same | SUPER_ADMIN and ADMIN |

Every field edit and every status change requires a reason. History is append-only.

`security_audit_events` is the Phase 1 security log. It has no old value, new value, or reason. It is not Master history, Contact history, or a quantity ledger.

All four viewer rows are **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

## 10. Destination history

| Item | Formal source | Selected direction | Class |
|------|---------------|--------------------|-------|
| SUPER_ADMIN view | Matrix and seed: `destination_history.view` = view | View | CONFIRMED EXISTING and matches |
| ADMIN view | Same | View | CONFIRMED EXISTING and matches |
| CS view | Same, view | No access | CONFLICT |
| DOC view | Same, view | No access | CONFLICT |
| Export | Matrix and seed: `destination_history.export` = deny for all four roles | Not restated | CONFIRMED EXISTING. The export denial is not removed |
| Retention | Historical formal source on 3 December 2026: requirements §6.6 then said five years from each edit | Permanent. No expiry. No deletion | Historical CONFLICT. Closed for Destination. §6.6 now says permanent retention |

Historical paragraph from this snapshot: the proposed amendment records the CS and DOC change and the retention change. At that time it had not overwritten the matrix or §6.6. Those Destination changes were later recorded. The current source is `docs/requirements/permission-matrix.md`.

## 11. Full proposed permission matrix

Historical proposal table, 3 December 2026. Every cell in this section was **SELECTED / PENDING FORMAL DESIGN APPROVAL** when it was written. It is not itself the formal matrix. Destination, and later the other Master and CRM cells, are recorded in `docs/requirements/permission-matrix.md`.

Manage means create, edit, inactivate, and reactivate. View Only means view, without those writes. No Access means the role cannot view that history.

| Subject | SUPER_ADMIN | ADMIN | CS | DOC |
|---------|-------------|-------|----|-----|
| Carrier | Manage | Manage | Manage | View Only |
| Vessel | Manage | Manage | Manage | View Only |
| Voyage | Manage | Manage | Manage | View Only |
| Destination | Manage | Manage | Manage | View Only |
| Customer | Manage | Manage | Manage | View Only |
| Shipper | Manage | Manage | Manage | View Only |
| Consignee | Manage | Manage | Manage | View Only |
| Customer Contact | Manage | Manage | Manage | View Only |
| Shipper Contact | Manage | Manage | Manage | View Only |
| Consignee Contact | Manage | Manage | Manage | View Only |
| Master Change History | View | View | No Access | No Access |
| Master Status History | View | View | No Access | No Access |
| Contact Change History | View | View | No Access | No Access |
| Contact Status History | View | View | No Access | No Access |
| Destination History | View | View | No Access | No Access |

Code edit for Shipper, Consignee, and Destination is narrower than Manage. Only SUPER_ADMIN and ADMIN may change the six-digit portion. CS Manage does not include that code edit. Customer Code edit remains OPEN under OI-13.

Contact Manage in the table above is the operation split already selected: view, create, edit, inactivate, and reactivate for SUPER_ADMIN, ADMIN, and CS. DOC has view only.

## 12. Conflicts with the formal source of truth

This table is the 3 December 2026 reconciliation snapshot. A row that says a cell was unapplied or that an amendment was only proposed describes that snapshot. The current cells are in `docs/requirements/permission-matrix.md`. DOC Destination is read-only. Cut-off is unchanged.

| Topic | Formal rule | Selected direction | Resolution in this document |
|-------|-------------|--------------------|-----------------------------|
| DOC Destination | Matrix binding rule 3 and the Destination row previously said DOC manages Destination | View Only | Applied 3 December 2026. DOC `destination.create_update` is deny. `destination.view` is view |
| Destination history viewers | All four roles previously had `destination_history.view` = view | CS and DOC have no access | Applied 3 December 2026. CS and DOC are deny |
| Destination history retention | §6.6 previously said five years | Permanent | Applied for Destination history on 3 December 2026. The closure updated §6.6 to permanent retention |
| DOC Customer | Matrix: **ยังไม่ระบุ**. Seed: no DOC row on `customer.manage` | View Only | CONFLICT. Unspecified is not a view grant. Amendment proposed |
| Carrier | Previously outside the matrix | View for all four roles. Manage for SUPER_ADMIN, ADMIN, and CS. History for SUPER_ADMIN and ADMIN | Applied 3 December 2026. Keys `carrier.view`, `carrier.create_update`, and `carrier_history.view` |
| Vessel | Previously outside the matrix | View for all four roles. Manage for SUPER_ADMIN, ADMIN, and CS. History for SUPER_ADMIN and ADMIN | Applied 3 December 2026. Keys `vessel.view`, `vessel.create_update`, and `vessel_history.view`. Vessel Code edits use `vessel.create_update`. There is no separate code-edit key |
| Voyage | Previously outside the matrix | View for all four roles. Manage for SUPER_ADMIN, ADMIN, and CS. History for SUPER_ADMIN and ADMIN. Voyage Number edits use `voyage.create_update`. Vessel cannot be changed | Applied 3 December 2026. Keys `voyage.view`, `voyage.create_update`, and `voyage_history.view` |
| Shipper, Consignee | Matrix says the editors are not in the matrix | Manage for SUPER_ADMIN, ADMIN, and CS. View Only for DOC | CONFLICT of absence. Selected cells are not formal cells |
| Contacts | Open question 13 and binding rule 6 | DOC View Only. The other three roles Manage | CONFLICT with the open binding rule. Amendment proposed |
| History other than Destination | Not in the matrix | SUPER_ADMIN and ADMIN view. CS and DOC no access | No formal cell. Amendment proposed |
| CS code edit | `destination.create_update` manage does not exclude the code | CS cannot edit Shipper, Consignee, or Destination codes | Destination uses `destination.code_update`, applied 3 December 2026. Shipper and Consignee remain unresolved |
| Broad Master Data row | CS is "จัดการ CRM". DOC is **ยังไม่ระบุ** | Seven named Masters | The broad row does not confirm the seven cells. It was not rewritten |
| Super Admin inheritance | Binding rule 2. Direct Destination manage is also seeded | SUPER_ADMIN Manage | The roles match. A later DOC change must not copy a DOC denial onto SUPER_ADMIN |
| Destination import/export | SUPER_ADMIN and ADMIN manage. CS and DOC deny | Not restated | CONFIRMED EXISTING. Not amended |
| Destination history export | Deny for all four roles | Not restated | CONFIRMED EXISTING. Not removed |
| `SS-33` derived carrier | Register status PROPOSED | MD-07 selected | CONFLICT of status. Register not rewritten |
| §6.7 Coast Document | Requirements text | Monthly Pool selected on 3 December 2026 | CONFLICT. Not resolved here |
| AFDS Customer Code and CS Owners | §6.2 | Absent from the selected field list | CONFLICT. Neither list was deleted |

## 13. Selected decisions

The selections in sections 4 through 11, CG-01 through CG-08, MD-01 through MD-29 as updated by the code-generation specification, and the 3 December 2026 Monthly Pool, Pre-Confirm cancellation, and historical-balance records remain **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

## 14. Open questions

Business:

- OI-01, OI-02, OI-05 through OI-13, and OI-16 through OI-23, except where a later row in section 12 already names the same conflict.
- Reference categories on the inactivation warning.
- Whether CS may edit Customer Code.
- The allocation effect of an ETD change (`SS-12`) and which ETD Spare Space stores (`SS-24`).
- What a Vessel carrier edit does to an existing Monthly Pool (`SS-11`, `SS-33`).

Technical:

- Customer Code initial value, concurrency, and allocation.
- Postal Code rule source.
- Code-generation warning threshold, warning location, Destination import reservation, and physical sequence names.
- How a view effect is stored for Destination, because the seeded key is `destination.create_update` and `PermissionGuard` allows only `manage`.
- Whether "No Access" is stored as deny or left unseeded. The matrix forbids treating a missing row as a denial. The amendment proposes an explicit denial and does not apply it.

## 15. Formal approval checklist

- [ ] Accept or revise each CONFLICT in section 12.
- [ ] Approve `permission-matrix-amendment-proposal.md` before any matrix or seed edit.
- [ ] Leave CG section 12 and the reservation table marked PROPOSED unless a separate decision selects them.
- [ ] Close or defer the OPEN items in section 14.
- [ ] Do not treat this reconciliation as implementation approval.
