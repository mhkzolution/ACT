# Voyage Master decision specification

**Status:** D1, D2, D3, D5, D6, and D7 were confirmed by the user on 3 December 2026 and are implemented in `22-voyage-master-implementation.md`. D4 remains **OPEN / PENDING USER DECISION**.
**Date:** 3 December 2026
**Scope of this document:** Record the Voyage Master V1 decisions. The confirmed decisions are implemented. D4 is not.
**Confirmed:** D1, D2, D3, D5, D6, and D7. **Still pending:** D4.

## 1. Scope

This document records the Voyage Master decisions. D1, D2, D3, D5, D6, and D7 are confirmed and implemented. D4 remains open.

In scope: Voyage Number, the Vessel relationship, derived Carrier, ETD, Active/Inactive, history, permissions, and the Vessel reference count.

Out of scope, and not decided here: Booking snapshot behavior, Booking, Spare Space, Monthly Pool, Cut-off behavior beyond the cells already in the formal matrix, and any change to Carrier or Vessel behavior other than the Voyage count on Vessel inactivation.

Sources read for this specification:

- `docs/requirements/permission-matrix.md`
- `docs/requirements/requirements-and-architecture.md`
- `docs/phase-2-spare-space/00-phase-2-overview.md`
- `docs/phase-2-spare-space/13-master-data-specification.md`
- `docs/phase-2-spare-space/15-master-data-permission-reconciliation.md`
- `docs/phase-2-spare-space/16-final-open-decisions.md`
- `docs/phase-2-spare-space/19-carrier-master-implementation.md`
- `docs/phase-2-spare-space/20-vessel-master-implementation.md`
- `docs/phase-2-spare-space/22-voyage-master-implementation.md`
- `docs/phase-2-spare-space/03-business-rules-register.md` for `SS-10`, `SS-11`, `SS-12`, `SS-24`, and `SS-33`
- Carrier and Vessel Prisma models, migrations, API modules, screens, and tests

Voyage Master V1 has a `voyages` table, an API, screens, and tests. Booking has no model. Vessel inactivation counts Active and Inactive Voyages. Space Allocation has no table, so the ETD-clear check against allocation rows is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**.

## 2. Existing confirmed requirements

These sentences are already written. This specification does not replace them.

| Topic | Recorded rule | Source | Formal status |
|---|---|---|---|
| Cardinality | One Vessel has many Voyages. One Voyage belongs to exactly one Vessel | Requirements §6.5. Master spec section 4 | Selected. Requirements text is the companion specification |
| Booking entry | Booking selects a Voyage as its primary link | Requirements §6.5 and §6.8 | Confirmed in the requirements. Booking is not implemented |
| Voyage Number | Manual. Example from the shipping line: `012W`. Unique inside one Vessel. The same number may exist on another Vessel | Requirements §6.5. Master spec MD-03 | Confirmed and implemented as D1. The format is not a shared rule for other codes |
| Normalization | Trim the ends and uppercase letters before storage and uniqueness | Master spec MD-12. Applies to Voyage Number | Confirmed and implemented for Voyage Number as D1 |
| ETD at creation | A Voyage may be created without ETD and may receive ETD later | Requirements §6.5. Master spec MD-06 | Selected |
| ETD before allocation | Space Allocation is not accepted for a Voyage that has no ETD | Master spec section 13 | Selected. Space Allocation is not implemented |
| ETD later | ETD may change after Space Allocation and after Customer Booking confirmation | Master spec section 12 | Selected as an edit. The allocation effect is not selected |
| ETD history | The history row stores the previous ETD, the new ETD, the actor, the timestamp, and the reason | Master spec section 12. Requirements §6.7 keeps old and new ETD | Selected for the history contents. `SS-24` still asks which ETD Spare Space tracks |
| Derived carrier | Carrier is reached through Voyage, then Vessel, then Carrier. Voyage does not store a second carrier | Master spec MD-07 | Selected in the master spec. Register `SS-33` is still PROPOSED. Conflict FD-S09 |
| Inactive carrier | An inactive carrier cannot be selected for a new Voyage. Existing records keep the original carrier. Reactivation does not cascade | `19-carrier-master-implementation.md` | Confirmed and implemented in Voyage Master V1 |
| Inactive selection | An Inactive Master cannot be selected for a new record or a new relationship. Existing references stay and remain viewable | Master spec section 4 and MD-23 | Selected |
| Lifecycle | Active / Inactive. No hard delete | Master spec MD-01 | Selected |
| Field history | Every edit requires a reason. Each changed field stores previous value, new value, actor, timestamp, and reason. Append-only. Permanent | Master spec MD-25 and MD-28 | Confirmed. The formal cell is `voyage_history.view` |
| Status history | Inactivation and reactivation store previous status, new status, actor, timestamp, and reason | Master spec MD-26 | Selected |
| History viewers | Super Admin and Admin only, in the selected direction | Master spec section 9 | Confirmed and implemented. CS and DOC are deny |
| Vessel carrier | A Vessel cannot move to another Carrier after creation | `20-vessel-master-implementation.md` | User-confirmed and implemented for Vessel |
| Vessel code edit | Super Admin, Admin, and CS may edit Vessel Code. The booking snapshot effect is not decided | `20-vessel-master-implementation.md`. Open question 8. FD-S33 | Code edit is implemented. Snapshot is open |
| Cut-off | Every role may add, edit, and delete Cut-off for every Voyage | Formal matrix | Confirmed. This is not a Voyage Master edit right |
| Time display | The database stores UTC. Display uses Asia/Bangkok | Requirements §8.5. Phase 1 technical design | Confirmed. D7 stores ETD as a UTC timestamp and displays it in Asia/Bangkok |

Voyage fields already listed, and no others:

| Field | Required | Recorded rule |
|---|---|---|
| Voyage Number | Yes | Manual. Unique within the Vessel |
| Vessel | Yes | Exactly one Vessel |
| ETD | No at creation | Required before Space Allocation |
| Status | Yes | Active / Inactive |

System fields used by Carrier and Vessel, and not named as business fields, are ID, version, created at, updated at, and created-by user. They are an implementation convention, not an extra business field.

## 3. Entity and relationship proposal

Intended chain:

```text
Carrier 1───* Vessel 1───* Voyage
```

Implemented keys:

- `voyages.vessel_id` is required and references `vessels.id` with `ON DELETE RESTRICT`.
- Voyage does not store `carrier_id`. Carrier is derived by joining Voyage to Vessel to Carrier.
- Voyage Number uniqueness is a constraint on `(vessel_id, voyage_number)`, not a global unique index.
- History is a separate append-only table. It is not `security_audit_events`.

Inactive parent behavior already recorded:

- A new Voyage cannot use an Inactive Vessel.
- A new Voyage cannot use a Vessel whose Carrier is Inactive.
- If a Vessel or its Carrier later becomes Inactive, the Voyage keeps that Vessel. Voyage status does not change. Carrier reactivation does not reactivate the Vessel or the Voyage.

Live reference versus snapshot:

- The Voyage-to-Vessel link is a live foreign key in the master model. Nothing in the Voyage field list stores a copy of Vessel Code or Carrier Code on the Voyage.
- Booking is specified to store both a master reference and a snapshot. That snapshot is not a Voyage column. See section 10 and D4.

Downstream modules that do not exist yet:

- Booking selects a Voyage. Draft minimum data includes Customer and Vessel/Voyage.
- Spare Booking is associated with Vessel/Voyage. Monthly Pool allocation to a Voyage is named in FD-I03 and is not built.
- Cut-off belongs to a Voyage.
- A Destination may appear on many Voyages in requirements §6.6. The selected Voyage field list does not include Destination. This specification does not add one.

## 4. Field specification

| Field | Required | Rule that is already recorded | Still open |
|---|---|---|---|
| ID | System | Primary key, following Carrier and Vessel | None for the key itself |
| Voyage Number | Yes | Manual. Trim. Uppercase. Unique within the Vessel | None. D1 is confirmed and implemented |
| Vessel | Yes | Exactly one existing Vessel. New selection must be an Active Vessel whose Carrier is Active | None for the relationship. D3-A is confirmed. Historical, 3 December 2026: `SS-10` stayed open. Current: `SS-10` is **CLOSED / IMPLEMENTED** and does not change Vessel. See `31-phase-2-final-implementation.md` |
| ETD | No at creation | Required before Space Allocation. Editable later with history | The allocation lookup is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**. `SS-12` and `SS-24` stay open |
| Status | Yes | Active / Inactive. No hard delete | Booking, Cut-off, and allocation counts stay **NOT IMPLEMENTED / BLOCKED BY DEPENDENCY** |
| Created at, updated at | System | UTC in the existing database convention | None |
| Created by | System | The acting user, as on Carrier and Vessel | None |
| Version | System | Optimistic integer on Carrier and Vessel | None as a business rule |

Do not add Voyage Name, a stored Carrier, Destination, or Cut-off columns to Voyage Master unless a later decision says so.

## 5. Code format decision options

### D1 — Voyage Number format

**CONFIRMED / IMPLEMENTED:** D1-A with D1-U1. The options below record the choice.

Already selected, and not part of this choice:

- Trim leading and trailing whitespace.
- Uppercase letters.
- Compare uniqueness after that normalization.
- Unique within one Vessel. The same number may exist on another Vessel.
- Do not use Vessel Code's global uniqueness.
- Do not generate the number.
- Store it as text. The example `012W` has a leading zero, so an integer column would change the value.

| Option | Rule | Consequence |
|---|---|---|
| D1-A | 1 to 16 letters and digits. No hyphen. `012W` is valid. `AB-1` is rejected | Matches the only recorded shipping-line example. It does not copy the Vessel Code hyphen rule |
| D1-B | Use the Vessel V1 pattern: 1 to 32 letters, digits, and single hyphens | One manual-code pattern for Vessel and Voyage. The requirements never show a hyphen in a Voyage Number |
| D1-C | Trim and uppercase only. No character class. A technical maximum of 32 characters | Avoids a new alphabet. It also accepts punctuation the example does not show |
| D1-D | Do not implement Voyage Number storage until a character set is chosen | Blocks Voyage Master |

Uniqueness scope, which is a separate part of D1:

| Option | Rule | Consequence |
|---|---|---|
| D1-U1 | Unique among all Voyages of that Vessel, Active and Inactive | An inactive number cannot be reused on the same Vessel. History stays unambiguous. This matches how Carrier and Vessel codes are retained |
| D1-U2 | Unique among Active Voyages only | An inactive number can be issued again on the same Vessel. Two retained rows can show the same number |

**Confirmed by the user on 3 December 2026:** D1-A with D1-U1. Implemented.

Rationale: the requirements give `012W` and say the number comes from the shipping line. Vessel Code's hyphen pattern was explicitly not adopted for Voyage. Inactive masters are retained, so a second row with the same number on the same Vessel would make the per-Vessel rule ambiguous. This recommendation does not close FD-S27 for any other master.

## 6. Permission matrix proposal

### D2 — Voyage permissions

**CONFIRMED / IMPLEMENTED.** The formal matrix has Voyage view, create/update, and history cells. Voyage Number edits use `voyage.create_update`. There is no separate number-edit key. Changing Vessel is denied for every role and has no key.

- Manage for Super Admin, Admin, and CS means create, edit, inactivate, and reactivate.
- View only for DOC.
- History view for Super Admin and Admin. CS and DOC have no access.

Voyage Number is manual. The narrower code-edit rule for generated Shipper, Consignee, and Destination codes does not apply. Vessel Code edits do not transfer a separate Voyage Number permission.

| Action | SUPER_ADMIN | ADMIN | CS | DOC |
|---|---|---|---|---|
| View | Allow | Allow | Allow | Allow |
| Create | Allow | Allow | Allow | Deny |
| Edit ordinary fields, including ETD | Allow | Allow | Allow | Deny |
| Edit Voyage Number | Allow | Allow | Allow | Deny |
| Change Vessel | Deny | Deny | Deny | Deny |
| Inactivate | Allow | Allow | Allow | Deny |
| Reactivate | Allow | Allow | Allow | Deny |
| View history | Allow | Allow | Deny | Deny |

| Option | Edit Voyage Number | Consequence |
|---|---|---|
| D2-A | Super Admin, Admin, and CS | Matches the selected Manage direction and the later Vessel Code choice. A number change needs a reason and history |
| D2-B | Super Admin and Admin only | Matches Destination Code. CS can edit ETD and status but not the number |
| D2-C | Nobody. The number is immutable after creation | Matches Carrier Code. Open question 8's snapshot problem does not arise for Voyage Number |

Change Vessel is denied for every role. D3-A is the confirmed relationship rule. There is no vessel-change key.

Cut-off remains the existing all-roles cell. It is not included in `voyage.create_update`.

**Confirmed by the user on 3 December 2026:** D2-A. Implemented in the formal matrix with `voyage.view`, `voyage.create_update`, and `voyage_history.view`. DOC `voyage.create_update` is deny. CS and DOC `voyage_history.view` are deny.

## 7. Status and inactivation rules

### D3 — Vessel relationship after creation

**CONFIRMED / IMPLEMENTED:** D3-A. The Vessel is fixed after creation.

Already recorded:

- The Voyage has exactly one Vessel.
- A new Voyage cannot select an Inactive Vessel or a Vessel whose Carrier is Inactive.
- Existing Voyages keep their Vessel if that Vessel or Carrier later becomes Inactive.
- The Vessel's Carrier cannot be changed. Derived carrier for an existing Voyage stays the same because the Voyage cannot move to another Vessel.

Historical status when D3 was confirmed on 3 December 2026: `SS-10` and FD-S08 left the Spare Space effect of a voyage move undecided. D3-A did not decide them. Current status: `SS-10` is **CLOSED / IMPLEMENTED**. The command is `POST /api/v1/voyages/:sourceVoyageId/replacement`. It changes only `allocations.voyage_id`. It does not change the Voyage's Vessel. D3-A remains the rule that Voyage `PATCH` cannot change Vessel. See `31-phase-2-final-implementation.md`. The option table below is the 3 December choice record. Sentences inside it that say `SS-10` stays open or unresolved describe that day's open question. They are not the current `SS-10` status.

| Option | Rule | Carrier derivation | Bookings | Space allocations | History |
|---|---|---|---|---|---|
| D3-A | Vessel is fixed after creation. A request that includes `vesselId` is rejected | Derived carrier stays stable for that Voyage, because the Vessel's Carrier is also fixed | Existing bookings keep the same Voyage and therefore the same Vessel | No allocation move is possible from a Voyage edit. `SS-10` stays a Spare Space question | No vessel-change history row |
| D3-B | An edit may move the Voyage to another Active Vessel whose Carrier is Active. Reason and history are required | Derived carrier changes when the new Vessel belongs to another Carrier. FD-S09 still does not say what a Monthly Pool does | A live `voyage_id` still points at the same Voyage, but the Vessel behind it changes. Snapshot behavior is D4 | `SS-10` is unresolved. A move could orphan or silently move allocated quantity | History stores previous vessel id and new vessel id |
| D3-C | Do not implement Voyage until this is decided | Implementation stays blocked | No booking link is built | No allocation link is built | No rule is implied |

**Confirmed by the user on 3 December 2026:** D3-A. Implemented. Historical note from that confirmation: `SS-10` stayed open. Current `SS-10` status is **CLOSED / IMPLEMENTED**, and that command does not change Vessel.

Rationale: Carrier on Vessel is already fixed. D3-A stops Voyage Master from changing Vessel. Historical rationale from 3 December 2026: no approved rule then described moving allocations, so D3-A did not decide `SS-10`. `SS-10` is now **CLOSED / IMPLEMENTED** as a separate command and does not change Vessel.

### D6 — Voyage inactivation

Confirmed selected behavior:

- A Voyage is not hard-deleted.
- Inactive Voyages remain stored and viewable through a status filter.
- Inactivation and reactivation each require a reason and write status history.
- An Inactive Voyage cannot be selected for a new Booking, new allocation, or other new relationship.
- Existing references stay linked and keep their own status.
- Reactivating a Voyage does not reactivate a Booking, allocation, Vessel, or Carrier.
- Inactivation is allowed while references exist.

Unresolved:

- Which types are counted before confirmation. FD-I03 names Bookings, Cut-off, Spare Booking, and Monthly Pool voyage allocation. None of those tables exist. The master spec also says the counted types are an open item.
- Whether inactivation changes allocation quantity. Not selected.
- Whether Cut-off on an Inactive Voyage can still be edited. The Cut-off cell says every role and every Voyage. It does not mention Inactive.
- MD-24 says the user confirms twice. Carrier and Vessel V1 use one confirmation. Those implementations did not close MD-24.

| Option | Confirmation | Consequence |
|---|---|---|
| D6-A | One confirmation and a reason, matching Carrier and Vessel | The three shipping masters behave the same way. MD-24 remains open for masters that are not implemented |
| D6-B | Two confirmations and a reason, as MD-24 states | Voyage differs from the implemented Carrier and Vessel screens |

**Confirmed by the user on 3 December 2026:** D6-A. Implemented. Booking, Cut-off, Spare Space, and Monthly Pool counts stay **NOT IMPLEMENTED / BLOCKED BY DEPENDENCY**.

## 8. ETD rules

### D7 — ETD

**CONFIRMED / IMPLEMENTED:** D7-A and D7-N1. The allocation lookup against real rows is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**. The following are selected and must not be reversed:

- ETD may be omitted at creation.
- ETD may be added later.
- Space Allocation is rejected when ETD is absent.
- ETD may be changed after Space Allocation and after Customer Booking confirmation.
- The change requires a reason.
- History stores previous ETD, new ETD, actor, timestamp, and reason.
- This specification does not say that allocations move, release, or stay. That remains `SS-12` and FD-S10.
- Which ETD Spare Space stores remains `SS-24` and FD-S06.

| Option | Storage | Consequence |
|---|---|---|
| D7-A | Nullable `timestamptz`, stored in UTC, displayed in Asia/Bangkok | Matches requirements §8.5 and the Phase 1 database. `SS-12` mentions timestamps, but that register row is not an approved field type |
| D7-B | Nullable date, with no clock time | Preserves a calendar day across zones. It does not use the system timestamp display |
| D7-C | Do not store ETD until the type is chosen | Blocks a complete Voyage record |

Clearing a stored ETD was the remaining choice. D7-N1 is the confirmed rule.

| Option | Rule | Consequence |
|---|---|---|
| D7-N1 | Omitted ETD on update keeps the stored value. Explicit null clears it only while no Space Allocation exists | Matches the Carrier optional-field convention. Allocation does not exist yet, so the guard cannot be tested against real rows |
| D7-N2 | ETD cannot be cleared after it is set | A later allocation rule is simpler. It forbids a correction back to unknown |
| D7-N3 | Explicit null always clears ETD | Can leave an allocated Voyage without ETD, which conflicts with the selected allocation gate once allocations exist |

**Confirmed by the user on 3 December 2026:** D7-A and D7-N1. ETD is stored. Clearing ETD is allowed only while no Space Allocation exists. The allocation lookup is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**. Allocation side effects of an ETD change stay open with `SS-12` and `SS-24`.

## 9. History and audit requirements

Already selected for Voyage once it exists:

- Every changed field, including Voyage Number, ETD, and status, writes an append-only row.
- The row contains the Voyage reference, field name, previous value, new value, actor, timestamp, and reason.
- Status uses the same shape: previous status, new status, actor, timestamp, reason.
- Retention is permanent. The application has no update or delete route for history.
- The established database protection is a `BEFORE UPDATE OR DELETE` row trigger and a `BEFORE TRUNCATE` statement trigger on all four Master history tables. The table owner and a PostgreSQL superuser can still bypass it. See `docs/architecture/master-history-database-security.md`.
- Super Admin and Admin can read it. CS and DOC receive HTTP 403.
- History is not `security_audit_events`.

D3-A is confirmed, so an update that contains `vesselId` is rejected and no vessel-change history row is written.

## 10. Booking and Space Allocation dependencies

### D4 — Vessel Code changes and booking snapshots

**PENDING USER DECISION.** This section does not close open question 8 or FD-S33.

What exists today:

- Booking is not implemented. No table stores a Vessel ID, a Vessel Code snapshot, or both.
- Voyage is implemented. It stores `vessel_id` and does not store Vessel Code.
- Vessel Code can be edited by Super Admin, Admin, and CS. The edit writes Vessel history.
- Requirements §6.8 says a Booking stores a master reference and a snapshot, and a master edit does not change the snapshot of an existing Booking.
- Open question 8, OI-19, and FD-S33 still say the Vessel Code snapshot effect is unresolved. The documents did not treat §6.8 as the answer to that question.

Effect of a Vessel Code edit on each record:

| Record | What a Vessel Code edit changes |
|---|---|
| Vessel | The live Vessel Code, plus a Vessel history row |
| Voyage | Nothing. The Voyage stores `vessel_id` and reads the current Vessel Code through that key |
| Booking snapshot | Not implemented. §6.8 says an existing snapshot stays. FD-S33 says that effect is still open |
| Booking live reference | Not implemented. A stored vessel id would still point at the same Vessel |

| Option | What Booking stores | Historical display | Voyage | Original code |
|---|---|---|---|---|
| D4-A | `voyage_id` as the live reference, plus a snapshot of Vessel Code and Voyage Number taken when the Booking is saved | The historical Booking shows the snapshot. The master screen shows the current code | Voyage continues to show the current Vessel Code through `vessel_id` | The snapshot keeps the original code |
| D4-B | `voyage_id` only. No code snapshot | Historical Booking display follows the current Vessel Code and Voyage Number | Same live Voyage reference | The original code remains only in master history, not on the Booking |
| D4-C | Vessel id and Vessel Code snapshot, in addition to `voyage_id` | Same display result as D4-A for Vessel Code | A later D3-B vessel move would not by itself rewrite the snapshot | The original Vessel Code is on the Booking |
| D4-D | Leave the question open and do not build Booking fields | No Booking behavior is implied | Voyage Master can still store a live `vessel_id` | No snapshot is invented |

**OPEN / PENDING USER DECISION:** D4 remains unresolved. D4-D is the working boundary for Voyage Master V1: no Booking fields and no snapshot were built. D4-A is the option that agrees with requirements §6.8 if the user later decides that §6.8 covers Vessel Code. It is not implemented.

Historical statement from this specification: Space Allocation and Monthly Pool were not implemented here. An ETD edit's effect remains FD-S10. A derived-carrier change's effect on a pool remains FD-S09. Voyage Master must not invent those effects. Historical voyage-move sentence, superseded: a Voyage move's effect remains FD-S08. Current: `SS-10` is **CLOSED / IMPLEMENTED** as the replacement command in `31-phase-2-final-implementation.md`. D3-A still rejects a Vessel change on Voyage update.

## 11. Reference-count rules

### D5 — Vessel inactivation reference count

**CONFIRMED / IMPLEMENTED:** D5-A. FD-I02 is implemented for Voyage counts. Booking, Cut-off, and allocation counts remain **NOT IMPLEMENTED / BLOCKED BY DEPENDENCY**.

Vessel inactivation preview and the locked inactivation response count every Voyage that references the Vessel, Active and Inactive.

There is no separate Historical status. An inactive Voyage is the retained master record. History rows are not Voyages. FD-I08 still says inclusion of inactive children and of history rows is open.

| Option | Count | Effect on Vessel inactivation |
|---|---|---|
| D5-A | Active and Inactive Voyages | The warning shows every retained Voyage. Inactivation still does not delete or retarget them, and does not change their status. This matches the Carrier count of Active and Inactive Vessels |
| D5-B | Active Voyages only | Inactive Voyages stay linked but are absent from the warning. The user can inactivate a Vessel without seeing those rows |
| D5-C | Voyages plus Bookings, Cut-off, and allocations | Those tables do not exist. A count of them would be fabricated |
| D5-D | No count until FD-I02 is approved | Vessel inactivation keeps its current copy: Voyage counting is unavailable |

**Confirmed by the user on 3 December 2026:** D5-A. Implemented on Vessel inactivation preview and the locked inactivation response. History rows are not counted. Booking, Cut-off, and allocation counts are not returned.

Carrier inactivation already counts Vessels. It does not count Voyages, and it should not gain a Voyage count unless a later decision says a Carrier warning lists Voyages as well as Vessels. The recorded Carrier rule counts Vessels.

Voyage inactivation counts are D6. Do not show a fabricated zero for a missing category.

## 12. Open decisions

| ID | Question | Recommendation | Status |
|---|---|---|---|
| D1 | Voyage Number length, characters, and whether inactive numbers can be reused on the same Vessel | D1-A and D1-U1 | CONFIRMED / IMPLEMENTED |
| D2 | Formal Voyage permission cells, including who may edit Voyage Number | D2-A. History for Super Admin and Admin | CONFIRMED / IMPLEMENTED |
| D3 | Whether Vessel is fixed after Voyage creation | D3-A | CONFIRMED / IMPLEMENTED |
| D4 | What a Vessel Code edit does to a Booking snapshot | D4-D now. D4-A only if the user applies §6.8 to Vessel Code | OPEN / PENDING USER DECISION. FD-S33 unchanged |
| D5 | Which Voyages a Vessel inactivation count includes | D5-A | CONFIRMED / IMPLEMENTED. FD-I02 is implemented for Voyage counts |
| D6 | Voyage inactivation confirmation and which missing categories are counted | D6-A. No fabricated counts | CONFIRMED / IMPLEMENTED. FD-I03 counts remain blocked |
| D7 | ETD storage, clearing, and allocation effect | D7-A and D7-N1. No allocation effect | CONFIRMED / IMPLEMENTED for storage and clearing. Allocation lookup is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**. FD-S06 and FD-S10 unchanged |

Also still open, and not closed by Voyage Master V1:

- FD-P05 for Shipper and Consignee. The Voyage cells are applied.
- FD-S27 as a shared character set for other manual codes. Voyage Number's format is confirmed for Voyage only.
- FD-S09, `SS-11`, and `SS-33`, as this specification left them. `SS-10` is no longer open. It is **CLOSED / IMPLEMENTED** and does not change Vessel. FD-S08's allocation-move question is answered by that command.
- Whether Cut-off remains editable on an Inactive Voyage.
- MD-24's second confirmation for masters other than Voyage.
- Open question 8 and FD-S33. D4 does not close them.

## 13. Confirmed options

Items 1, 2, 3, 5, 6, and 7 are **CONFIRMED / IMPLEMENTED**. Item 4 remains **OPEN / PENDING USER DECISION**.

1. Store Voyage Number as trimmed uppercase text, 1 to 16 letters or digits, unique per Vessel across Active and Inactive rows.
2. Formal Voyage view, create/update, and history cells match Vessel. Voyage Number edits are included in create/update.
3. Keep Vessel fixed on the Voyage. Reject `vesselId` on update.
4. Do not build a Booking snapshot in Voyage Master. Keep open question 8 and FD-S33 open.
5. Count Active and Inactive Voyages on Vessel inactivation. Do not count history rows or unimplemented children.
6. Use one inactivation confirmation, matching Carrier and Vessel. Count only categories that have real tables.
7. Store ETD as nullable UTC `timestamptz` and display it in Asia/Bangkok. Preserve an omitted value. Allow an explicit clear only while no Space Allocation exists. The allocation lookup is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**. Do not move or release allocations.

## 14. Implementation acceptance criteria

These criteria are implemented for the confirmed decisions. They do not approve D4, a Booking snapshot, or a Space Allocation side effect. The check that rejects a Space Allocation command when ETD is absent is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**.

- Voyage Number rejects a blank value, trims and uppercases input, and enforces the accepted character set.
- The same number can be saved on two Vessels.
- The accepted uniqueness rule rejects a duplicate on the same Vessel, including the accepted inactive case.
- Concurrent duplicate submissions on one Vessel leave one row.
- A new Voyage requires an Active Vessel whose Carrier is Active.
- A nonexistent Vessel is rejected.
- An existing Voyage remains attached and viewable after the Vessel or Carrier is inactivated, and its status does not change.
- Carrier reactivation does not change Voyage status.
- The accepted D3 rule is enforced on update.
- ETD may be absent at creation. A future Space Allocation command is rejected without ETD. An ETD edit writes the previous value, new value, actor, timestamp, and reason.
- The accepted permission cells are enforced on the server for all four roles. DOC cannot write. CS cannot read history if that cell is Deny.
- History update and delete fail in the database.
- Vessel inactivation returns the accepted Voyage count and does not invent counts for missing tables.
- No Booking snapshot is added. Voyage Master still adds no allocation side effect on update. The later `SS-10` replacement command is separate and is **CLOSED / IMPLEMENTED**. D3-A still rejects `vesselId` on update. FD-S10 is not closed here.

## 15. Test scenarios

These scenarios are covered by the Voyage and Vessel tests.

1. Create a Voyage with ` 012w ` on an Active Vessel and store `012W`.
2. Reject a missing number, a missing Vessel, an unknown Vessel, an Inactive Vessel, and a Vessel whose Carrier is Inactive.
3. Save the same number on a second Vessel. Reject a duplicate on the first Vessel, including a duplicate of an Inactive Voyage.
4. Submit two creates with the same number and Vessel together. One succeeds and one returns a conflict.
5. Inactivate the Vessel. The Voyage remains linked, stays viewable, and keeps its own status. The Vessel response includes the Voyage count. Reactivating the Carrier or Vessel does not change the Voyage.
6. Update ETD from empty to a value, then to another value. History contains both values, the actor, the timestamp, and the reason. A missing reason is rejected. An omitted ETD preserves the stored value.
7. A patch that contains `vesselId` is rejected and the stored Vessel is unchanged.
8. CS can edit the number and ETD. DOC receives 403 on every write and on history. Super Admin and Admin can read history.
9. A database update or delete of a history row fails.
10. Vessel inactivation with one Active Voyage and one Inactive Voyage returns a count of both.
11. No test asserts a Booking snapshot or an allocation release. D4, open question 8, and FD-S33 remain open. The allocation-row check is **NOT IMPLEMENTED / BLOCKED BY SPACE ALLOCATION**.
