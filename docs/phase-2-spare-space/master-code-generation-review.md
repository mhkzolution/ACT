# Master Code Generation — Review

**Status:** Documentation review. Not formal design approval and not implementation approval.
**Date:** 3 December 2026

## Files created and modified

Created:

- `docs/phase-2-spare-space/14-master-code-generation-specification.md`
- `docs/phase-2-spare-space/master-code-generation-review.md`

Modified:

- `docs/phase-2-spare-space/00-phase-2-overview.md`, document index only
- `docs/phase-2-spare-space/13-master-data-specification.md`, Shipper, Consignee, and Destination code direction only
- `docs/phase-2-spare-space/12-open-questions.md`, a pointer to the new specification and the questions it leaves open
- `docs/phase-2-spare-space/master-data-specification-review.md`, the outdated code-generation conflict paragraph

Not modified: the permission matrix, requirements document, business-rules register, application source, Prisma schema, migrations, API, frontend, dependencies, and environment files.

## Decisions reconciled

Shipper, Consignee, and Destination codes are no longer manual at creation. They are generated as `SHP-000001`, `CNE-000001`, and `DST-000001`, with independent sequences, no reuse, and numeric edits limited to SUPER_ADMIN and ADMIN. That matches requirements §6.4 and §6.6.

Customer Code is unchanged. Its sequence and the question of whether CS may edit it stay open. Carrier, Vessel, and Voyage codes stay manual.

## Conflicts resolved

The manual-entry sentences in `13-master-data-specification.md` for those three codes contradicted §6.4 and §6.6. Those sentences now point at the generated formats. OI-14 and OI-15 are closed as conflicts. They are not marked formally approved.

These conflicts were left in place at the time of this review. The Destination closure on 3 December 2026 resolved both: DOC is view-only for Destination, and Destination history is permanent and limited to Super Admin and Admin.

- At review time, DOC still managed Destination in the permission matrix.
- At review time, Destination history was still five years and visible to every role in requirements §6.6, and permanent and limited to SUPER_ADMIN and ADMIN in the Master specification.
- §6.6 import is not designed into code reservation. Initialization has no imported rows. OQ-03 records the gap.

## Remaining technical questions

OQ-01 and OQ-02 were selected for Destination on 3 December 2026 and remain open for Shipper and Consignee. OQ-03 import reservation and OQ-04 physical names stay open. A plain PostgreSQL sequence cannot store a future manual reservation or keep a reservation after the Master insert rolls back. Destination implements that reservation behavior. The shared reservation store in section 12 stays proposed for Shipper and Consignee.

## Business rules still pending formal approval

CG-01 through CG-08, and the Master Data decisions they rely on, remain **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

## Confirmation

No application code or database artifact was changed. No commit or push was made. Documentation consolidation is not implementation.
