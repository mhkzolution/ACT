# Destination remediation conflicts

**Status:** Resolved for Destination on 3 December 2026. The sections below record the conflicts found during remediation. The closure updated the cited documents and implemented the exhaustion warning. This file does not change the formal permission matrix.
**Date:** 3 December 2026

The Destination module follows the 3 December 2026 Destination instruction. The corrections below were applied in the closure. Unrelated Master Data rules were not changed.

## 1. History retention

Text found during remediation, not the current rule. `docs/requirements/requirements-and-architecture.md` §6.6 then said history is kept for five years from each change.

Implemented behavior: Destination history is permanent. The permission matrix states that amendment. A database trigger rejects update and delete.

Resolution: §6.6 now says Destination history is permanent. The five-year sentence no longer applies to Destination.

## 2. Who may manage Destination and view history

Text found during remediation, not the current rule. §6.6 then said every role can manage Destination, and every role can view history.

Implemented behavior: DOC can view only. CS can create and edit ordinary fields, inactivate, and reactivate. CS cannot edit the code or view history. DOC cannot view history. The matrix rows dated 3 December 2026 say this.

Resolution: §6.6 now follows the formal permission matrix for Destination. DOC is view-only. CS manages ordinary Destination fields and cannot edit the code or view history. Super Admin and Admin can edit the code and view history.

## 3. UN/LOCODE

Text found during remediation, not the current rule. §6.6 then said that when a Port Code is present, the system must verify UN/LOCODE.

Implemented behavior: the value is trimmed, uppercased, limited to five alphanumeric characters, and its first two characters must equal the Country. The repository has no UN/LOCODE list. This does not prove the code is officially assigned.

Resolution: §6.6 now separates syntax validation, country-prefix validation, and official UN/LOCODE dataset verification. V1 performs syntax and country-prefix validation only. It does not claim official assignment.

## 4. Phase 1 permission table

Text found during remediation, not the current rule. `docs/architecture/phase-1-technical-design.md` then showed a seed table with DOC `destination.create_update` as manage and history view for all four roles. A later paragraph says that table is the Phase 1 seed before the 3 December amendment.

Implemented behavior: the later migration changed those effects. The live seed matches the amended matrix.

Resolution: the table caption now marks that seed as the pre-amendment historical record and points to `docs/requirements/permission-matrix.md`. The old rows were not deleted.

## 5. Import and export

Text found during remediation. The matrix grants Destination import/export to Super Admin and Admin, and denies it to CS and DOC. That permission row is still the current grant. §6.6 also describes Excel and CSV import. The heading is the remediation record, not a second permission rule.

Implemented behavior: no import or export endpoint exists. The permission rows were left unchanged.

Resolution: the permission remains granted. The feature is not implemented. Future implementation is required. No import or export endpoint was added.

## 6. Code exhaustion warning

Resolution: FD-T01 and FD-T02 are selected for Destination. The warning starts when fewer than 1,000 unreserved codes remain. Exactly 1,000 does not warn. Super Admin and Admin see the remaining count on the Destination list and on the create response. CS and DOC do not receive it. Availability uses the sequence position and permanently reserved future numbers. Creation continues while a code remains. Creation stops at DST-999999 with HTTP 409. The prefix, the six-digit format, and the sequence maximum stay unchanged.
