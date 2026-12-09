# Master Data Decision Register

**Status:** Register after the 4 December 2026 Business Requirements Review. It does not edit `16-final-open-decisions.md` and it does not grant formal design approval.
**Date:** 4 December 2026

An ID that this register marks **SELECTED / PENDING FORMAL DESIGN APPROVAL** keeps that status until a later formal approval. The historical wording in specification §5 that left Customer sequence and CS code edit open is superseded for status by the rows below. The old sentences remain in the source file.

## 1. Preserved from the 4 December 2026 review

| ID | Decision | Status | Source of the selection |
|----|----------|--------|-------------------------|
| FD-C04 | Super Admin, Admin, and CS may edit Customer Code. DOC may not | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review. History view stays Super Admin and Admin only, specification §5 |
| FD-R02 | Keep AFDS Customer Code. It is not the ACT code. No AFDS integration in V1. Remove CS Owners. No individual owner, no owner assignment, and no owner-based restriction. CS jointly manages Customers | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review. Requirements §6.2 still lists both fields. The conflict is closed by this selection |
| FD-P04 | DOC may view Customer and details. DOC may not create, edit, edit the code, inactivate, reactivate, or view Customer history | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review. The formal matrix cell is still absent |
| FD-P06 | DOC may view Contacts and details. DOC may not create, edit, change status, or delete. DOC may not view Contact history. DOC may view a Contact Snapshot in Booking under the Booking read-only permission | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review. Open question 13 is the prior gap. The matrix is unchanged |
| FD-S29 | Both Tax ID and Company Name match: block. Missing Tax ID and matching name: warning and continue. Matching Tax ID and different name: warning, manual review, and continue after confirmation | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review, on top of MD-13 |
| Customer sequence | `CUS-` plus six digits. Start at `CUS-000001` when none exist. Continue after the highest existing number when some exist. PostgreSQL sequence. Failed-create gaps are accepted. Used and reserved codes are not reused. Original and edited codes stay reserved | SELECTED / PENDING FORMAL DESIGN APPROVAL | 4 December 2026 review. This is the preserved Customer sequence rule. FD-C01, FD-C02, and FD-C03 are not reopened |

## 2. Preserved from earlier selected or confirmed work

| ID | Decision | Status |
|----|----------|--------|
| MD-01 | Active and Inactive. No hard delete | SELECTED for the seven-Master statement. IMPLEMENTED for the four built Masters |
| MD-10 and MD-11 | Shipper and Consignee are separate Masters with `SHP-` and `CNE-` plus six digits and a structured address | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| CG-01 to CG-08 | Shipper, Consignee, and Destination generation, reservation, and exhaustion | SELECTED / PENDING FORMAL DESIGN APPROVAL. Destination generation is IMPLEMENTED |
| CG-04 | Only Super Admin and Admin edit Shipper and Consignee codes | SELECTED / PENDING FORMAL DESIGN APPROVAL. Not changed by FD-C04 |
| MD-15 to MD-18 | Six-part address, alpha-2 country, text Postal Code, trim ends only, no external lookup | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| MD-19 to MD-22 | Contact ownership, fields, duplicates, and parent-inactive behavior | SELECTED / PENDING FORMAL DESIGN APPROVAL |
| MD-23 and MD-24 | Inactivation allowed while references exist. Counts by type, no full list, two confirmations, and a reason | SELECTED / PENDING FORMAL DESIGN APPROVAL for Masters that do not already have a confirmed procedure |
| MD-25 to MD-29 | Permanent append-only field and status history, not the security audit table. Viewers are Super Admin and Admin | SELECTED for Customer, Shipper, Consignee, and Contacts. IMPLEMENTED for the four built Masters |
| D1, D2, D3, D5, D6, D7 | Voyage Number, permissions, fixed Vessel, Voyage counts on Vessel inactivation, one confirmation for Voyage, and ETD storage | CONFIRMED and IMPLEMENTED |
| Destination, Carrier, Vessel, Voyage matrix cells | As in the formal matrix | CONFIRMED and IMPLEMENTED |

## 3. Inactivation categories

The procedure in section 2 is the historical rule. The categories are a separate question. No source names the exact Customer, Shipper, Consignee, or Contact reference set.

| ID | What is known | What is missing | Status |
|----|---------------|-----------------|--------|
| FD-I01 | Carrier inactivation counts every Vessel, Active and Inactive | Monthly Pool carrier references. No table | IMPLEMENTED for Vessels. Monthly Pool count is not implemented |
| FD-I02 | Vessel inactivation counts every Voyage, Active and Inactive. History rows are not counted | Booking, Cut-off, and allocation | IMPLEMENTED for Voyages |
| FD-I03 | Voyage relationships named in the requirements are Bookings, Cut-off, Spare Booking, and a possible Monthly Pool allocation | Which of those are counted. None of the tables exist. D6 does not invent a count | OPEN |
| FD-I04 | Destination V1 counts Active and Inactive Monthly Pool reference rows | A Booking-to-Destination count is not selected | OPEN beyond the implemented pool-reference count |
| FD-I05 | Customer relationships named in the documents are Contacts and Bookings | Which are counted, and whether inactive children or history rows count | OPEN |
| FD-I06 | Shipper relationships named are Contacts and Bookings | Same gap | OPEN |
| FD-I07 | Consignee relationships named are Contacts and Bookings | Same gap | OPEN |
| FD-I08 | History is retained. Inactive children remain | Whether they are included in the count | OPEN |

The built Masters use one confirmation. That is **CONFIRMED** for Destination, Carrier, Vessel, and Voyage. Voyage D6 says this did not close MD-24 for Masters that are not implemented. Customer, Shipper, Consignee, and Contacts therefore keep two confirmations as **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

## 4. Still open or unspecified

| ID | Subject | Status |
|----|---------|--------|
| D4, open question 8, FD-S33 | What a Vessel Code or Voyage Number edit does to a Booking snapshot | OPEN. Outside this Master Data phase. No Booking snapshot was built |
| FD-V01, FD-V02, FD-V03 | Postal Code rule source, the kind of check, and a country with no Postal Code rule | OPEN |
| FD-S28, FD-S30 | Whether digit-only Tax IDs fit the countries ACT serves, and Tax ID length | OPEN. They do not reopen FD-S29 |
| FD-S32, OI-10, OI-23 | Contact and Master email or phone formats beyond the selected comparisons and the Carrier V1 format checks | OPEN |
| FD-S31, OI-09 | List search, sort, pagination, and default Master status visibility | OPEN. The Contact hide-until-requested rule is selected |
| FD-P05 | Formal Shipper and Consignee matrix cells | NOT SPECIFIED in the matrix. The MD-02 direction is selected and not approved |
| FD-T03 | Later Destination import against reserved numbers | OPEN |
| Customer, Shipper, Consignee, and Contact import | Template, preview, duplicate review, partial success, parent resolution, and transaction boundary | NOT SPECIFIED |
| FD-R01 | Monthly Pool versus requirements §6.7 WC/EC | CONFLICT for Spare Space. It does not block these Masters |

## 5. Conflicts and how they stand

| ID | Both positions | Current standing |
|----|----------------|------------------|
| FD-R02 | §6.2 lists AFDS Customer Code and CS Owners. Specification §3 omitted them | Closed as a selection, not yet as formal design approval. AFDS code stays. CS Owners are removed. V1 has no AFDS integration |
| FD-P04 | Matrix DOC Customer cell is **ยังไม่ระบุ**. The review selects DOC view without edit or history | Selection pending matrix approval. The blank cell is still neither allow nor deny |
| FD-P06 | Open question 13 and binding rule 6 leave DOC Contacts unresolved. The review selects DOC view without edit or history | Selection pending matrix approval |
| MD-24 versus D6-A | Two confirmations in the specification. One confirmation in the four built Masters | Not a conflict inside one Master. The built Masters are confirmed at one confirmation. The unbuilt Masters keep the selected two-confirmation procedure |
| FD-C04 versus CG-04 | CS may edit Customer Code. CS may not edit Shipper, Consignee, or Destination codes | Intentional difference. Neither rule is copied onto the other |
