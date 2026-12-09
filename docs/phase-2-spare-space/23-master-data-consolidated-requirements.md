# Master Data Consolidated Requirements

**Status:** Consolidation for Business Requirements Review. It does not grant formal design approval or implementation approval.
**Date:** 4 December 2026
**Formal permission source:** `docs/requirements/permission-matrix.md`. This file does not change it.
**Selected specification:** `13-master-data-specification.md`. Its status remains **SELECTED / PENDING FORMAL DESIGN APPROVAL** except where a later confirmed implementation document says otherwise.
**Historical open register:** `16-final-open-decisions.md` is unchanged. Selections made in the 4 December 2026 review are recorded in `26-master-data-decision-register.md`.

## 1. How to read this consolidation

| Status | Meaning |
|--------|---------|
| CONFIRMED | Stated by the requirements document or the formal permission matrix, or confirmed by a named user decision that was then implemented |
| SELECTED / PENDING FORMAL DESIGN APPROVAL | Chosen in the design pack or in the 4 December 2026 review. Not formal design approval and not implementation approval |
| OPEN | No source decides it |
| CONFLICT | Two sources still disagree. This consolidation does not pick a winner |
| NOT SPECIFIED | The source names the subject and does not define the rule |
| IMPLEMENTED | Present in the current API, schema, or screens |
| VERIFIED | Checked against the cited implementation document or module |

Implemented does not mean formally approved. Selected does not authorize coding. A blank permission-matrix cell is neither allow nor deny.

## 2. Masters and Contacts

Requirements §6.1 names eight Master Data areas: Customer, Contact, Shipper, Consignee, Carrier, Vessel, Voyage, and Destination. Customer, Shipper, and Consignee are separate tables. A Contact belongs to exactly one of those three. Carrier, Vessel, Voyage, and Destination do not own Contact records. Carrier Contact Name is a field on Carrier, not a Contact. Source: requirements §6.1 and §6.3; specification §2 and §4. Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL** for the Contact ownership rule. The separation of the three CRM Masters is **CONFIRMED** in §6.1 and §6.4.

Hard deletion is not used. Active and Inactive are the lifecycle. Source: §6.1, §6.2, §6.4, §6.6, and MD-01. Status: **CONFIRMED** for Customer, Shipper, Consignee, and Destination in the requirements text. **SELECTED / PENDING FORMAL DESIGN APPROVAL** as the shared seven-Master rule in MD-01. **IMPLEMENTED** and **VERIFIED** for Destination, Carrier, Vessel, and Voyage.

## 3. Customer

Source positions:

- Requirements §6.2 lists Customer Code, Company Name, Tax ID, Status, AFDS Customer Code, CS Owners, and Contacts. The code format is `CUS-000001`. CS may view and edit every Customer, not limited by owner. There is no delete. Import, export, and duplicate detection by Tax ID and Company Name are named.
- Specification §3 and MD-09 through MD-15 select Company Name, optional Tax ID, structured address, optional phone and email, and status. That field list omits AFDS Customer Code and CS Owners. Specification §5 left the first number, failed allocation, and CS code edit open.

4 December 2026 review, all **SELECTED / PENDING FORMAL DESIGN APPROVAL**:

| ID | Selected rule |
|----|----------------|
| FD-R02 | Keep AFDS Customer Code for a possible later AFDS integration. It is not the ACT Customer Code. V1 does not integrate or synchronize with AFDS. Remove CS Owners. Customer has no individual owner. CS jointly manages Customer records. There is no owner assignment and no owner-based access restriction |
| FD-C04 | Super Admin, Admin, and CS may edit Customer Code. DOC may not |
| FD-S29 | Tax ID and Company Name both match: block. Missing Tax ID and matching Company Name: warning, and creation may continue. Matching Tax ID and a different Company Name: warning plus manual review, and creation may continue after the user reviews and confirms |
| Customer sequence | Format `CUS-` plus six digits. When no codes exist, start at `CUS-000001`. When codes exist, continue after the highest existing number. Use a PostgreSQL sequence. A gap after a failed create is accepted. A used or reserved code is not reused. The original code and an edited code stay reserved |

Company Name comparison in MD-13 remains trim and case-insensitive. Tax ID normalization in MD-14 remains digits only after separators and whitespace are removed. Alphanumeric Tax IDs are outside that direction. Tax ID length and the countries ACT serves stay **OPEN** as FD-S30 and FD-S28. Those two do not reopen FD-S29.

DOC Customer access is FD-P04 in `25-consolidated-permission-review.md`. Customer history viewers are not changed by FD-C04: specification §5 and §12 still limit Customer Code history and Master history to Super Admin and Admin. That viewer rule is **SELECTED / PENDING FORMAL DESIGN APPROVAL**. It is not a matrix cell.

No Customer model, route, or screen exists. Evidence: no `customer` module under `apps/api/src` and no Customer route under `apps/web/src/app`. The only implementation evidence is the Phase 1 key `customer.manage` in `apps/api/prisma/migrations/20261201160000_phase_1b1_permission_foundation/migration.sql`, granted manage to Super Admin, Admin, and CS. DOC has no row. Status of that key: **IMPLEMENTED**. It does not implement FD-C04, FD-P04, or FD-R02.

## 4. Shipper and Consignee

Requirements §6.4 states separate Masters, codes `SHP-000001` and `CNE-000001`, Active and Inactive, no delete, and Booking selection from the Master only.

Specification §3 gives both the same selected fields: generated code, required Company Name, optional Tax ID, required structured address, optional phone and email, and required status. Customer duplicate detection does not apply. Source: specification §6, which limits that detection to Customer.

Code rules CG-01 through CG-08 in `14-master-code-generation-specification.md` are **SELECTED / PENDING FORMAL DESIGN APPROVAL**. They include independent sequences, start at `000001`, no reuse, reserved original and future numbers, accepted gaps, exhaustion without a format change, and code edit by Super Admin and Admin only. CS and DOC cannot edit those codes. CS may edit the other fields under MD-02. The reservation table in specification 14 section 12 stays **PROPOSED**. FD-C04 does not transfer to Shipper or Consignee.

No Shipper or Consignee permission key, model, API, or screen exists. Formal matrix cells are absent. Status: **NOT SPECIFIED** in the matrix, and **SELECTED / PENDING FORMAL DESIGN APPROVAL** as the MD-02 direction. See `25-consolidated-permission-review.md`.

## 5. Carrier, Vessel, Voyage, and Destination

These four are not redesigned here. Authoritative implementation records:

| Master | Record | Status |
|--------|--------|--------|
| Destination | `17-destination-master-implementation.md` and requirements §6.6 as amended 3 December 2026 | **IMPLEMENTED** and **VERIFIED** for Master V1. Import is specified and not built |
| Carrier | `19-carrier-master-implementation.md` | **IMPLEMENTED** and **VERIFIED** for Carrier V1. Monthly Pool carrier counts are not implemented |
| Vessel | `20-vessel-master-implementation.md` and Voyage D5 in `22-voyage-master-implementation.md` | **IMPLEMENTED** and **VERIFIED**. Booking snapshot effect is D4 and stays **OPEN** |
| Voyage | `21-voyage-master-decision-specification.md` and `22-voyage-master-implementation.md` | D1, D2, D3, D5, D6, and D7 are **CONFIRMED** and **IMPLEMENTED**. D4 is **OPEN** |

Voyage D4 asks what a Vessel Code edit does to a future Booking snapshot. Voyage Master V1 built no Booking fields. D4 stays outside this Master Data phase. Its relationship to Booking Snapshot remains **OPEN / PENDING USER DECISION**.

## 6. Contacts

Requirements §6.3 lists Contact Name, Position, Department, Phone, Mobile, Email, Notes, and Status. One Contact belongs to one Customer, Shipper, or Consignee. Booking shows only Contacts under the selected Master and stores a separate snapshot.

Specification §8 and MD-19 through MD-22 select the same fields. Contact Name and Status are required. The other fields are optional. Duplicate Email is case-insensitive inside one Master, includes Inactive Contacts, and does not cross Masters. A blank Email is allowed. Name is not unique. An Inactive duplicate is reactivated instead of created again. Status: **SELECTED / PENDING FORMAL DESIGN APPROVAL**.

Extra name or email format rules are **OPEN** as FD-S32 and OI-10. Booking Contact snapshot behavior is **CONFIRMED** as a requirements sentence and is not implemented. This consolidation does not change it.

DOC Contact access is FD-P06. Contact history remains visible only to Super Admin and Admin under specification §12. That viewer rule is **SELECTED / PENDING FORMAL DESIGN APPROVAL** and is not a matrix cell.

## 7. Shared subjects

Structured address, inactivation, history, and import are specified in `24-master-data-business-rules.md`. Permissions are specified in `25-consolidated-permission-review.md`. Traceability is in `27-master-data-traceability.md`. Readiness is in `28-master-data-implementation-readiness.md`.
