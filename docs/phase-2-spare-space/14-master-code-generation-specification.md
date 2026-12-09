# Master Code Generation Specification

**Status:** SELECTED / PENDING FORMAL DESIGN APPROVAL for the business rules. The database mechanism in section 12 is **PROPOSED**. It is not a selected business rule and it is not implementation approval.
**Date:** 3 December 2026
**Scope:** Shipper, Consignee, and Destination codes.
**Does not change:** Customer Code (`13-master-data-specification.md`, MD-09), Carrier Code, Vessel Code, Voyage Number, the permission matrix, or unrelated Master rules.

## 1. Purpose and scope

This document replaces the earlier direction that Shipper, Consignee, and Destination codes are typed at creation. Creation allocates the next code. A later edit of the numeric portion is a separate selected action.

Requirements §6.4 and §6.6 already show `SHP-000001`, `CNE-000001`, and `DST-000001`. Those formats are the selected formats. The permission matrix is not updated. The permission comparison is in `15-master-data-permission-reconciliation.md`. The reservation store in section 12 stays proposed.

## 2. Business rules

| ID | Rule | Status |
|----|------|--------|
| CG-01 | Each of the three Masters generates its own code. The sequences are independent | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-02 | The first code of each Master is the prefix plus `000001`. Initialization has no existing and no imported rows | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-03 | An allocated number is never reused. Inactivation does not release it. A manual edit does not release the original number. Gaps are accepted | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-04 | Only SUPER_ADMIN and ADMIN may edit a code. CS and DOC cannot. The prefix and the six-digit length do not change. Only the numeric portion changes. A reason is required | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-05 | A failed creation still consumes the sequence value. The value is not returned | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-06 | The original number and a manually chosen future number stay reserved, including after a later edit or inactivation | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-07 | Automatic generation skips reserved numbers. A code already assigned, previously generated, or reserved is rejected. Uniqueness is enforced in the database, not only in application code | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-08 | Admin and Super Admin are warned before the six-digit range is exhausted. Creation stops when no number remains. The prefix and the digit length do not change automatically | SELECTED / PENDING FORMAL DESIGN APPROVAL |

Concurrent creation must not produce duplicate codes. PostgreSQL sequence allocation and a unique constraint are the selected protection. The extra reservation store in section 12 is the proposed way to satisfy CG-06 and CG-07 together. A plain sequence cannot do that alone.

## 3. Code format

| Master | Prefix | Format | Initial code |
|--------|--------|--------|--------------|
| Shipper | `SHP-` | `SHP-` plus six digits | `SHP-000001` |
| Consignee | `CNE-` | `CNE-` plus six digits | `CNE-000001` |
| Destination | `DST-` | `DST-` plus six digits | `DST-000001` |

The stored code is the prefix plus the number padded to six digits. `1` is `SHP-000001`. The highest number is `999999`.

Normalization from `13-master-data-specification.md` still applies: trim the ends and uppercase letters before storage and comparison. A generated code is already in that form. An edit that changes the prefix, the length, or adds a non-digit is rejected.

## 4. Sequence lifecycle

Each Master has its own sequence. It starts at `000001`.

- The next creation takes the next unreserved number.
- A number used for a created row stays reserved after the row is inactivated.
- A number replaced by a manual edit stays reserved.
- A number allocated for a creation that then fails stays consumed.
- The sequence is not moved backward to fill a gap.
- No number is shared across Shipper, Consignee, and Destination. `000001` may exist once in each.

## 5. Manual editing

SUPER_ADMIN and ADMIN may change the numeric portion. CS and DOC may not. This is a proposed permission constraint until the matrix is explicitly changed. It does not remove MD-02 for other fields: CS may still edit a Shipper or Consignee field that is not the code, and DOC remains view-only for the Master. The matrix still lets DOC manage Destination. That conflict stays in `13-master-data-specification.md` section 16. This document does not edit the matrix.

Every accepted edit writes an append-only history row with the old code, the new code, the actor, the timestamp, and the reason. The history row is not `security_audit_events`. Who may view it follows MD-25: SUPER_ADMIN and ADMIN. That viewer rule is already selected and still conflicts with requirements §6.6 for Destination. It is not reopened here.

## 6. Reservation model

Selected meaning:

- Every number that generation allocates is reserved.
- The number on the row before a manual edit stays reserved.
- The number chosen by that edit stays reserved.
- A reservation remains after a later edit or inactivation.
- Generation skips a reserved number.

Proposed store, not a selected table name: one append-only reservation row per Master kind and numeric value, with a unique constraint on that pair. Rows are not updated and not deleted.

## 7. Concurrency behavior

Selected outcome: two concurrent creations never receive the same code.

Proposed behavior:

- Each Master uses its own PostgreSQL sequence. `nextval` allocates a value atomically.
- The unique constraint on the reservation pair, and the unique constraint on the stored code, reject a duplicate that a race still attempts.
- A manual edit and a creation that reach the same number: one commit wins the unique reservation. The other is rejected or moves to the next number. Neither commit writes the same code twice.

## 8. Failure handling

Selected: a sequence value allocated for a creation is consumed even when that creation fails. It is not returned to the sequence. The resulting gap is accepted.

Proposed consequence: the reservation of that allocated value is committed independently of the Master insert. If the Master insert rolls back, the reservation remains, so a later manual edit cannot take the gap. A failed manual edit does not reserve the number it failed to assign. The original number stays reserved because generation reserved it earlier.

## 9. Audit requirements

A successful code edit records old code, new code, actor, timestamp, and reason. The row is append-only. It is not updated or deleted. Retention is permanent, which is MD-28. Historical conflict, superseded: Destination's five-year sentence in requirements §6.6 was a recorded conflict, and this specification did not itself edit §6.6. §6.6 now says Destination history is permanent.

Creation itself does not require a reason. The selected reason rule applies to the edit.

## 10. Database constraints

Selected integrity:

- The stored code is unique inside its Master.
- A code already stored on another row is rejected.
- A previously generated or reserved number is rejected.
- A future number already reserved by a manual edit is rejected.
- The check and the write are atomic in the database.

Proposed constraints: `UNIQUE` on the code column of each Master, `UNIQUE (master_kind, numeric_value)` on the reservation store, and a sequence `MAXVALUE` of `999999` with no cycle. Application checks are additional. They are not the only check.

## 11. Exhaustion behavior

When the six-digit range has no remaining unreserved number, creation of that Master stops. The prefix and the digit length stay as they are. A longer code or a new prefix needs its own later decision.

Admin and Super Admin are warned before exhaustion. For Destination, the 3 December 2026 closure selected the threshold and the channel: warn when fewer than 1,000 unreserved codes remain, on the Destination list and the create response. Exactly 1,000 does not warn. Shipper and Consignee still have no selected remaining-count or channel. Those stay OQ-01 and OQ-02.

## 12. Technical design

**Proposed.** Not a selected business rule.

A plain PostgreSQL sequence is enough to allocate the next integer and to keep a failed `nextval` from returning. It is not enough for three selected rules:

1. It does not remember a future number typed in a manual edit, so a later `nextval` can collide with that number unless something else records it.
2. A reservation inserted in the same transaction as the Master row disappears on rollback, so a failed creation leaves a consumed sequence value that a manual edit could still type. CG-03 and CG-07 say that allocated number is not reused.
3. `nextval` does not skip values by itself.

Proposed mechanism:

1. Three sequences, one per Master, start at 1, maximum `999999`, no cycle.
2. An append-only reservation row for each allocated or manually assigned number.
3. Creation allocates with `nextval`. If that number is already reserved, it is skipped and `nextval` runs again. The first free number is reserved in a commit that survives a later rollback of the Master insert. The Master row is then inserted with the formatted code. If that insert fails, the reservation and the sequence value stay consumed.
4. A manual edit, in one transaction, locks the Master row, rejects a changed prefix or a non-digit, inserts the new reservation, updates the code, and inserts the history row. The old reservation is left in place. If this transaction rolls back, the new reservation rolls back with it.
5. The unique code constraint is the last duplicate guard for both paths.
6. Exhaustion is the sequence refusing the next value, or a skip loop finding no unreserved value at or below `999999`. Creation stops. The prefix and length are not rewritten.

No Prisma model is created by this document.

## 13. Edge cases

| Case | Selected result |
|------|-----------------|
| Two creates at the same time | Different codes |
| Create rolls back | The allocated number is not issued again |
| Inactivate the row | The code stays reserved |
| Edit `SHP-000001` to `SHP-000010` | Both numbers stay reserved. Later generation skips `000010` |
| Edit to a code another row already has | Rejected |
| Edit to a number already reserved | Rejected |
| Edit the prefix or the digit length | Rejected |
| CS or DOC submits a code edit | Rejected. This is not yet a matrix cell |
| Sequence reaches the last free six-digit number | Further creates stop. The format does not grow |
| Customer, Carrier, Vessel, or Voyage | Unchanged by this document |

## 14. Open technical questions

These are not selected.

| ID | Question |
|----|----------|
| OQ-01 | How many remaining numbers trigger the exhaustion warning. Selected for Destination: fewer than 1,000 unreserved codes. Still open for Shipper and Consignee |
| OQ-02 | Where that warning is shown. Selected for Destination: the Destination list and the create response, for Super Admin and Admin. Still open for Shipper and Consignee |
| OQ-03 | How a later Destination import, which requirements §6.6 still describes, reserves codes. Initialization itself has no imported rows. The import feature is not withdrawn and is not designed here |
| OQ-04 | The physical sequence and reservation names. Section 12 proposes the behavior, not approved identifiers |

Customer Code still has no selected initial sequence, concurrency strategy, or statement of whether CS may edit it (OI-03, OI-04, OI-13 in `13-master-data-specification.md`).

## 15. Approval status

The business rules CG-01 through CG-08 are **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

Section 12 is **PROPOSED** for Shipper and Consignee. Formal design approval of that shared design is not granted. Destination code allocation, reservation, and the exhaustion warning are implemented. OQ-01 and OQ-02 are selected for Destination and remain open for Shipper and Consignee. OQ-03 and OQ-04 stay open. They are indexed as FD-T01 through FD-T04 in `16-final-open-decisions.md`.
