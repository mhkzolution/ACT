# Master Data Specification v1.0

**Status:** SELECTED / PENDING FORMAL DESIGN APPROVAL, except Destination. Destination Master was implemented on 3 December 2026. The decisions for that module are in `17-destination-master-implementation.md`. The other six Masters remain pending formal design approval.
**Date:** 3 December 2026
**Scope:** Carrier, Vessel, Voyage, Destination, Customer, Shipper, and Consignee, plus their Contacts and change history.
**Sources of the selected rules:** the Master Data decisions supplied for this specification.
**Sources inspected and not rewritten:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, and the Phase 2 design pack, including `03-business-rules-register.md` and `implementation-readiness-report.md`.

Where a cited source disagrees with a selected rule, both are named in section 16. This specification does not change the permission matrix, the requirements document, or the Spare Space register.

## 1. Purpose and scope

This specification consolidates the selected Master Data rules so they can be reviewed as one set.

It covers the seven Masters, their codes, Customer duplicate detection, structured addresses, Contacts, inactivation, and append-only change history.

It does not implement those rules. It does not approve a Prisma schema, an API, a permission seed, or a screen. It does not close Spare Space decisions that are outside Master Data, including container types, the numeric type, the `SS-34` technical contract, and the booking state machine.

## 2. Definitions and terminology

| Term | Meaning in this specification |
|------|-------------------------------|
| Master | One of the seven records: Carrier, Vessel, Voyage, Destination, Customer, Shipper, Consignee |
| Contact | A Customer Contact, Shipper Contact, or Consignee Contact. Each belongs to exactly one Master of the matching type |
| Active / Inactive | The only selected lifecycle states for a Master or a Contact. Inactive is retained. It is not a delete |
| Master Change History | Append-only field and status history for a Master. It is not `security_audit_events` |
| Contact Change History | Append-only field and status history for a Contact. It is not `security_audit_events` |
| Monthly Pool | The quantity model selected on 3 December 2026 in `03-business-rules-register.md`. Destination on a pool is immutable after the pool is created |
| Selected | Chosen for this specification and still pending formal design approval |

## 3. Master field matrix

All seven Masters have a required Active / Inactive status. Hard deletion is not permitted.

| Master | Field | Required | Rule |
|--------|-------|----------|------|
| Carrier | Carrier Code | Yes | Manually entered. Globally unique |
| Carrier | Carrier Name | Yes | |
| Carrier | SCAC Code | No | |
| Carrier | Contact Name | No | This is a field on the Carrier, not a Contact record |
| Carrier | Email | No | |
| Carrier | Phone | No | |
| Carrier | Address | No | Not the structured address in section 7 |
| Carrier | Status | Yes | Active / Inactive |
| Vessel | Vessel Code | Yes | Manually entered. Globally unique |
| Vessel | Vessel Name | Yes | |
| Vessel | Carrier | Yes | Exactly one Carrier |
| Vessel | Status | Yes | Active / Inactive |
| Voyage | Voyage Number | Yes | Manually entered. Trimmed, uppercase, 1 to 16 letters or digits. Unique within its Vessel, including inactive voyages |
| Voyage | Vessel | Yes | Exactly one Vessel |
| Voyage | ETD | No at creation | Mandatory before Space Allocation. May change after allocation and after Customer Booking confirmation |
| Voyage | Status | Yes | Active / Inactive |
| Destination | Destination Code | Yes | Generated. `DST-` plus six digits. See `14-master-code-generation-specification.md` |
| Destination | Destination Name | Yes | |
| Destination | Country | Yes | |
| Destination | Port Code | No | |
| Destination | Port Name | No | |
| Destination | Status | Yes | Active / Inactive |
| Customer | Customer Code | Yes | System-generated. See section 5 |
| Customer | Company Name | Yes | |
| Customer | Tax ID | No | |
| Customer | Structured Address | Yes | Section 7 |
| Customer | Phone | No | |
| Customer | Email | No | |
| Customer | Status | Yes | Active / Inactive |
| Shipper | Shipper Code | Yes | Generated. `SHP-` plus six digits. See `14-master-code-generation-specification.md` |
| Shipper | Company Name | Yes | |
| Shipper | Tax ID | No | |
| Shipper | Structured Address | Yes | Section 7 |
| Shipper | Phone | No | |
| Shipper | Email | No | |
| Shipper | Status | Yes | Active / Inactive |
| Consignee | Consignee Code | Yes | Generated. `CNE-` plus six digits. See `14-master-code-generation-specification.md` |
| Consignee | Company Name | Yes | |
| Consignee | Tax ID | No | |
| Consignee | Structured Address | Yes | Section 7 |
| Consignee | Phone | No | |
| Consignee | Email | No | |
| Consignee | Status | Yes | Active / Inactive |

Shipper is a separate Master from Customer and Consignee. Consignee is a separate Master from Customer and Shipper.

## 4. Master relationships

| From | To | Rule |
|------|----|------|
| Carrier | Vessel | One Carrier has many Vessels |
| Vessel | Carrier | Each Vessel belongs to exactly one Carrier |
| Vessel | Voyage | One Vessel has many Voyages |
| Voyage | Vessel | Each Voyage belongs to exactly one Vessel |
| Voyage | Carrier | Derived through Voyage, then Vessel, then Carrier. It is not a second stored carrier on the Voyage |
| Destination | Monthly Pool | Destination is immutable after the pool is created. A different Destination is a separate pool |
| Customer, Shipper, Consignee | Contact | A Contact belongs to exactly one Master of its own type |

An Inactive Master cannot be selected for a new record or a new relationship. Existing records that already reference it stay intact, keep that relationship, and stay viewable. A Master may be inactivated while business records still reference it.

## 5. Master code and normalization

### Uniqueness

| Code | Uniqueness |
|------|------------|
| Carrier Code, Vessel Code | Globally unique. Still entered manually |
| Destination Code, Shipper Code, Consignee Code | Globally unique. Generated. `14-master-code-generation-specification.md` |
| Voyage Number | Unique within its Vessel. The same number may exist on another Vessel |
| Customer Code | Globally unique |

### Customer Code

- Default format `CUS-000001`.
- Fixed prefix `CUS-`.
- Exactly six numeric digits.
- Admin may manually edit a code. The edited value uses the same format.
- Every edit requires a reason and an append-only history row: old code, new code, actor, timestamp, reason.
- Only SUPER_ADMIN and ADMIN may view Customer Code history.
- Running numbers are never reused.

The initial sequence value, the concurrency strategy, and the allocation mechanism for Customer Code are open. Whether CS may edit Customer Code is also open. The Shipper, Consignee, and Destination sequence rules do not answer those Customer questions.

### Shipper, Consignee, and Destination codes

These three codes are generated, not typed at creation. The selected rules and the proposed database mechanism are in `14-master-code-generation-specification.md`. Only SUPER_ADMIN and ADMIN may edit them, and only the six-digit portion. CS and DOC cannot edit these codes. CS may still edit the other fields of a Shipper or Consignee under MD-02. Historical sentence, superseded on 3 December 2026: DOC Destination management in the permission matrix is unchanged. Current rule: DOC is read-only for Destination. DOC cannot create, edit ordinary fields, change status, edit Destination Code, or view Destination history. Cut-off remains a separate permission.

### Normalization

Applies to Carrier Code, Vessel Code, Voyage Number, Destination Code, Shipper Code, Consignee Code, and Customer Code.

- Trim leading and trailing whitespace.
- Convert alphabetic characters to uppercase.
- Normalize before storage and before the uniqueness comparison.

` ab-001 ` is stored and compared as `AB-001`.

Shipper, Consignee, and Destination codes have a fixed prefix and six digits. Carrier Master V1 and Vessel Master V1 each store their manual code as a trimmed uppercase value of 1 to 32 letters, digits, and hyphens. Voyage Number is a separate confirmed rule: trimmed uppercase, 1 to 16 letters or digits, unique within one Vessel including inactive rows. That rule is not a shared rule for the other codes.

## 6. Customer duplicate detection

Detection uses Tax ID and Company Name, and it applies only inside Customer Master.

- When both Tax ID and Company Name match, block creation.
- Company Name comparison is case-insensitive, after trimming leading and trailing whitespace.
- When Tax ID is missing and Company Name matches, show a warning and allow creation.
- What happens when Tax ID matches and Company Name differs is not selected.

Tax ID normalization under the selected direction:

- Remove whitespace and separator characters.
- Store and compare digits only.
- Alphanumeric Tax IDs are not supported under this direction.

Whether digit-only Tax IDs match the countries ACT serves is an open business decision. This specification does not set a Tax ID length or a country format.

## 7. Structured address

Applies to Customer, Shipper, and Consignee. Every component is required.

| Component | Rule |
|-----------|------|
| Address | Required |
| Sub-district | Required |
| District | Required |
| Province | Required |
| Postal Code | Required. Stored as text. Validated according to Country |
| Country | Required. Stored as ISO 3166-1 alpha-2. Examples: `TH`, `US`, `JP` |

Normalization trims leading and trailing whitespace only. Internal spaces, characters, and formatting stay as entered.

Validation checks the required components and the Postal Code format for that Country. There is no external address lookup.

The source of the country-specific Postal Code rules is an open technical decision.

Carrier Address is the optional Carrier field in section 3. It is not this structured address.

## 8. Contact specification

The three types are Customer Contact, Shipper Contact, and Consignee Contact. A Contact belongs to exactly one Master of the matching type.

| Field | Required |
|-------|----------|
| Contact Name | Yes |
| Position / Job Title | No |
| Department | No |
| Email | No |
| Phone | No |
| Mobile | No |
| Notes | No |
| Status | Yes. Active / Inactive |

Selected management, pending formal design approval:

| Action | SUPER_ADMIN | ADMIN | CS | DOC |
|--------|-------------|-------|----|-----|
| Create, view, edit, inactivate, reactivate | Yes | Yes | Yes | View only |

Contact Change History and Contact status history are visible only to SUPER_ADMIN and ADMIN.

Historical pre-amendment text, superseded for Contact Master: DOC View for Contacts is not a cell in `docs/requirements/permission-matrix.md`. Requirements open question 13 and matrix binding rule 6 leave DOC Contact access unresolved. This specification does not change the matrix. Current rule: binding rule 6 and the Contact rows in `docs/requirements/permission-matrix.md`. DOC may view Contacts and Contact details. DOC may not create, edit, change status, or view Contact history. Contact access is not unresolved.

## 9. Permission summary

Selected Master management, pending formal design approval:

| Action | SUPER_ADMIN | ADMIN | CS | DOC |
|--------|-------------|-------|----|-----|
| Create, edit, inactivate, reactivate | Yes | Yes | Yes | View only |
| View Master Change History and status history | Yes | Yes | No | No |
| View Customer Code history | Yes | Yes | No | No |

The permission matrix remains the source of truth. The selected table above is not itself a matrix update. Destination was explicitly changed on 3 December 2026: DOC is read-only, and the current cells are in `docs/requirements/permission-matrix.md`. The cell-by-cell comparison is in `15-master-data-permission-reconciliation.md`. `permission-matrix-amendment-proposal.md` is a historical proposal. A missing matrix cell is neither a grant nor a denial, and this specification does not write one.

## 10. Contact duplicate rules

Scoped to one Master record.

- Email comparison is case-insensitive, after trimming leading and trailing whitespace.
- A duplicate Email blocks creation.
- The same Email on a Contact of a different Master record is allowed.
- Contact Name alone is not a uniqueness key.
- A Contact with no Email is not blocked by this rule.
- Active and Inactive Contacts both count.
- When the existing Contact is Inactive, the user reactivates that Contact. A second Contact is not created.

Additional Contact Name or Email format constraints are not selected.

## 11. Inactivation and reactivation

### Masters

- Inactive records are retained. They are not deleted.
- An Inactive Master cannot be selected for a new record or a new relationship.
- Existing references remain intact, keep the relationship, and remain viewable.
- Inactivation is allowed while business records still reference the Master.
- Before inactivation, show reference counts grouped by type. Do not show the full reference list.
- The user must confirm twice and must enter a reason. Without that confirmation, the operation is cancelled.
- The exact types that are counted are an open design item. This specification does not name them.
- Inactivation and reactivation each require a reason and write an append-only status event: previous status, new status, actor, timestamp, reason.
- Only SUPER_ADMIN and ADMIN may view that status history.

### Contacts

- Inactive Contacts are retained and hidden from the normal list.
- A user can choose to display and view Inactive Contacts.
- SUPER_ADMIN, ADMIN, and CS can reactivate a Contact when the parent Master is Active.
- The Contact status does not change when its parent Master becomes Inactive.
- A Contact under an Inactive parent cannot be used on a new record and cannot be reactivated.
- Reactivation becomes available after the parent Master is Active again.
- Inactivation and reactivation each require a reason and an append-only status event with the same contents as a Master status event.

List filtering, search, sorting, pagination, and the default status visibility of Master lists are open. The Contact rule that Inactive Contacts are hidden until requested is selected. It does not define the rest of the list behavior.

## 12. Master and Contact audit history

### Master field changes

Every edit of any of the seven Masters requires a reason. Every changed field is stored. History is append-only.

Each field-change record contains the Master reference, field name, previous value, new value, actor, timestamp, and reason.

An ETD change is one of those edits. Its history contains the previous ETD, the new ETD, the actor, the timestamp, and the reason. ETD may be changed after Space Allocation and after Customer Booking confirmation. This specification does not say whether existing allocations or bookings move, release, or stay. That effect remains `SS-12` in the register.

### Contact field changes

Every Contact field edit requires a reason, records every changed field, and is append-only. Each record contains the Contact reference, field name, previous value, new value, actor, timestamp, and reason.

### Retention and viewers

Master and Contact history, including status events and Customer Code history, is kept permanently. It has no expiry. Deleting it is not permitted.

Only SUPER_ADMIN and ADMIN may view Master Change History, Master status history, Contact Change History, Contact status history, and Customer Code history.

`security_audit_events` is the Phase 1 security log. It is not Master Change History, Contact Change History, or a quantity ledger. This specification does not add columns to that table.

## 13. Validation rules

Selected checks:

- Required fields in sections 3, 7, and 8 are present.
- Codes are normalized before uniqueness is enforced.
- Voyage Number is unique inside its Vessel, not across all Voyages.
- Customer Code matches `CUS-` plus six digits.
- A Customer whose Tax ID and Company Name both match an existing Customer is rejected.
- Structured address components are present, Country is an ISO 3166-1 alpha-2 code, and Postal Code is checked with the country rule once that rule source exists.
- A Contact Email that duplicates another Contact on the same Master is rejected, including when the existing Contact is Inactive.
- Space Allocation is not accepted for a Voyage that has no ETD.
- A new relationship cannot use an Inactive Master or a Contact whose parent Master is Inactive.

Not selected, and therefore not validation rules of this specification:

- Maximum code length and character set.
- Tax ID length.
- The Postal Code rule source.
- Email and phone format beyond the Contact duplicate comparison.
- UN/LOCODE checks, Port Code uniqueness, and import validation from requirements §6.6. Those sentences remain in the requirements document and are not restated here as selected or rejected.

## 14. Decision register

Historical status of this register when it was written: every row was **SELECTED / PENDING FORMAL DESIGN APPROVAL**, and none was implemented by this specification. Destination was later implemented on 3 December 2026. See `17-destination-master-implementation.md`.

| ID | Subject | Selected rule | Scope | Related sources | Outstanding dependency |
|----|---------|---------------|-------|-----------------|------------------------|
| MD-01 | Lifecycle | Active / Inactive only. No hard delete | All seven Masters | Requirements §6.1, §6.2, §6.4, §6.6 | None for the lifecycle itself |
| MD-02 | Master permissions | SUPER_ADMIN, ADMIN, and CS create, edit, inactivate, and reactivate. DOC views only | All seven Masters | This specification. Historical conflict, closed for Destination on 3 December 2026: the matrix then let DOC manage Destination | Destination DOC is read-only in the current matrix. See section 16 |
| MD-03 | Code uniqueness | Global, except Voyage Number, which is unique within its Vessel | The seven codes | Requirements §6.5 for Voyage Number. §6.6 for Destination Code | Code length and character set |
| MD-04 | Carrier | Fields in section 3. One Carrier has many Vessels | Carrier | Requirements open question 6 | Code character set |
| MD-05 | Vessel | Fields in section 3. One Vessel has one Carrier and many Voyages | Vessel | Requirements §6.5 | Code character set. Open question 8 for snapshot behavior |
| MD-06 | Voyage | Voyage Number and optional ETD at creation. ETD is required before Space Allocation and may change later with history | Voyage | Requirements §6.5. Register `SS-12`, `SS-24` | Allocation effect of an ETD change |
| MD-07 | Derived carrier | Carrier is reached through Voyage, Vessel, then Carrier | Voyage | Register `SS-33`, still marked PROPOSED | Whether a later Vessel carrier edit rewrites a Monthly Pool |
| MD-08 | Destination | Fields in section 3. Code generated as `DST-` plus six digits. Immutable on a Monthly Pool after creation. Another Destination is another pool | Destination | Register entry of 3 December 2026. Requirements §6.6. `14-master-code-generation-specification.md` | Matrix and history conflicts in section 16 |
| MD-09 | Customer Code | `CUS-` plus six digits, never reused. Admin may edit it in that format with a reason and history. Only SUPER_ADMIN and ADMIN view that history | Customer | Requirements §6.2 | Initial sequence, concurrency, and whether CS may edit the code |
| MD-10 | Shipper | Separate Master. Generated `SHP-` plus six digits. Structured address | Shipper | Requirements §6.4. `14-master-code-generation-specification.md` | Code-edit permission is not a matrix cell |
| MD-11 | Consignee | Separate Master. Generated `CNE-` plus six digits. Structured address | Consignee | Requirements §6.4. `14-master-code-generation-specification.md` | Code-edit permission is not a matrix cell |
| MD-12 | Normalization | Trim and uppercase before storage and uniqueness | All seven codes | This specification | Maximum length and character set |
| MD-13 | Customer duplicates | Both Tax ID and Company Name match: block. Company Name is trimmed and case-insensitive. Missing Tax ID and matching name: warn and allow | Customer | Requirements §6.2 | Tax ID present and Company Name different |
| MD-14 | Tax ID | Digits only after separators and whitespace are removed. Alphanumeric values are outside this direction | Customer | This specification | Countries ACT serves. Length |
| MD-15 | Structured address | Six required components for Customer, Shipper, and Consignee | Those three Masters | This specification | Postal Code rule source |
| MD-16 | Country | ISO 3166-1 alpha-2 | Structured address | This specification | None for the code list itself |
| MD-17 | Postal Code | Text, validated by Country. No external lookup | Structured address | This specification | Rule source |
| MD-18 | Address normalization | Trim the ends only. Keep internal spaces and characters | Structured address | This specification | None |
| MD-19 | Contacts | Three types, one parent Master, fields in section 8 | Contacts | Requirements §6.3 | Booking Contact snapshot is not changed by this row |
| MD-20 | Contact permissions | Same management split as Masters. History is SUPER_ADMIN and ADMIN only | Contacts | Historical open question 13. Current Contact Master rule is binding rule 6 | The current matrix records Contact view, create and edit, and history |
| MD-21 | Contact duplicates | Same-Master Email, case-insensitive. Inactive counts. Reactivate instead of creating another. Name is not unique. Blank Email is allowed | Contacts | This specification | Extra name or email constraints |
| MD-22 | Contact lifecycle | Hidden when Inactive, viewable on request. Parent inactivation does not change Contact status and blocks use and reactivation | Contacts | This specification | List controls other than this hide rule |
| MD-23 | Inactive references | Existing references remain. New selection is blocked. Inactivation is allowed while references exist | All seven Masters | This specification | Reference categories |
| MD-24 | Inactivation warning | Counts by type, no full list, two confirmations, and a reason | All seven Masters | This specification | Which types are counted |
| MD-25 | Master field history | Reason required. Every changed field stored with old value, new value, actor, time, and reason | All seven Masters | Requirements §6.6 for Destination | Historical viewer conflict, closed for Destination on 3 December 2026. §6.6 now limits Destination history to Super Admin and Admin |
| MD-26 | Master status history | Inactivation and reactivation write previous status, new status, actor, time, and reason | All seven Masters | This specification | Matrix cell for who may view it |
| MD-27 | Contact history | Same field and status contents as Masters, for Contacts | Contacts | This specification | Matrix cell for who may view it |
| MD-28 | Retention | Permanent. No expiry. No deletion | Master and Contact history | This specification | Historical conflict, closed for Destination. §6.6 now keeps Destination history permanently. The earlier five-year sentence is not the current rule |
| MD-29 | History store | Not `security_audit_events` | Master and Contact history | Phase 1 schema and `01-existing-system-audit.md` | None. The security table stays unchanged |

## 15. Open issues register

These are not selected decisions.

| ID | Issue |
|----|-------|
| OI-01 | Carrier Code and Vessel Code have V1 implementation defaults in `19-carrier-master-implementation.md` and `20-vessel-master-implementation.md`. Voyage Number format is confirmed for Voyage only in `22-voyage-master-implementation.md`. Shipper, Consignee, Destination, and Customer formats are fixed prefixes plus six digits |
| OI-02 | Remaining input validation for Carrier Code, Vessel Code, and Voyage Number, beyond trim and uppercase |
| OI-03 | Customer Code initial sequence value |
| OI-04 | Customer Code concurrency and number allocation |
| OI-05 | Whether digit-only Tax IDs fit the countries ACT serves |
| OI-06 | Source and contents of country-specific Postal Code rules |
| OI-07 | Reference categories and counting rules on each Master inactivation warning |
| OI-08 | Permission-matrix reconciliation for DOC Contact view, DOC Master view, and history viewers. Historical sentence: the matrix was not changed. Destination DOC was later made read-only on 3 December 2026. Contact Master is resolved by binding rule 6 |
| OI-09 | Master and Contact list filtering, search, sorting, pagination, and default status visibility, except the selected Contact hide rule |
| OI-10 | Whether Contact Name or Email needs constraints beyond the duplicate rule |
| OI-11 | Customer duplicate behavior when Tax ID matches and Company Name differs |
| OI-12 | Tax ID length and any country-specific constraint |
| OI-13 | Whether CS may edit Customer Code |
| OI-14 | Closed as a conflict. Those three formats are selected in `14-master-code-generation-specification.md`. Formal approval is still open |
| OI-15 | Closed for Shipper, Consignee, and Destination. Customer sequence behavior remains OI-03 and OI-04. Carrier, Vessel, and Voyage codes remain manual |
| OI-16 | Closed for Destination on 3 December 2026. §6.6 now keeps Destination history permanently and limits history to Super Admin and Admin |
| OI-17 | Closed for Destination on 3 December 2026. Historical conflict: requirements §6.6 and the matrix let every role, including DOC, manage Destination, while MD-02 says DOC views only. The 3 December Destination instruction made DOC read-only. Import, export, Port Code uniqueness, and UN/LOCODE checks in §6.6 are not restated here |
| OI-18 | Requirements §6.2 includes AFDS Customer Code and CS Owners. This field matrix does not |
| OI-19 | Requirements open question 8, Vessel Code snapshot behavior, including whether a booking snapshot follows a later Vessel Code edit |
| OI-20 | `SS-12` allocation effect of an ETD change, and `SS-24` in the register, which still asks which ETD Spare Space tracks |
| OI-21 | `SS-11` and `SS-33` in the register. MD-07 selects a derived Voyage carrier and does not say what a Vessel carrier edit does to an existing Monthly Pool |
| OI-22 | Requirements §6.3 Booking Contact snapshot. This specification does not change it |
| OI-23 | Email and phone format rules for Masters and Contacts |

## 16. Cross-document consistency review

| Topic | This specification | Other document | Result |
|-------|--------------------|----------------|--------|
| Destination after Monthly Pool creation | Immutable. A different Destination is a new pool | `03-business-rules-register.md`, 3 December 2026 record | Consistent |
| Voyage ETD before Space Allocation | Required. Optional at Voyage creation. Later changes keep previous and new ETD, actor, time, and reason | Requirements §6.5 allows creation without ETD. §6.7 requires old and new ETD. Register `SS-12` does not select the allocation effect | The creation and history rules agree. The allocation effect stays open |
| Inactive Master on an existing Booking | The Booking remains, keeps the relationship, and stays viewable. The Inactive Master cannot be selected again | Requirements §6.8 booking snapshot and cancellation. No sentence there defines Inactive Master references | No contradiction found. The reference-count categories are still open |
| DOC view only | Selected for all seven Masters and their Contacts | Destination DOC is view-only in the matrix, approved 3 December 2026. Historical snapshot in this row: Customer DOC was **ยังไม่ระบุ** and Contact DOC was open question 13 | Destination is aligned. Current Customer and Contact cells are in `docs/requirements/permission-matrix.md`. Binding rule 6 resolves Contact Master |
| History viewers | SUPER_ADMIN and ADMIN only | Destination history view is Super Admin and Admin. Export is denied for every role | Aligned for Destination. Other Master history is unchanged |
| History retention | Permanent | §6.6 now keeps Destination history permanently | Aligned for Destination |
| Security audit | Not the Master or Contact history store, and not a quantity ledger | Phase 1 `security_audit_events` and the design pack | Consistent. The table is unchanged |
| Monthly Pool versus Coast Document | This specification uses the Monthly Pool Destination rule and does not restore the Coast Document | Register, 3 December 2026: the pool replaces that grain, while requirements §6.7 still describes WC/EC and a Coast Document | The §6.7 conflict remains. This specification does not resolve it |
| Shipper, Consignee, and Destination codes | Generated `SHP-`, `CNE-`, and `DST-` plus six digits | Requirements §6.4 and §6.6 use those formats. The earlier manual-entry direction in this specification is replaced | Consistent with §6.4 and §6.6. Pending formal design approval |
| Separate Customer, Shipper, Consignee, and one Contact parent | Selected | Requirements §6.1 and §6.3 | Consistent |
| Carrier, Vessel, Voyage cardinality | Selected as in section 4 | Requirements §6.5 | Consistent |
| Derived carrier | Selected for Voyage | Register `SS-33` is still PROPOSED. UI text treats derived carrier as a proposal | Conflict of status. This specification selects it. The register was not rewritten |
| Hard delete | Not permitted for Masters or their history | Matrix business rule: Customer, Shipper, Consignee, and Destination are not deleted. The 3 December pool rule allows hard delete of a pool with no Voyage Allocation | Masters agree with the matrix. The pool delete rule is a different record and is not changed here |
| Implementation readiness | Historical statement of this specification: Masters are specified here and still not buildable | `implementation-readiness-report.md` sections 12 and 13 | Destination was later implemented. See `17-destination-master-implementation.md`. This row does not say the other Masters are unimplemented today |

## 17. Formal approval checklist

Historical checklist status: formal design approval of this whole specification was not granted when it was written. Destination was later approved and implemented on 3 December 2026. The unchecked boxes below are not a reversal of that Destination approval.

- [ ] The conflicts in section 16 are accepted or the selected rule is changed.
- [x] DOC Destination was approved on 3 December 2026 and recorded in the permission matrix. DOC is read-only for Destination. Cut-off is unchanged and is not Destination management. Historical requirement kept: the matrix is updated only by an explicit approval. DOC Customer, DOC Contact view, and the other history viewers in this checklist are the current matrix cells, not a new approval from this specification.
- [ ] OI-01 through OI-23 stay open or receive their own decisions.
- [ ] Formal approval of the reconciled §6.4 and §6.6 formats in `14-master-code-generation-specification.md`. Customer Code in §6.2 remains MD-09.
- [ ] `SS-11`, `SS-12`, `SS-24`, and `SS-33` are updated only when those Spare Space questions are decided.
- [ ] No application schema or permission seed is changed before that approval.

Historical closing sentence: until those boxes were checked, this specification was a selected direction for review and was not itself an instruction to build Masters. Destination was built from the 3 December 2026 instruction in `17-destination-master-implementation.md`.

Unresolved items from this specification are indexed in `16-final-open-decisions.md`. Their status is not changed by that index.
