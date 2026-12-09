# Consolidated Permission Review

**Status:** Review only. `docs/requirements/permission-matrix.md` was not modified.
**Date:** 4 December 2026
**Formal source:** the permission matrix confirmed 1 December 2026, with Destination, Carrier, Vessel, and Voyage cells added or amended on 3 December 2026.
**Selected directions:** `13-master-data-specification.md` §§8–9 and the 4 December 2026 review. A selected direction is not a matrix cell.

Binding rule 4 of the matrix still applies. **ยังไม่ระบุ** is neither a grant nor a denial. A missing cell is not stored as allow or deny.

## 1. Confirmed and implemented

These cells are in the formal matrix and in the permission seed.

| Action | Super Admin | Admin | CS | DOC | Keys | Evidence |
|--------|-------------|-------|----|-----|------|----------|
| Destination view | View | View | View | View | `destination.view` | Matrix. `destination.guards.ts` |
| Destination create and ordinary edit | Manage | Manage | Manage | Deny | `destination.create_update` | Matrix. DOC effect updated in `20261203140000_destination_master` |
| Destination code edit | Manage | Manage | Deny | Deny | `destination.code_update` | Matrix. Separate from ordinary edit |
| Destination history view | View | View | Deny | Deny | `destination_history.view` | Matrix |
| Destination history export | Deny | Deny | Deny | Deny | `destination_history.export` | Matrix. No endpoint |
| Destination import and export | Manage | Manage | Deny | Deny | `destination.import_export` | Matrix. No endpoint |
| Carrier view | View | View | View | View | `carrier.view` | Matrix |
| Carrier create and edit | Manage | Manage | Manage | Deny | `carrier.create_update` | Matrix. Code edit is not included because the code is immutable |
| Carrier history view | View | View | Deny | Deny | `carrier_history.view` | Matrix |
| Vessel view, create and edit, history | Same pattern as Carrier | | | | `vessel.view`, `vessel.create_update`, `vessel_history.view` | Matrix. Ordinary edit includes Vessel Code. It does not include changing Carrier |
| Voyage view, create and edit, history | Same pattern as Carrier | | | | `voyage.view`, `voyage.create_update`, `voyage_history.view` | Matrix. Ordinary edit includes Voyage Number. It does not include changing Vessel |

DOC is read-only for these four Masters and can still manage Cut-off. That exception is **CONFIRMED** in matrix binding rule 3. Super Admin has its own manage or view grants. It does not inherit a deny.

The generic `PermissionGuard` still requires `manage`. The four Masters use module guards that call `allows` with `view` or `manage`. That split is **IMPLEMENTED** for those modules. It is not a new permission key.

## 2. Customer

Formal matrix today:

| Cell | Super Admin | Admin | CS | DOC | Status |
|------|-------------|-------|----|-----|--------|
| Customer view and edit everyone | Manage | Manage | Manage | **ยังไม่ระบุ** | **CONFIRMED** for the three manage cells. DOC is **OPEN** in the matrix |
| Code edit | No cell | No cell | No cell | No cell | **NOT SPECIFIED** in the matrix |
| History | No cell | No cell | No cell | No cell | **NOT SPECIFIED** in the matrix |
| Import and export | Listed under "Not in this matrix" | | | | **NOT SPECIFIED** |

Seeded key: `customer.manage` is manage for Super Admin, Admin, and CS. There is no DOC row. There is no `customer.view`, `customer.code_update`, or `customer_history.view`.

Selected on 4 December 2026, **SELECTED / PENDING FORMAL DESIGN APPROVAL**, and not written into the matrix:

| ID | Direction |
|----|-----------|
| FD-P04 | DOC may view Customer and Customer details. DOC may not create, edit, edit Customer Code, inactivate, reactivate, or view Customer history |
| FD-C04 | Super Admin, Admin, and CS may edit Customer Code. DOC may not |
| MD-25 | Super Admin and Admin may view Customer history and Customer Code history. CS is not a viewer under this selected rule |

FD-C04 and the current `customer.manage` grant agree that CS may edit. They do not agree that `customer.manage` is the code-edit key, because the matrix has no code-edit cell. Destination required a separate key. Whether Customer Code edit stays inside `customer.manage` or becomes a separate key is a technical-design choice after formal approval. It is not decided here.

FD-P04 conflicts with the matrix only in the sense that the matrix has no DOC view cell. The matrix does not deny DOC. The selected direction would add an explicit view cell. Until that amendment, DOC Customer access stays **ยังไม่ระบุ**. This is recorded as FD-P04 status **SELECTED / PENDING FORMAL DESIGN APPROVAL**, with the formal cell still **OPEN**. It is not classified as a resolved conflict.

## 3. Shipper and Consignee

The matrix says which roles edit Shipper and Consignee, beyond Admin Master Data duty and CS CRM duty, is not in the matrix. No keys exist.

Selected and not approved, from MD-02, MD-10, MD-11, and CG-04:

- Super Admin, Admin, and CS may create, edit other fields, inactivate, and reactivate.
- DOC may view only.
- Only Super Admin and Admin may edit the generated code.
- Only Super Admin and Admin may view history.

Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL**. Formal cells: **NOT SPECIFIED**. FD-P05 remains the open matrix amendment. No application behavior is implied.

## 4. Contacts

Requirements open question 13 and matrix binding rule 6 leave DOC Contact management unresolved. No Contact key exists.

Selected on 4 December 2026 as FD-P06, **SELECTED / PENDING FORMAL DESIGN APPROVAL**:

- DOC may view the Contacts Master and Contact details.
- DOC may not create, edit, change status, or delete Contacts.
- DOC may not view Contact history.
- DOC may view a Contact Snapshot inside Booking according to the Booking read-only permission.

The Booking half depends on Booking, which is not implemented. Booking view for DOC is already **CONFIRMED** as view. Booking edit for DOC is **CONFIRMED** as no. The snapshot rule does not grant Contact Master edit rights.

Specification §8 also says Super Admin, Admin, and CS manage Contacts and only Super Admin and Admin view Contact history. That wider selected table is unchanged. FD-P06 decides the DOC row that question 13 left open, and it still requires formal matrix approval before it can be seeded.

## 5. What this review does not change

- No cell in `docs/requirements/permission-matrix.md`.
- No permission seed and no guard.
- Cut-off, Booking, Spare Space, Users, and security keys.
- The implemented Destination, Carrier, Vessel, and Voyage grants.
