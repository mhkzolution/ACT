# Master Data Implementation Readiness

**Status:** Assessment only. It does not authorize implementation.
**Date:** 4 December 2026
**Scope:** Customer, Shipper, Consignee, and Contacts. Destination, Carrier, Vessel, and Voyage are not redesigned. Voyage D4 stays outside this phase and remains **OPEN**.

Selected means the rule can be cited in a technical design. It does not mean the design is approved or that coding may start. Formal design approval is still required. A blank permission-matrix cell blocks seeding a grant or a denial.

## 1. Customer

Ready to carry into technical design, as **SELECTED / PENDING FORMAL DESIGN APPROVAL**:

- Field list after FD-R02: ACT Customer Code, Company Name, optional Tax ID, structured address, optional phone and email, status, Contacts, and AFDS Customer Code stored only. No CS Owners and no owner restriction.
- Code format, start, continuation, PostgreSQL sequence, accepted gaps, and reservations.
- FD-C04 editors, with history still limited to Super Admin and Admin.
- FD-P04 DOC view without edit or history.
- FD-S29 duplicate outcomes and MD-14 digit normalization.
- Active and Inactive, no delete, reason on change, permanent history.
- Two confirmations and a reason, from MD-24. The one-confirmation behavior of the built Masters is not reused.

Not ready, and still blocking a complete inactivation and address design:

- FD-I05 and FD-I08. The warning must show counts by type, and no source names the Customer types or whether inactive children and history rows are included. The design can reserve the warning interaction. It cannot honestly list the count categories.
- FD-V01, FD-V02, and FD-V03. The address requires a country-specific Postal Code check, and the rule source is open. A country without a Postal Code rule is open.

Open and not blocking the core record design:

- FD-S28 and FD-S30. The design can store digits without inventing a country format or a length. A later decision can add either constraint.
- Import. It is **NOT SPECIFIED** and stays a later slice.
- List search, sort, and pagination.

Reusable implementation, without copying its code-edit permission:

- Destination sequence and reservation behavior as evidence that a PostgreSQL sequence plus a reservation record can preserve used and edited codes.
- Field-history table shape, append-only trigger, and separate history permission from Destination, Carrier, Vessel, and Voyage.
- Optimistic `version`, reason required on change but not on first create, and HTTP conventions from those modules.

`customer.manage` must not be treated as DOC view, as history view, or as a decided code-edit key until the matrix is formally amended.

## 2. Shipper

Ready to carry into technical design:

- Separate Master, `SHP-` plus six digits, CG-01 through CG-08, structured address, optional Tax ID, phone, and email, status, and Contacts.
- Code edit by Super Admin and Admin only. CS edits other fields. DOC view only. These are selected and not matrix cells.
- No Customer duplicate rule.
- Same inactivation procedure and same open count categories, FD-I06 and FD-I08.

Blocking:

- Formal permission cells, FD-P05. Technical design may name the intended keys. Seeding them is not allowed while the matrix cells are absent.
- The same Postal Code and reference-count gaps as Customer.

Customer FD-C04 must not be copied onto Shipper.

## 3. Consignee

The same readiness as Shipper, with prefix `CNE-` and FD-I07. Consignee is not a Shipper and not a Customer. No additional Consignee-only rule is selected.

## 4. Contacts

Depends on Customer, Shipper, and Consignee. A Contact cannot be designed as a standalone Master. The parent link is part of the record.

Ready to carry into technical design:

- Three types, exactly one parent of the matching type, the §6.3 field list, MD-21 duplicates, and MD-22 lifecycle.
- FD-P06 for DOC, plus Super Admin, Admin, and CS management, and history for Super Admin and Admin only.
- Reason, permanent history, and the two-confirmation status change from the Contact section of specification §11.

Blocking:

- The parent Masters' identity and Active state, because reactivation and new use depend on the parent being Active.
- FD-P06 is not a matrix cell. The same seeding restriction as Shipper applies.
- FD-I05 through FD-I08, if Contact rows are one of the parent inactivation categories. That inclusion is not decided.

Not blocking:

- Booking Contact snapshot. It is a Booking rule. The Contact Master must not overwrite a snapshot. Building the snapshot waits for Booking.
- Email and phone format beyond the duplicate comparison.

## 5. What stays untouched

- Destination, Carrier, Vessel, and Voyage behavior, grants, and screens.
- Voyage D4 and the absence of a Booking snapshot.
- The formal permission matrix.
- Destination import, which remains specified and unbuilt.
- Spare Space quantity conflicts, including FD-R01.

## 6. Approval still required before coding

1. Formal design approval of the selected Customer, Shipper, Consignee, and Contact rules in `26-master-data-decision-register.md`.
2. A matrix amendment for FD-P04, FD-P05, and FD-P06. Until then, blank cells stay blank.
3. A decision on Postal Code rule source and countries without a Postal Code, or an explicit statement that technical design may stop at "required text plus alpha-2" and leave the country check unimplemented.
4. The inactivation categories for Customer, Shipper, Consignee, and whether Contacts and future Bookings are counted.
