# Workflow and use cases

**Status:** Confirmed Spare Space workflows as of 6 December 2026. This is design documentation. It is not implementation and not production readiness.
**Date:** 6 December 2026

The earlier coast-document diagram is not the design. Requirements §6.7 still contains that wording. The Monthly Pool replaces it for this design. `SS-22.1`, the same-record conversion of a Spare Booking into an Actual Booking, is not selected.

Confirm is all-or-nothing, which is the previously confirmed `SS-06` rule named by the 6 December confirmation. A successful Confirm leaves no Reserved allocation on that Spare Booking. A Confirm that cannot transition every Reserved allocation is rejected and changes nothing. It does not confirm some allocations and release the rest.

## 1. Monthly Pool and agreed quantity

```mermaid
flowchart TD
  startPool[Authorized user creates a Monthly Pool] --> poolRow[Pool identified by Carrier Destination and Month]
  poolRow --> agreedRows[Integer agreed quantity for 20GP 40DC and 40HC]
  agreedRows --> openingHistory[Append opening quantity history]
  openingHistory --> currentPool[Current pool]
  currentPool --> editAgreed[Change agreed quantity with a reason]
  editAgreed --> rejectLow{New agreed is below Reserved plus Confirmed}
  rejectLow -->|yes| currentPool
  rejectLow -->|no| writeHistory[Append the old and new agreed quantity]
  writeHistory --> currentPool
```

No manual adjustment action exists. No pool delete is specified. Destination does not change. There is no ETD on the pool.

## 2. Reserve

```mermaid
flowchart TD
  spareOpen[Spare Booking with no pool link] --> reserveCmd[Reserve]
  reserveCmd --> samePool{Every line uses one Monthly Pool}
  samePool -->|no| rejectReserve[Reject and write nothing]
  samePool -->|yes| poolFree{That pool is unlinked or already linked to this Spare Booking}
  poolFree -->|no| rejectReserve
  poolFree -->|yes| fit{Each container type still fits in agreed quantity}
  fit -->|no| rejectReserve
  fit -->|yes| writeAll[Create every Reserved allocation or none]
  writeAll --> linked[Pool is linked to this Spare Booking only]
```

One request may contain several Voyages, as in 20GP 10 on V001 and 20GP 15 on V002. Both lines commit together. A later Reserve command for a Spare Booking that already has allocations is rejected. That rejection was selected before 6 December and was not restated. It is kept here for review in `05-technical-architecture.md`.

## 3. Confirm

```mermaid
flowchart TD
  reservedRows[Every allocation of the Spare Booking is Reserved] --> confirmCmd[Confirm]
  confirmCmd --> allFit{Every Reserved allocation can transition}
  allFit -->|no| unchanged[Reject and leave every allocation Reserved]
  allFit -->|yes| transition[Set those same rows to Confirmed]
  transition --> spareRemains[Spare Booking remains a Spare Booking]
```

Available quantity does not change. No second allocation is inserted. The Spare Booking is not converted into an Actual Booking.

## 4. Explicit Release

```mermaid
stateDiagram-v2
  [*] --> Reserved: Reserve
  Reserved --> Confirmed: Confirm all Reserved allocations
  Reserved --> Released: Explicit Release of the whole allocation
  Confirmed --> Released: Explicit Release of the whole allocation
  Reserved --> Released: Spare Booking cancellation before Confirm
  Reserved --> Released: Actual Booking cancellation when a link already exists
  Confirmed --> Released: Actual Booking cancellation when a link already exists
```

Released is not active. There is no return from Released to Reserved or Confirmed, and no return from Confirmed to Reserved. Partial Release is not a transition. Partial Confirm is not a transition.

Explicit Release is confirmed for a whole allocation in `reserved` or `confirmed`. Super Admin, Admin, and CS may execute it. DOC cannot. A Confirmed allocation can be released without an Actual Booking cancellation. The release writes one append-only `released` event for the full quantity. Available increases by that quantity once, because a released allocation is excluded from Reserved and Confirmed. A second Explicit Release of the same allocation is rejected and does not change Available again.

The Actual Booking arrows state the confirmed space effect only. The operation that would cause them is blocked, and the link, actor, partial cancellation, and already-released cases are not specified in this workflow. Explicit Release does not define those cases. Current status: the actor is FD-S17, DECIDED / CLOSED, and FD-S18 business rules are CLOSED on 8 December 2026. Link creation and an already released allocation stay outside that closure. This section does not start the reduction design.

## 5. Cancellation before Confirm

```mermaid
flowchart TD
  beforeConfirm[Spare Booking whose allocations are all Reserved] --> cancelCmd[Cancel with a reason]
  cancelCmd --> releaseAll[Release every remaining Reserved allocation]
  releaseAll --> keepRows[Keep the Spare Booking and the allocation rows]
  keepRows --> onceOnly[A second cancel command releases nothing]
```

Super Admin, Admin, and CS may do this. Records are not deleted.

## 6. Actual Booking cancellation

```mermaid
flowchart TD
  linkedActual[Actual Booking id already stored on allocations] --> cancelActual[Cancel that Actual Booking]
  cancelActual --> returnLinked[Release each linked Reserved or Confirmed allocation once]
  returnLinked --> keepHistory[Keep allocation history]
  keepHistory --> noRepeat[A second cancellation returns nothing]
```

This workflow is blocked. It starts only when a link already exists, and even then the API is not specified. Creating the Actual Booking, writing the link, the actor, partial cancellation, a Confirmed-to-Reserved transition, and an already released linked allocation are not specified in this workflow. The diagram records the confirmed space effect and does not make the operation executable. Other Spare Space workflows do not wait on it. Current status: the actor is FD-S17, DECIDED / CLOSED, and FD-S18 business rules are CLOSED on 8 December 2026. Link creation, Confirmed-to-Reserved reversal, and an already released allocation stay outside that closure. This section does not start the reduction design.

## 7. Idempotency replay

```mermaid
sequenceDiagram
  participant Client
  participant Api
  participant Db
  Client->>Api: Same key and same fingerprint
  Api->>Db: Read the committed result
  Db-->>Api: Original status and body
  Api-->>Client: That status and body
  Note over Api,Db: The business write does not run again
```

## 8. Concurrent request with the same key

```mermaid
sequenceDiagram
  participant First
  participant Second
  participant Db
  First->>Db: Take the scope lock, then begin the business transaction
  Second->>Second: Same user, operation, and key. No business transaction yet
  Note over Second: Wait at most 10 seconds without holding a connection
  alt First commits
    First->>Db: Commit business rows and idempotency result together
    Second->>Db: Acquire the scope lock and read the stored result
  else Wait exceeds 10 seconds
    Second-->>Second: HTTP 409 IDEMPOTENCY_IN_PROGRESS
  end
```

A wait on a Monthly Pool quantity row or an allocation row is not this diagram. Those waits do not return `IDEMPOTENCY_IN_PROGRESS`. The lock order is in `06-database-design.md`.

## 9. Crash recovery

```mermaid
flowchart TD
  crash[Database session ends before commit] --> rollback[Database rolls the transaction back]
  rollback --> noRow[No idempotency result remains]
  noRow --> noLock[The transaction lock is gone]
  noLock --> nextTry[A later request with the same key may run]
```

A committed result stays. If the process stops after commit and before the response, a replay returns that stored result. Recovery does not read process memory or Redis.
