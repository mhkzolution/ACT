# Permission Matrix Amendment Proposal

**Status:** Historical proposal, superseded as a current permission source. The current source of truth is `docs/requirements/permission-matrix.md`. That matrix now records the Destination, Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contact amendments. Phase 2 Spare Space did not add a permission key and did not change the Spare Space cells.
**Date:** 3 December 2026
**Historical status, kept below as written that day:** PROPOSED amendment, except the Destination cells. Destination view, ordinary edit, code edit, and history access were applied to the formal matrix and the permission seed on 3 December 2026. The other cells in this proposal remained **SELECTED / PENDING FORMAL DESIGN APPROVAL** when this file was written. **Applied for Destination only, as of this proposal.** Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contact cells in this file had not been applied yet. Those cells are now in `docs/requirements/permission-matrix.md`.

## 1. Existing permission cells

This inventory is the 3 December 2026 snapshot used by the proposal. It is not the current seed or the current matrix.

Seeded keys that this proposal touches or must leave alone:

| Key | SUPER_ADMIN | ADMIN | CS | DOC |
|-----|-------------|-------|----|-----|
| `destination.create_update` | manage | manage | manage | manage |
| `destination.import_export` | manage | manage | deny | deny |
| `destination_history.view` | view | view | view | view |
| `destination_history.export` | deny | deny | deny | deny |
| `customer.manage` | manage | manage | manage | no row |

Historical snapshot of the matrix this proposal was written against: there is no seeded key for Carrier, Vessel, Voyage, Shipper, Consignee, any Contact, Master change history, Master status history, Contact change history, or Contact status history.

Matrix binding rule 3 says DOC manages Destination. Binding rule 6 says DOC Contact access stays open. The "Not in this matrix" section says Carrier, Vessel, Voyage, Shipper, and Consignee editors are not stated. **ยังไม่ระบุ** is neither a grant nor a denial. Those three sentences describe the matrix as it stood for this proposal. Binding rule 6 and the Master and CRM cells in the current `docs/requirements/permission-matrix.md` are the later record.

`PermissionGuard` allows only `manage`. A view route cannot use that guard unchanged. SUPER_ADMIN has direct manage on Destination. A later DOC denial must not be copied onto SUPER_ADMIN.

## 2. Proposed changes

These are the cells to review. They are not written into the formal matrix.

| Cell | Formal today | Proposed | Why |
|------|--------------|----------|-----|
| DOC Destination manage | Manage | View Only | Selected Master direction. CONFLICT with binding rule 3 and the seed |
| DOC Carrier, Vessel, Voyage, Customer, Shipper, Consignee | Unspecified, except Customer has no seed row | View Only | Selected direction. Unspecified is not already View Only |
| SUPER_ADMIN, ADMIN, and CS on those seven Masters | Destination and Customer manage match for these three roles. The other five Masters have no cell | Manage | Selected direction. Destination and Customer manage for these three roles already match |
| DOC Customer Contact, Shipper Contact, Consignee Contact | Open question 13 | View Only | Selected direction. CONFLICT with binding rule 6 until that rule is amended |
| SUPER_ADMIN, ADMIN, and CS Contacts | No cell | View, create, edit, inactivate, reactivate | Selected direction |
| Master change, Master status, Contact change, Contact status | No cell, except Destination history below | SUPER_ADMIN and ADMIN view. CS and DOC no access | Selected direction |
| Destination history view | All four roles view | SUPER_ADMIN and ADMIN view. CS and DOC no access | CONFLICT with the matrix and the seed |
| Destination history retention | Five years in requirements §6.6 | Permanent. No expiry. No deletion | CONFLICT with §6.6. This is a rule change, not a key |
| Destination history export | Deny for all four roles | Unchanged | The selected history direction does not remove the export denial |
| Destination import/export | SUPER_ADMIN and ADMIN manage. CS and DOC deny | Unchanged | Not part of the selected Master manage table |
| Shipper, Consignee, and Destination code edit | No separate cell. CS manage on Destination does not exclude the code | SUPER_ADMIN and ADMIN only | CG-04. A single manage key cannot express this. No key is added by this file |

Customer Code edit is not in this amendment. Whether CS may edit it is still OI-13.

## 3. DOC Destination

Proposed amendment text, for a later edit of the formal matrix:

- Replace the Destination create-and-edit cell for DOC from **จัดการ** to **ดู**.
- Change binding rule 3 so it no longer says DOC manages Destination.
- In the seed, stop granting DOC `manage` on `destination.create_update`.
- Grant DOC a view effect on a view check. The current key is named `destination.create_update`. `PermissionGuard` will reject a view effect on a manage check. The key and guard change is part of the proposal. It is not designed as a patch here.
- Leave SUPER_ADMIN, ADMIN, and CS at manage.
- Do not copy a DOC denial onto SUPER_ADMIN.

## 4. DOC view only for the other Masters

Proposed cells: DOC **ดู** for Carrier, Vessel, Voyage, Customer, Shipper, and Consignee. SUPER_ADMIN, ADMIN, and CS **จัดการ**.

Customer already has `customer.manage` for SUPER_ADMIN, ADMIN, and CS. DOC has no row. The proposal adds an explicit DOC view. It does not treat the missing row as that view.

Carrier, Vessel, Voyage, Shipper, and Consignee need new cells. This proposal does not choose key names and does not insert keys.

## 5. DOC view only for Contacts

Proposed cells: DOC **ดู** for Customer Contact, Shipper Contact, and Consignee Contact. SUPER_ADMIN, ADMIN, and CS may view, create, edit, inactivate, and reactivate.

This contradicts binding rule 6 and requirements open question 13 until those are amended. The proposal asks for that amendment. It does not close the question inside the formal matrix.

## 6. History permissions

| History | SUPER_ADMIN | ADMIN | CS | DOC |
|---------|-------------|-------|----|-----|
| Master Change History | View | View | No Access | No Access |
| Master Status History | View | View | No Access | No Access |
| Contact Change History | View | View | No Access | No Access |
| Contact Status History | View | View | No Access | No Access |

No Access is an explicit denial in this proposal, because a missing row is not a denial under the formal matrix. The denial is not seeded.

These four histories are not `security_audit_events`.

## 7. Destination history access

Proposed replacement for **ประวัติ Destination ดู**:

| Role | Formal | Proposed |
|------|--------|----------|
| SUPER_ADMIN | ดู | ดู |
| ADMIN | ดู | ดู |
| CS | ดู | ไม่มี |
| DOC | ดู | ไม่มี |

The seed today stores `view` on `destination_history.view` for all four roles. The proposal changes CS and DOC to deny. SUPER_ADMIN and ADMIN stay view.

**ประวัติ Destination Export** stays **ไม่มี** for all four roles.

## 8. Destination history retention

Proposed rule: Destination history is kept permanently, with no expiry and no deletion through normal application use.

The proposal did not itself edit requirements §6.6. The Destination closure on 3 December 2026 later changed that section. Destination history is permanent. The five-year sentence no longer applies to Destination.

## 9. Impact on keys and guards

Historical impact list from 3 December 2026. It describes the limits of this proposal. It does not describe the current matrix. The current Master and CRM cells are in `docs/requirements/permission-matrix.md`. Phase 2 Spare Space did not add a permission key.

If the proposal is later approved, implementation would need a reviewed permission-data change. This document does not make it.

- DOC `destination.create_update` manage is the conflict a guard would enforce today. A view-only DOC cannot be represented by that manage grant.
- `PermissionGuard` cannot protect a DOC read of Destination, Customer, or history, because it requires manage.
- `destination_history.view` currently allows CS and DOC. The proposal removes that grant.
- New Master, Contact, and history cells have no keys. Adding keys is a matrix and seed change. It is not authorized here.
- Code edit for three Masters is narrower than manage. A future guard must not treat CS `destination.create_update` as permission to edit `DST-` digits, if CG-04 is approved.
- `destination.import_export` and `destination_history.export` stay as seeded.
- Phase 1 auth, refresh tokens, and `security_audit_events` stay unchanged.

## 10. Approval status

Historical conclusion of this proposal: this file was written as a proposal for Formal Design Approval. At that time it said it was not approved and not applied, and that the selected directions inside it remained **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

Current source of truth: `docs/requirements/permission-matrix.md`. The Master and CRM amendments, including Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contact, are recorded there. This proposal is not that source. Phase 2 Spare Space did not introduce a new permission key and did not change the Spare Space view or update cells.
