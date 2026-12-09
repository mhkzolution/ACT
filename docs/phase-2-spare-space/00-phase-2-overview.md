# Phase 2 — Spare Space: Overview

**Status:** Monthly Pool, Spare Booking, Reserve, Confirm, Explicit Release, Pre-Confirm Cancellation, Actual Booking linkage with cascade cancellation, voyage replacement (SS-10), and eligible Monthly Pool deletion (SS-15 Option C) are implemented in the working tree. They are not committed and not deployed. Voyage Master still rejects a vessel change. New pools do not write an opening quantity-history row. An eligible pool is deleted through `public.delete_monthly_pool_if_eligible`, and `act_runtime` still has no direct `DELETE` grant. Requirements §6.7 is unchanged. Master and CRM permission amendments are recorded in `docs/requirements/permission-matrix.md`, which remains the permission source of truth. Phase 2 Spare Space added no permission key and did not change the Spare Space cells in that matrix. The paragraphs below this status were written before that implementation and stay as the review record. See `31-phase-2-final-implementation.md`. The earlier design in `32-phase-2-business-decision-review.md` recommended Option B and a direct `DELETE` grant for Option C. Both of those sentences are superseded by the approved decisions recorded there. Freight Booking and Cut-off decisions for the first customer UAT are in `docs/requirements/customer-uat-business-decisions-2026-12-06.md`. They do not change SS-10, SS-15, or the open questions in `12-open-questions.md`.
**Date:** 2 December 2026
**Sources:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, `docs/architecture/phase-1-technical-design.md`, `docs/architecture/phase-1-implementation-plan.md`, and the repository as of this review.

## Purpose

This pack records what Phase 1 actually shipped, which Spare Space rules are already confirmed, which rules are still open, and a technical proposal that can be reviewed before any Spare Space feature is built.

A recommendation in this pack is not a confirmed business rule. Items marked **PENDING CONFIRMATION** stay open. Items marked **PROPOSED** are design choices offered for approval. Items marked **CONFIRMED** are traced to a source in this repository or to the Phase 2 assignment where that assignment restates a rule the repository already supports.

## How to read this pack

| Document | Contents |
|----------|----------|
| `docs/requirements/customer-uat-business-decisions-2026-12-06.md` | Authoritative record of FB-01 through FB-07 and CO-01 through CO-04, approved 6 December 2026. It is outside this Spare Space pack and does not close the open questions below |
| `docs/architecture/customer-uat-technical-design.md` | Technical design for Freight Booking, Cut-off, and the `doc_task.manage` seed gap. It does not close the open questions below |
| `01-existing-system-audit.md` | What the repository contains and what it does not contain |
| `02-business-requirements.md` | Confirmed Spare Space scope and source conflicts |
| `03-business-rules-register.md` | Decision register `SS-01` through `SS-34`, including the 6 December 2026 recovery |
| `04-workflow-and-use-cases.md` | Lifecycles and use cases, with proposed steps labeled |
| `05-technical-architecture.md` | Module, transaction, and integration proposal |
| `06-database-design.md` | Existing entities and proposed entities |
| `07-api-specification.md` | Proposed HTTP contracts |
| `08-authorization-matrix.md` | Role behavior using the existing permission keys |
| `09-ui-ux-specification.md` | Proposed screens on the current UI baseline |
| `10-test-and-acceptance-criteria.md` | Tests that can be written only after the cited decisions |
| `11-development-roadmap.md` | Milestones. Historical: none were implemented by the original pack. Current Spare Space implementation status is in `31-phase-2-final-implementation.md` |
| `12-open-questions.md` | Decisions that need approval, in review order |
| `13-master-data-specification.md` | Master Data Specification v1.0. Selected, pending formal design approval |
| `master-data-specification-review.md` | Consistency review of that specification |
| `14-master-code-generation-specification.md` | Generated codes for Shipper, Consignee, and Destination. Selected, pending formal design approval |
| `master-code-generation-review.md` | Reconciliation review of that specification |
| `15-master-data-permission-reconciliation.md` | Master, Contact, and history reconciliation. Selected cells are pending formal design approval |
| `permission-matrix-amendment-proposal.md` | Historical proposal. Destination cells were already applied when it was written. Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contact cells are now in `docs/requirements/permission-matrix.md`. Phase 2 Spare Space added no permission key |
| `17-destination-master-implementation.md` | Destination decisions, implementation defaults, and technical choices |
| `18-destination-remediation-conflicts.md` | Destination documentation conflicts. Resolved in the Destination closure, including the exhaustion warning |
| `19-carrier-master-implementation.md` | Carrier Master V1. Vessel reference counting is implemented with Vessel Master |
| `20-vessel-master-implementation.md` | Vessel Master V1. Voyage reference counting was added with Voyage Master V1 |
| `21-voyage-master-decision-specification.md` | Voyage decisions. D1, D2, D3, D5, D6, and D7 are confirmed. D4 remains open. D3-A still rejects a Vessel change. SS-10 is CLOSED / IMPLEMENTED in `31-phase-2-final-implementation.md` and is not a Vessel change |
| `22-voyage-master-implementation.md` | Voyage Master V1. Space Allocation enforcement and Booking snapshots are not implemented |
| `master-data-permission-reconciliation-review.md` | Review of that reconciliation |
| `16-final-open-decisions.md` | Unresolved decisions for the final review. Settled rules are not reopened. The 4 December 2026 consolidation records later selections without editing this register |
| `final-open-decisions-review.md` | Count and verification of that register |
| `23-master-data-consolidated-requirements.md` | Consolidated Master and Contact requirements. It does not replace the formal permission matrix |
| `24-master-data-business-rules.md` | Cross-master business rules, with implemented behavior separated from selected rules |
| `25-consolidated-permission-review.md` | Confirmed matrix cells and selected Customer, Shipper, Consignee, and Contact directions |
| `26-master-data-decision-register.md` | Decision register after the 4 December 2026 Business Requirements Review |
| `27-master-data-traceability.md` | Requirement and decision traceability |
| `28-master-data-implementation-readiness.md` | Readiness for Customer, Shipper, Consignee, and Contacts |
| `30-crm-master-implementation.md` | Customer, Shipper, Consignee, and Contact implementation. Spare Space quantity remains blocked |

## Status legend

| Status | Meaning |
|--------|---------|
| CONFIRMED | A cited source already states the rule |
| SELECTED / PENDING FORMAL DESIGN APPROVAL | A direction chosen for this design pack. It is not formal design approval and it is not implementation approval. For Spare Space, the 6 December 2026 confirmation in `03-business-rules-register.md` controls where an older SELECTED sentence differs. Those older sentences stay as traceability |
| PROPOSED | A technical or product option in this pack. It needs approval |
| PENDING CONFIRMATION | The rule is unknown. Implementation must not invent it |

## Assignment name and roadmap name

This review is named **Phase 2 — Spare Space** because that is the name of this assignment.

`docs/requirements/requirements-and-architecture.md` section 13 proposes a different sequence:

- Phase 2 there is Master Data and CRM, including Carrier, Vessel, Voyage, and Destination.
- Phase 3 there is Spare Space Management.
- Phase 4 there is Booking Management.

Decision `SS-21` records that numbering conflict. This pack does not edit the requirements roadmap and does not rename completed Phase 1 work.

## What this review found

**Historical review, kept as the record of what this pack found before the current implementation.** Current implementation status is in `31-phase-2-final-implementation.md`. The paragraphs below are not the current build state.

Phase 1 delivered authentication, user management, and a permission registry. The registry already contains `spare_space.view` and `spare_space.update`. At the time of this review there was no Spare Space table, route, service, or screen.

Destination, Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contacts are implemented. Booking remains unimplemented. `SS-21` is satisfied: a later Spare Space row can reference those masters and must not copy them. At the time of this review there was still no Spare Space quantity table. `monthly_pool_references` stores no quantity.

The repository has no Booking status enum. On 6 December 2026 the owner confirmed the Monthly Pool design, whole container counts for `20GP`, `40DC`, and `40HC`, the allocation key, separate Spare Booking and Actual Booking entities, and the idempotency contract. Requirements §6.7 still describes WC and EC, a Coast Document, and Vessel Tables. Those sentences stay in the requirements document and are not the new design. FD-R01 is not an unresolved conflict between the two models. The same-record conversion previously selected as `SS-22.1` is historical and is not selected. Confirm does not turn a Spare Booking into an Actual Booking. How an Actual Booking becomes linked to an allocation remains open. Explicit Release of a whole Reserved or Confirmed allocation is confirmed and does not require Actual Booking cancellation. These corrections did not, at the time of this review, make the system implementation-ready. At that time, no Spare Space module was implemented. That sentence is not the current status.

## Protection of Phase 1

The 6 December 2026 design update changes files only under `docs/phase-2-spare-space/`. It does not change application code, Prisma schema, or migrations. That pass did not edit the formal permission matrix. The current Master and CRM cells live in `docs/requirements/permission-matrix.md`. Phase 2 Spare Space did not add a permission key.

## Implementation gate

**Historical gate, 6 December 2026, superseded as a current status.** At that date, Package 1, Package 2, and the idempotency contract were confirmed for design and were not implemented. Implementation was waiting for a separate review. Items that the 6 December confirmation left open stay open unless a later approved record closes them. Current implementation status is in `31-phase-2-final-implementation.md`.
