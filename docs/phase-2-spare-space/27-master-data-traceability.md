# Master Data Requirements Traceability

**Status:** Traceability for the 4 December 2026 consolidation.
**Date:** 4 December 2026

Each row cites the controlling source. Later rows do not erase an earlier source. Where status differs by Master, the Master column says so.

| ID | Requirement | Source | Status | Implementation evidence | Dependency or gap |
|----|-------------|--------|--------|-------------------------|-------------------|
| §6.1 | Eight Master areas. Three CRM Masters are separate. No hard delete. Excel import and export by each Master's rules | `docs/requirements/requirements-and-architecture.md` §6.1 | CONFIRMED as scope. Import procedure is NOT SPECIFIED except Destination | Four Masters only | Import role cells for CRM Masters are absent |
| §6.2 | Customer fields including AFDS code and CS Owners. Format `CUS-000001`. CS edits every Customer. No delete. Duplicate detection named | Requirements §6.2 | CONFIRMED as the original list | `customer.manage` only | FD-R02 selects which fields remain |
| FD-R02 | Keep AFDS code. No V1 AFDS sync. Remove CS Owners. No owner restriction | `26-master-data-decision-register.md` | SELECTED / PENDING FORMAL DESIGN APPROVAL | None | Formal approval before design treats the field list as closed |
| FD-C04 | Super Admin, Admin, and CS edit Customer Code. DOC does not | Same register | SELECTED / PENDING FORMAL DESIGN APPROVAL | No code-edit key | Matrix has no code-edit cell. History viewers stay Super Admin and Admin |
| Customer sequence | Start, continuation, sequence, gaps, and reservations | Same register | SELECTED / PENDING FORMAL DESIGN APPROVAL | None | Reservation store mechanism is still PROPOSED in specification 14 section 12 |
| FD-S29 | Three Customer duplicate outcomes | Register, on MD-13 | SELECTED / PENDING FORMAL DESIGN APPROVAL | None | FD-S28 and FD-S30 remain OPEN |
| MD-13 | Name trim and case-insensitive comparison. Digits-only Tax ID | Specification §6 and MD-14 | SELECTED / PENDING FORMAL DESIGN APPROVAL | None | Does not apply to Shipper or Consignee |
| §6.4 | Separate Shipper and Consignee. `SHP-000001` and `CNE-000001`. No delete | Requirements §6.4 | CONFIRMED | None | |
| CG-01 to CG-08 | Generated Shipper, Consignee, and Destination codes | `14-master-code-generation-specification.md` | SELECTED. Destination IMPLEMENTED | `destination_code_seq`, `destination_code_reservations` | Shipper and Consignee not built. Section 12 store is PROPOSED |
| CG-04 | Only Super Admin and Admin edit Shipper and Consignee codes | Specification §5 and CG-04 | SELECTED / PENDING FORMAL DESIGN APPROVAL | Destination code edit is IMPLEMENTED separately | Not the same as FD-C04 |
| MD-15 to MD-18 | Six-part address | Specification §7 | SELECTED / PENDING FORMAL DESIGN APPROVAL | Not built for CRM Masters | FD-V01 to FD-V03 OPEN |
| §6.3 | Contact fields and one parent. Booking snapshot | Requirements §6.3 | CONFIRMED | None | Snapshot depends on Booking |
| MD-19 to MD-22 | Contact types, duplicates, and parent-inactive lifecycle | Specification §§8, 10, and 11 | SELECTED / PENDING FORMAL DESIGN APPROVAL | None | Parents must exist first |
| FD-P06 | DOC Contact view without edit or history. Booking snapshot follows Booking read | `25-consolidated-permission-review.md` | SELECTED / PENDING FORMAL DESIGN APPROVAL | No Contact key | Matrix still unresolved under question 13 |
| MD-23 and MD-24 | Inactivation warning, two confirmations, reason, retained references | Specification §11 | SELECTED for unbuilt Masters | Built Masters use one confirmation | Count categories OPEN as FD-I05 to FD-I08 |
| FD-I01 | Carrier Vessel count | `19-carrier-master-implementation.md` | IMPLEMENTED for Vessels | `GET /api/v1/carriers/:id/inactivation-preview` | Monthly Pool count absent |
| FD-I02 and D5 | Vessel Voyage count | `22-voyage-master-implementation.md` | IMPLEMENTED | Vessel inactivation locks and counts Voyages | Booking, Cut-off, and allocation counts absent |
| D6 | Voyage one confirmation. No fabricated counts | `21-voyage-master-decision-specification.md` | CONFIRMED and IMPLEMENTED | Voyage inactivate route | FD-I03 OPEN |
| MD-25 to MD-29 | Permanent history outside `security_audit_events` | Specification §12 | SELECTED for unbuilt Masters. IMPLEMENTED for four Masters | `*_field_changes` and reject triggers | CRM history keys are not in the matrix |
| §6.6 | Destination fields, Port Code, permanent history, future import | Requirements §6.6 and `17-destination-master-implementation.md` | CONFIRMED and IMPLEMENTED except import | Destination module and web routes `/destinations` | Import endpoint absent |
| Matrix Destination, Carrier, Vessel, Voyage | View, edit, history, and Destination code edit | `docs/requirements/permission-matrix.md` | CONFIRMED and IMPLEMENTED | Permission migrations and module guards | |
| FD-P04 | DOC Customer view without edit or history | Permission review | SELECTED / PENDING FORMAL DESIGN APPROVAL | No DOC Customer row | Blank matrix cell remains neither allow nor deny |
| FD-P05 | Shipper and Consignee formal cells | Matrix "Not in this matrix" | NOT SPECIFIED in the matrix. MD-02 direction is SELECTED | None | Formal approval required before keys |
| D4 | Booking snapshot of Vessel Code and Voyage Number | `21-voyage-master-decision-specification.md` §10 | OPEN | No Booking model | Kept outside this phase |
| §6.6 import | Destination Create Only import | Requirements §6.6 | CONFIRMED as future specification. Not IMPLEMENTED | `destination.import_export` grant only | FD-T03 OPEN |
| CRM import | Customer, Shipper, Consignee, and Contact import | §6.1 and §6.2 name the capability | NOT SPECIFIED | None | Do not copy the Destination procedure |

## Implementation map for the built Masters

| Master | Schema and migration | API | Web | Tests |
|--------|----------------------|-----|-----|-------|
| Destination | `20261203140000_destination_master` | `apps/api/src/destinations` | `apps/web/src/app/destinations` | `apps/api/test/destinations.e2e-spec.ts` |
| Carrier | `20261203160000_carrier_master` | `apps/api/src/carriers` | `apps/web/src/app/carriers` | `apps/api/test/carriers.e2e-spec.ts` |
| Vessel | `20261203170000_vessel_master` | `apps/api/src/vessels` | `apps/web/src/app/vessels` | `apps/api/test/vessels.e2e-spec.ts` |
| Voyage | `20261203180000_voyage_master` | `apps/api/src/voyages` | `apps/web/src/app/voyages` | `apps/api/test/voyages.e2e-spec.ts` |
| History privileges | `20261203210000_history_runtime_privileges` | Runtime grants and truncate triggers | Not a screen | `apps/api/test/history-security.e2e-spec.ts` |

Customer, Shipper, Consignee, and Contacts have no rows in that map. `customer.manage` is the only related key, in `20261201160000_phase_1b1_permission_foundation`.
