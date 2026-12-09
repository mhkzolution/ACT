# CRM Master Implementation

**Status:** Implemented for Customer, Shipper, Consignee, and Contacts. This does not implement Spare Space quantity, allocation, Booking, or Booking snapshots.
**Date:** 4 December 2026

The 4 December 2026 authorization treats the selected Customer, Shipper, Consignee, and Contact rules as approved for implementation where they do not conflict with a confirmed decision. The formal permission matrix was amended for those cells and seeded in `20261204160000_crm_masters`.

## Implemented

- Separate Customer, Shipper, and Consignee tables, with codes `CUS-`, `SHP-`, and `CNE-` plus six digits.
- Independent PostgreSQL sequences and reservation rows. Failed-create gaps are kept. Used and edited codes stay reserved.
- Customer code edit for Super Admin, Admin, and CS. Shipper and Consignee code edit for Super Admin and Admin only.
- AFDS Customer Code is stored. No AFDS integration. No CS Owner.
- Customer duplicate handling: block when Tax ID and Company Name both match; warn and continue for a missing Tax ID with a matching name; warn and continue after confirmation when the Tax ID matches a different name.
- Structured address with required text parts and an ISO alpha-2 country. No country-specific Postal Code check.
- Contacts belong to exactly one Customer, Shipper, or Consignee. Email uniqueness is case-insensitive inside that parent type, includes inactive rows, and does not cross types. An inactive duplicate on the same parent is reactivated.
- No hard delete. Inactivation requires two confirmations and a reason. Reactivation requires a reason. Parent inactivation does not change Contact status. An inactive parent cannot receive a new Contact, and its Contacts cannot be reactivated.
- Append-only field history. Only Super Admin and Admin can view it. Runtime cannot update, delete, or truncate those history tables.

## Left open on purpose

| Decision | What is not implemented |
|----------|-------------------------|
| FD-I05 to FD-I08 | Reference counts. The preview returns no categories and does not invent a Contacts or Bookings count |
| FD-V01 to FD-V03 | Country-specific Postal Code validation and countries without a Postal Code |
| FD-S28, FD-S30 | Tax ID country formats and a business length. Letters are rejected. Digits are stored. A 128-character request limit is technical only |
| FD-S32, FD-S34 | Email and phone format checks beyond the Contact email comparison |
| CRM import and export | No template, preview, or transaction behavior is specified, so no import or export endpoint was added |
| FD-R01, SS-01, SS-02, SS-30, SS-34, and the other open Spare Space decisions | No Spare Space quantity, allocation, idempotency, or Booking workflow |
| Voyage D4 | No Booking snapshot behavior |

`customer.manage` remains the Phase 1 key. The new screens and routes use `customer.view`, `customer.create_update`, `customer.code_update`, and `customer_history.view`, and the matching Shipper, Consignee, and Contact keys.
