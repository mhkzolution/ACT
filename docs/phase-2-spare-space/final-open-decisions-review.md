# Final Open Decisions — Review

**Status:** Documentation review. Not formal design approval and not implementation approval.
**Date:** 3 December 2026

## Source documents inspected

`docs/phase-2-spare-space/00-phase-2-overview.md` through `15-master-data-permission-reconciliation.md`, the three review files, `permission-matrix-amendment-proposal.md`, `implementation-readiness-report.md`, `docs/requirements/permission-matrix.md`, and requirements §§6.1–6.8, §6.10, §13, and §14. The formal matrix was not edited.

## Final decision IDs

`16-final-open-decisions.md` uses FD-C01–FD-C04, FD-T01–FD-T05, FD-V01–FD-V03, FD-I01–FD-I08, FD-R01–FD-R02, FD-P01–FD-P10, and FD-S01–FD-S38.

## Counts

| Class | Count | IDs |
|-------|------:|-----|
| Unresolved business decisions | 52 | FD-C01–FD-C04, FD-V01–FD-V03, FD-I01–FD-I08, FD-S01–FD-S14, FD-S16–FD-S38 |
| Permission conflicts | 8 | FD-P01–FD-P08 |
| Requirement conflicts | 2 | FD-R01, FD-R02 |
| Technical open questions | 7 | FD-T01–FD-T04, FD-S15, FD-P09, FD-P10 |
| Proposed mechanism, not a business rule | 1 | FD-T05 |

FD-P09 and FD-P10 are open technical consequences of the permission conflicts. They are not additional permission conflicts.

## Contradictions that remained on 3 December 2026

These are the contradictions this review found on that date. They are not a statement of current Destination or Contact policy.

- Requirements §6.7 Coast Document and the selected Monthly Pool, FD-R01. §6.7 keeps that Coast Document text. It is not the Spare Space implementation structure.
- Requirements §6.2 AFDS Customer Code and CS Owners against the selected Customer fields, FD-R02. FD-R02 stays open.
- Historical conflict on that date: the formal matrix against the selected DOC, history, and code-edit direction, FD-P01–FD-P08. Current Destination rule: DOC is read-only for Destination. Destination history is permanent and is limited to Super Admin and Admin. The current cells are in `docs/requirements/permission-matrix.md`. Five-year Destination history is not the current rule.
- Historical conflict on that date: requirements §6.6 five-year Destination history against permanent retention, FD-P03. Current rule: permanent Destination history.
- Register `SS-33` is still PROPOSED while MD-07 selects a derived Voyage carrier.
- `12-open-questions.md` had described Pre-Confirm cancellation as undefined. That sentence was corrected. The selected release rule in `03-business-rules-register.md` stands.

## Decisions the evidence cannot close

Historical list from this 3 December 2026 review: Customer sequence start, failed-allocation behavior, and CS code edit. The exhaustion threshold, warning channel, import reservation, and sequence names. Postal Code rule source, check type, and unsupported countries. Which documented relationships are counted before inactivation. The Coast Document versus Monthly Pool choice, and whether AFDS Customer Code and CS Owners stay. Every permission cell in FD-P01–FD-P08. The Spare Space items in section G. Destination DOC access, Destination history viewers, and permanent Destination retention were later recorded in the permission matrix and requirements §6.6. FD-R02 and the §6.7 Coast Document text are not closed here.

No recommendation in the register was marked selected.

## Settled decisions

The register's section H lists the decisions that were not asked again. They remain **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

## Confirmation

No application source, Prisma schema, migration, API, frontend, dependency, environment file, or formal permission matrix was changed. No commit or push was made.
