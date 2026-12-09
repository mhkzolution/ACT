# Master Data Specification v1.0 — Review

**Status:** Documentation review. Not formal design approval and not implementation approval.
**Date:** 3 December 2026

## Files inspected

- `docs/phase-2-spare-space/00-phase-2-overview.md` through `12-open-questions.md`
- `docs/phase-2-spare-space/implementation-readiness-report.md`
- `docs/phase-2-spare-space/03-business-rules-register.md`, including the 3 December 2026 Monthly Pool record
- `docs/requirements/requirements-and-architecture.md` §§6.1–6.6, §6.7, §6.8, §13, §14 open questions 6, 7, 8, and 13
- `docs/requirements/permission-matrix.md`
- Phase 1 permission seed references in `implementation-readiness-report.md` and `apps/api/prisma/schema.prisma` were inspected only. They were not edited.

## Files created or modified

Created:

- `docs/phase-2-spare-space/13-master-data-specification.md`
- `docs/phase-2-spare-space/master-data-specification-review.md`

Modified:

- `docs/phase-2-spare-space/00-phase-2-overview.md`, document index only. Its business-requirement text was not changed.

No other design-pack file was rewritten. The business-rules register still says master fields and editors were not decided on 3 December. That sentence is now stale. It is recorded here instead of being silently corrected.

Destination conflicts 1 and 2 below were resolved on 3 December 2026. §6.6 and the permission matrix now give DOC view-only Destination access, permanent Destination history, and history access to Super Admin and Admin only. The findings are kept as the review record.

## Conflicts found

This list is the 3 December 2026 review. The wording of each item is the finding as written that day. Conflicts 1, 2, 9, and 10 were later recorded in `docs/requirements/permission-matrix.md` and the approved Destination and Contact rules. They are not current conflicts. DOC is read-only for Destination and does not manage it. Contact cells exist. Binding rule 6 resolves Contact Master.

1. **DOC and Destination.** Historical finding: the matrix and requirements §6.6 give every role, including DOC, Destination create and edit. MD-02 says DOC is view only for every Master, including Destination.
2. **Destination history audience and retention.** Historical finding: §6.6 lets every role view Destination history and keeps it for five years. MD-25 and MD-28 limit viewers to SUPER_ADMIN and ADMIN and keep history permanently. Current rule: Destination history is permanent, and only Super Admin and Admin may view it.
3. **Code generation.** Reconciled after this review. `14-master-code-generation-specification.md` selects `SHP-000001`, `CNE-000001`, and `DST-000001`. Customer Code remains `CUS-000001`, and its sequence mechanism stays open. Carrier, Vessel, and Voyage codes stay manual.
4. **Customer fields.** §6.2 includes AFDS Customer Code and CS Owners. The new field matrix does not.
5. **Destination import rules.** §6.6 requires unique Port Codes, UN/LOCODE checks, and import/export limits. This specification does not restate them and does not reject them.
6. **Derived carrier status.** MD-07 selects Voyage → Vessel → Carrier. Register `SS-33` is still PROPOSED.
7. **ETD effect.** MD-06 allows an ETD change after allocation and after booking confirmation, with history. Register `SS-12` still has no selected allocation effect. `SS-24` still asks which ETD Spare Space tracks.
8. **Monthly Pool and Coast Document.** The 3 December register replaces the Coast Document quantity model. Requirements §6.7 still describes WC/EC and a Coast Document. This specification uses the pool's Destination rule and does not resolve §6.7.
9. **DOC Contact view.** Historical finding: MD-20 selects DOC view only. Matrix binding rule 6 and open question 13 leave DOC Contact access unresolved. The matrix has no DOC Contact view cell. Current rule: binding rule 6. DOC may view Contacts and Contact details, and may not create, edit, change status, or view Contact history.
10. **Customer DOC.** Historical finding: the matrix marks Customer view and edit for DOC as **ยังไม่ระบุ**. MD-02 selects view only. **ยังไม่ระบุ** is neither a grant nor a denial. Current Customer cells are in the permission matrix.

Agreements that were checked and hold: separate Customer, Shipper, and Consignee; one Contact parent; no Master hard delete; Carrier, Vessel, and Voyage cardinality; Voyage Number unique inside a Vessel; Voyage may be created without ETD; Destination immutable after Monthly Pool creation; `security_audit_events` is not this history.

## Open decisions

OI-01 through OI-23 in the specification. None was closed while writing. In particular, code character sets, the Customer Code sequence, Tax ID countries and length, Postal Code rule data, inactivation reference categories, list behavior, and the Tax ID match with a different Company Name stay open.

## Permission Matrix discrepancies

This table is the 3 December 2026 review snapshot. “Matrix today” means the matrix as this review read it. It is not the current permission matrix. Historical note from this review: the matrix file was not modified by this review. Current cells are in `docs/requirements/permission-matrix.md`. DOC does not manage Destination. Contact cells are not missing.

| Selected direction | Matrix on 3 December 2026 |
|--------------------|--------------|
| DOC views all seven Masters | DOC manages Destination. DOC Customer is unspecified. Carrier, Vessel, Voyage, Shipper, and Consignee editors are outside the matrix |
| DOC views Contacts | Open question 13. No Contact cell |
| Only SUPER_ADMIN and ADMIN view Master, Contact, and Customer Code history | Every role may view Destination history. Other history viewers are unspecified |
| CS manages all seven Masters | CS manages Customer and Destination. CS Master Data is "CRM" without a Carrier, Vessel, or Voyage cell |

Historical finding from this review: Phase 1 already seeds `destination.create_update` as manage for DOC. Implementing MD-02 would require an approved matrix change and a later permission-data change. That change was not made by this review. The 3 December Destination instruction later made DOC read-only for Destination.

## Readiness assessment

Historical conclusion of this review on 3 December 2026: the selected Master rules are in one document and are labeled **SELECTED / PENDING FORMAL DESIGN APPROVAL**. This review found the specification **not ready for formal design approval** and **not implementation-ready**. It said no Master table, route, or screen should be built from this document alone. Destination was later implemented from the 3 December Destination instruction. See `17-destination-master-implementation.md`. This review is not that implementation approval.

## Confirmation

No application source, Prisma schema, migration, API, frontend, dependency, environment file, permission matrix, or Phase 1 behavior was modified. No commit or push was made.
