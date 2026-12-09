# UI and UX specification

**Status:** Behavior for the 6 December 2026 confirmed rules. SS-31 is approved: English UI, no language switcher. These labels are English. This is not a visual brand approval and it does not add a component library.
**Date:** 6 December 2026

The earlier WC/EC and Coast Document screens are not the design. Requirements §6.7 keeps that wording.

## 1. Baseline

Use the existing card layout, English `lang`, and the master-screen list pattern. DOC sees read-only controls. Super Admin, Admin, and CS see the write actions that `spare_space.update` allows.

## 2. Monthly Pool list and detail

The list shows carrier, destination, month, and available quantity for `20GP`, `40DC`, and `40HC`.

The detail shows agreed, reserved, confirmed, and available for each type. Available is agreed minus reserved minus confirmed. Released quantity is not in those two sums. Destination is shown and is not editable.

Create asks for carrier, destination, month, and an integer agreed quantity for each of the three types. Creation does not write an opening quantity-history row. A later agreed change asks for a reason and shows a rejection when the new agreed quantity is below reserved plus confirmed. There is no manual adjustment action. An eligible pool can be deleted. Any quantity-history record, any allocation, or a linked spare booking prevents deletion. Historical 6 December sentence, superseded by SS-15: there is no delete action.

## 3. Spare Booking

Create starts an empty Spare Booking. Reserve accepts one pool and one or more lines of voyage, container type, and whole-container quantity. The example of V001 20GP 10 and V002 20GP 15 is one Reserve action. If any line does not fit, the screen shows the rejection and no line is saved.

Confirm shows the same allocations moving from Reserved to Confirmed. It does not ask for a second quantity. The Spare Booking remains a Spare Booking.

## 4. Release and cancellation

Explicit Release is available to Super Admin, Admin, and CS on one whole Reserved allocation and on one whole Confirmed allocation. The control does not ask for a smaller quantity. Releasing a Confirmed allocation does not ask for an Actual Booking cancellation. DOC does not see the control. A DOC request to the release route is rejected and does not change quantity. A second release of an already released allocation shows the rejection and does not change available quantity.

Cancel before Confirm asks for a reason and states that every remaining Reserved allocation will be released. Records stay on screen with their history.

The 6 December text said Actual Booking cancellation had no finished screen. FD-S17, 8 December 2026, decides the actor: SUPER_ADMIN, ADMIN, and CS may cancel, and DOC may not. The control requires a reason. It is shown only when the session has both `booking.update` manage and `spare_space.update` manage. A DOC request is rejected by the API. FD-S18 business rules are CLOSED on 8 December 2026. This UI note does not start the reduction screen.

## 5. History

Super Admin, Admin, CS, and DOC can open transaction history. DOC has no write control on that screen. The history is the append-only events. It is not an as-of balance.

## 6. States

Show loading and disabled actions while a command is in flight. Show the API error message. A 409 `IDEMPOTENCY_IN_PROGRESS` tells the user to retry the same action. The client keeps the same idempotency key for that retry. A quantity-lock or allocation-lock conflict is a different message and does not reuse that code.

## 7. Responsive behavior

The list and the reserve lines stack on a narrow viewport. Quantities stay integers. No coast columns are shown.
