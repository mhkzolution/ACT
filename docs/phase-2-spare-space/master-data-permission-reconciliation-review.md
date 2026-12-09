# Master Data and Permission Reconciliation — Review

**Status:** Documentation review. Not formal design approval and not implementation approval.
**Date:** 3 December 2026

## Files inspected

The Phase 2 pack from `00-phase-2-overview.md` through `14-master-code-generation-specification.md`, both Master review files, `implementation-readiness-report.md`, `docs/requirements/permission-matrix.md`, requirements §§6.1–6.8 and §14, and the Phase 1 permission seed. The seed and the formal matrix were not edited.

## Files created or modified

Created:

- `docs/phase-2-spare-space/15-master-data-permission-reconciliation.md`
- `docs/phase-2-spare-space/permission-matrix-amendment-proposal.md`
- `docs/phase-2-spare-space/master-data-permission-reconciliation-review.md`

Cross-references only:

- `docs/phase-2-spare-space/00-phase-2-overview.md`
- `docs/phase-2-spare-space/12-open-questions.md`
- `docs/phase-2-spare-space/13-master-data-specification.md`
- `docs/phase-2-spare-space/14-master-code-generation-specification.md`

## Decisions reconciled

The seven Master field lists, relationships, Active / Inactive behavior, Contact rules, four history types, and CG-01 through CG-08 are restated with the status **SELECTED / PENDING FORMAL DESIGN APPROVAL**. Customer Code was not given the Shipper sequence rules. Carrier, Vessel, and Voyage codes stay manual. The code-generation reservation table stays PROPOSED.

The proposed permission table covers all seven Masters, all three Contact types, all four history types, all four roles, and Destination history.

## Conflicts identified

DOC Destination manage versus View Only. Destination history for CS and DOC versus no access. Five-year retention versus permanent retention. DOC Customer unspecified versus View Only. Missing cells for five Masters and all Contacts. Binding rule 6 versus selected Contact permissions. CS manage keys versus the code-edit limit. `SS-33` still PROPOSED. Requirements §6.7 Coast Document versus the Monthly Pool. AFDS Customer Code and CS Owners versus the selected Customer field list.

## Conflicts not resolved

Historical conclusion of this review on 3 December 2026. It is not the current status. None of those conflicts was closed by choosing the matrix or the selected direction on that date. The formal matrix and §6.6 were not overwritten by this review. The amendment was a separate proposal. Current source: `docs/requirements/permission-matrix.md`. DOC is read-only for Destination. Destination history is permanent, and only Super Admin and Admin may view it. Contact Master is resolved by binding rule 6. Those items do not remain unresolved today. `SS-33`, requirements §6.7, and FD-R02 are not closed by this sentence.

## Missing specifications

Historical snapshot, 3 December 2026: no seeded keys for Carrier, Vessel, Voyage, Shipper, Consignee, Contacts, or the four general history types. No `destination.view` key. `PermissionGuard` cannot express the proposed DOC view. Inactivation reference categories, Customer Code sequence, and the four code-generation technical questions are unspecified. Later Master and Contact cells are in the current permission matrix. This list is not that matrix.

## Open business questions

OI-13 Customer Code editor. Inactivation reference categories. ETD allocation effect. Vessel carrier edit against a Monthly Pool. The field conflicts named above. Every selected cell still needs Formal Design Approval.

## Open technical questions

Customer Code allocation. Postal Code rule source. Exhaustion warning threshold and location. Destination import reservation. Physical sequence names. How a view grant is stored beside `destination.create_update`. Whether no access is stored as deny.

## Approval and implementation

Every selected decision remains **SELECTED / PENDING FORMAL DESIGN APPROVAL**. No application source, Prisma schema, migration, API, frontend, dependency, environment file, or formal permission matrix was changed. No commit or push was made.
