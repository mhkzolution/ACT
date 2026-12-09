# Open questions

**Status:** Spare Space questions that remain after the 6 December 2026 confirmation. Closed items are not asked again.
**Date:** 6 December 2026

Master Data and CRM questions stay in `16-final-open-decisions.md`. This file does not reopen them and does not close them.

The confirmed Spare Space rules are in `03-business-rules-register.md`. Requirements §6.7 is unchanged.

The eleven customer UAT decisions of 6 December 2026 are in `docs/requirements/customer-uat-business-decisions-2026-12-06.md`. FB-04 decides Freight Booking cancellation only. FB-05 keeps Freight Booking independent of Spare Space.

## Approved — SS-11, SS-12, SS-14, SS-20, SS-24, SS-27, and SS-31

These are approved. The rule is the approved-rule column in `31-phase-2-final-implementation.md`. The questions are not reopened and the rules are not rewritten.

| ID | Approved rule |
|----|----------------|
| SS-11 | Reserve requires the voyage carrier to match the pool carrier |
| SS-12 | An ETD change does not release or change allocation quantity or status |
| SS-14 | Agreed quantity cannot fall below reserved plus confirmed |
| SS-20 | No as-of balance |
| SS-24 | ETD comes from Voyage Master |
| SS-27 | No Monthly Pool active or inactive status |
| SS-31 | English UI, no language switcher |

## 1. Closed by the 6 December 2026 confirmation

These are not open:

- Monthly Pool replaces the WC/EC Coast Document and Vessel Table structure for the new design.
- Whole container counts, integers, and the types `20GP`, `40DC`, and `40HC`.
- `Available = Agreed - (Reserved + Confirmed)`, with no double-counting, no negative available quantity, and no over-allocation.
- One Monthly Pool links to only one Spare Booking.
- Allocation key Monthly Pool + Voyage + Container Type. Destination is inherited.
- One Spare Booking may use more than one Voyage when every Voyage is on that same pool.
- All-or-nothing Reserve, no automatic expiry, and whole-allocation Explicit Release of both Reserved and Confirmed allocations by Super Admin, Admin, and CS. A Confirmed release does not require Actual Booking cancellation. DOC cannot release.
- Confirm transitions existing Reserved allocations and does not deduct again. Partial confirmation is not a supported outcome.
- Spare Booking and Actual Booking are separate. The same-record conversion is not selected.
- Pre-Confirm cancellation and the space effect of Actual Booking cancellation.
- All four roles may view Spare Space transaction history. DOC cannot write.
- The idempotency technical contract for the five write operations.

## Closed later — SS-10, SS-15, and FD-S17

SS-10 and SS-15 were still open in section 2. They are now **CLOSED / IMPLEMENTED**. FD-S17, the Actual Booking cancellation actor, is **DECIDED / CLOSED** on 8 December 2026. FD-S18 business rules are **CLOSED** on 8 December 2026. The original question and the reason it was open are preserved. Other rows in section 2 stay open. This section does not close them.

| ID | Original question | Why it was open | Later decision |
|----|-------------------|-----------------|----------------|
| `SS-10` | What happens to allocations when a Voyage moves to another Vessel? | No sentence selects an effect | **CLOSED / IMPLEMENTED.** Approved Alternative A. `POST /api/v1/voyages/:sourceVoyageId/replacement` moves every allocation by changing only `allocations.voyage_id`. It is not a vessel change. `PATCH` with `vesselId` still returns 400 "Vessel cannot be changed". |
| `SS-15` | May an empty Monthly Pool be hard-deleted? | The 3 December selection allows it. Package 2 did not confirm it, and cancellation must not delete rows | **CLOSED / IMPLEMENTED.** Approved Option C. A new pool writes no opening quantity-history row. Later quantity changes append history. Deletion uses `SECURITY DEFINER` function `delete_monthly_pool_if_eligible`. `act_runtime` has `EXECUTE` and no direct `DELETE`. `PUBLIC` has no `EXECUTE`. Cancellation still does not delete rows. |
| Actual Booking actor | Which role, other than the DOC exclusion, may cancel an Actual Booking? | Package 2 named Release and pre-Confirm actors and did not name this actor. FB-04 covered Freight Booking only | **DECIDED / CLOSED** on 8 December 2026 as FD-S17. SUPER_ADMIN, ADMIN, and CS may cancel. DOC may not. No new key. `POST /api/v1/actual-bookings/:id/cancel` requires `booking.update` manage and `spare_space.update` manage |
| Partial Actual Booking cancellation | May some linked allocations be cancelled while the Actual Booking stays active? | Answered by approved BR-01 to BR-22 and by Decisions A, B, C, and D. The user approved that set on 8 December 2026 | **CLOSED** as FD-S18 business rules on 8 December 2026. While New Quantity is above 0, the Allocation stays `confirmed` and is not set to `released`. Reduction to Zero sets that Allocation to `released` and cancels only the selected Actual Booking. FD-S17 is unchanged. See `33-fd-s18-business-rules-specification.md` |

## 2. Still open, and not guessed

| ID | Question | Why it is still open | What it blocks |
|----|----------|----------------------|----------------|
| Actual Booking link | When is an Actual Booking created, and what writes `actual_booking_id` on an allocation? | Package 2 says the entities are separate and defines the space effect only when the link already exists. It does not define the link step. FD-S36 remains OPEN | FD-S17 cancellation is implemented on `POST /api/v1/actual-bookings/:id/cancel` and is not blocked by this question. The working tree also contains Actual Booking create and allocation link commands. That code does not approve or close FD-S36. This question does not block Monthly Pool, Reserve, Confirm, Explicit Release, pre-Confirm cancellation, or history reads |
| Confirmed reversal | May a Confirmed allocation return to Reserved? | `SS-06` still has no reversal | Any Confirmed-to-Reserved transition. This is not answered by Explicit Release or by Actual Booking cancellation |
| Repeated Reserve | Is a second Reserve command on a Spare Booking that already has allocations rejected? | OPEN. The earlier `SS-05` selection said yes. The 6 December text did not restate it, so this question is not closed. The current code rejects a second Reserve when allocations already exist and returns HTTP 409 with message "Spare Booking already has allocations". That behavior is not an approval of the question | Whether a later request may add another Voyage. Listed for review in `05-technical-architecture.md` |

None of these is answered by inference in the technical design.
