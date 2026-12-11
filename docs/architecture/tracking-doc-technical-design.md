# ACT Tracking and DOC Assignment — Technical Design

**Status:** TECHNICAL DESIGN FINAL  
**Date:** 10 December 2026. Consolidated manual-workflow specification approved 11 December 2026. The Project Owner authorized implementation of section T on 11 December 2026.  
**Implementation:** Manual `POST /api/v1/tracking-events` and Phase 1A container creation on new Drafts plus claim release on Freight Booking cancellation are implemented. Package A Tracking Overview reads are implemented: `tracking.view` for ADMIN, CS, and DOC, `GET /api/v1/tracking`, `GET /api/v1/freight-bookings/:id/tracking`, and `GET /api/v1/containers/:id/timeline`. Those reads include `containers.version`. Package B manual tracking correction is implemented: `tracking.current.update` for ADMIN, CS, and DOC, and `PATCH /api/v1/containers/:id/tracking`. Section T is implemented and verified on `act_test` by migration `20261211120000_tracking_consolidated` and the routes in T.13. It is not applied to production `act`, not committed, not deployed, and not production-verified. The `act_test` verification record is T.13. Carrier API and Email Intelligence remain external dependencies in section U. Tracking documents and DOC assignment stay outside section T.

This draft translates the approval baseline into a design a later implementation can follow. The 10 December 2026 manual-event path adds `tracking_event.create`, four explicit `manage` grants, `TrackingEventCreateGuard`, and `POST /api/v1/tracking-events`. Migration `20261210150000_manual_tracking_event` stores containers, container tracking state, and tracking events. The create command sets `processing_status` to Received, `source` to `manual`, and `received_at` from the server clock. Idempotency operation `tracking_event_create` uses the permanent `idempotency_records` ledger. The client sends `containerId`, `occurredAt`, and `payload`. The insert does not update current tracking data. Phase 1A, approved 2026-12-10, inserts containers and one empty tracking-state row inside new Draft creation, and sets `claim_released_at` for that booking’s containers inside cancellation. Existing drafts are not backfilled. Adding a container after creation remains unimplemented. `current_decision_id`, `current_event_occurred_at`, and `manual_corrected_at` are stored by migration `20261211120000_tracking_consolidated`. Section T is the approved consolidated specification and is implemented as recorded in T.13. Section U keeps Carrier API and Email Intelligence outside that specification.

## How to read labels

| Label | Meaning |
|---|---|
| Approved business rule | Closed in the Tracking final reconciliation canvas, or an earlier approved record that the canvas keeps in force |
| Repository fact | Behavior or schema present in this repository |
| Proposed technical design | How this draft maps an approved rule onto tables, locks, and routes. Not a new business rule |
| Open business decision | A business rule the baseline and this reconciliation leave unsettled. Do not seed it or treat it as approved |
| Source verification | The business rule is not being reopened. The original BRR file is not in the repository, so this document does not invent a quotation |
| Technical implementation dependency | How an approved rule is enforced. Not a new business decision |

**Authoritative baseline:** the Tracking final reconciliation canvas. This file does not replace that canvas.

**Traceability shorthand:** `Baseline §n` is a section of that canvas. Repository paths are cited where the fact was read.

## Step 1 map — domain and database

**Repository fact.** This map does not add a model or a business rule. The sections below remain the design. The manual event insert, Phase 1A container create and claim release, and Package A Tracking Overview reads are implemented. Package A seeds `tracking.view` and registers `GET /api/v1/tracking`, `GET /api/v1/freight-bookings/:id/tracking`, and `GET /api/v1/containers/:id/timeline`. The web overview is `/tracking` and the detail is `/tracking/[id]`. Package B registers `PATCH /api/v1/containers/:id/tracking` and stores `tracking_change_history`. Section T is the approved consolidated specification for validation, proposals, approval, bulk approval, delay, and notifications. That specification is implemented as recorded in T.13. Section U separates Carrier API and Email Intelligence. Tracking documents and DOC assignment remain outside section T.

| Requested topic | Where it is specified |
|---|---|
| Domain | Sections A.2 and B. Booking is `FreightBooking`. Container, current state, and original event are the three stored tracking rows. Proposal, approval, field history, transshipment, and notification rows are proposed and are not second copies of those three |
| Database | Sections B, C.1, and N. Existing columns are the Prisma models cited below. Proposed columns stay in B.1 and B.4 through B.12 |
| Event processing and approval | Sections B.4, D, and T. Decision 2 is implemented: successful validation creates one Pending proposal and sets `processing_status` to Processed. Approve, reject, bulk approval, delay, and notifications are implemented. Conflict, out-of-order, and supersede stay Open Decisions and are not implemented |
| Tracking state and ETA | Sections B.3, B.13, and I. Booking ETA is not a column |
| API contract | Section M. Implemented reads are `GET /api/v1/tracking` (Tracking Overview), `GET /api/v1/freight-bookings/:id/tracking` (detail), and `GET /api/v1/containers/:id/timeline`. Those container payloads include `containers.version`. Also implemented: `POST /api/v1/freight-bookings` container creation, freight cancel claim release, `POST /api/v1/tracking-events`, Package B `PATCH /api/v1/containers/:id/tracking`, and the Section T routes recorded in T.13. Tracking-document and DOC-assignment routes are not registered |
| Permission integration | Section H and section T.4. `tracking.view` is seeded at `view` for ADMIN, CS, and DOC. `tracking.current.update` is seeded at `manage` for ADMIN, CS, and DOC, resource `tracking`, action `current.update`. `tracking.approval.manage` is seeded at `manage` for ADMIN, CS, and DOC, resource `tracking.approval`, action `manage`, by `20261211120000_tracking_consolidated`. SUPER_ADMIN has no grant row for these three keys and is allowed by `permits()`, committed on `main` as `b1ab5d0` |
| Risks and open decisions | Sections P and Q |

**Existing models, read from `apps/api/prisma/schema.prisma` and `20261210150000_manual_tracking_event`.**

| Model | Present columns that this design uses | Not present |
|---|---|---|
| `FreightBooking` | `status` is `draft` or `cancelled`. `voyageId` is required. Containers are a relation. Cancel stores reason, time, and actor | `destination_id`, `doc_responsible_user_id`, `manual_override`, and any booking ETA column |
| `Container` | Original number, normalized number, nullable `claim_released_at`, nullable `completed_at`, `version`. Partial unique index `containers_held_claim_key` where `claim_released_at` is null. Normalization is `normalize_container_number` | A container may not be deleted by `act_runtime` in the proposed grant set. That grant split is not re-checked here |
| `ContainerTrackingState` | One row per container. Nullable `eta`, `tracking_status`, `location_text`, `vessel_id`, `voyage_id`, `delay_since`, `version`, `current_decision_id`, `current_event_occurred_at`, and `manual_corrected_at`. The last three are added on `act_test` by `20261211120000_tracking_consolidated` | None of those Section T columns remain omitted on `act_test`. They are not applied to production `act` |
| `TrackingEvent` | `container_id`, `source` text, `occurred_at`, `received_at`, `payload` jsonb, `processing_status`, `actor_user_id` | A source enum. Stored values are text. The implemented insert writes `manual` |

`Vessel` and `Voyage` already exist. Voyage points at a vessel, and the vessel points at a carrier. `ContainerTrackingState` may reference either. There is no Port of Discharge model. `ActualBooking` has no foreign key into tracking.

`TrackingChangeHistory` is the append-only field ledger, mapped to `tracking_change_history`. Prisma models exist for a proposal, proposal version, approval round, approval decision, review history, tracking notification, email delivery, email settings, worker job, and bulk receipt and result. No Prisma model exists for a transshipment leg, tracking document, or carrier sync row. `SecurityAuditEvent` is the security log (`actor`, `action`, `targetType`, `targetId`). It is not the tracking field ledger. A correction writes one security-audit row and one history row per changed field. Notification delivery is implemented in `apps/api/src/tracking`. Redis remains login abuse protection only.

**Implemented behavior.** A new Draft inserts one container and one empty tracking-state row per submitted number. Cancellation sets `claim_released_at` inside the existing cancel transaction and does not delete events. `POST /api/v1/tracking-events` inserts one manual event with `processing_status` Received and does not update `container_tracking_states`. `TrackingEventCreateGuard` is mounted on that controller.

**Proposed, and not changed by this inspection.** `source` stays text. `manual` is the implemented value. Carrier API and email ingestion stay off until OD-INT-1 and OD-INT-2, and both still require approval before current state changes. This map does not add a `TrackingEventSource` enum or a second history table. Booking ETA stays the query in section B.13: maximum present container ETA, Incomplete when some ETAs are missing, Unknown when all are missing. Delay stays the 24-hour formula in section I. An ETA change and a Delay Alert are separate notification events.

---

## A. Architecture overview

### A.1 Existing architecture

**Repository fact.** ACT is a pnpm workspace (`pnpm-workspace.yaml`). `@act/web` is Next.js. `@act/api` is NestJS. The HTTP prefix is `/api` with URI version `1` (`apps/api/src/configure-app.ts`). OpenAPI is generated from Nest into `packages/api-client`. PostgreSQL 18 and Redis 7 are in `docker-compose.yml`. Prisma connects with `DATABASE_URL` (`apps/api/src/prisma/prisma.service.ts`). Redis is used only by login abuse protection (`apps/api/src/auth/abuse-redis.ts`). Timestamps in the schema are `timestamptz`. The UI formats instants with `formatBangkokDateTime` in `packages/shared/src/format-bangkok-date-time.ts` (`Asia/Bangkok`). **Approved business rule TD-08.**

Commands that must not be replayed twice use `Idempotency-Key`, a SHA-256 fingerprint, and `idempotency_records` (`apps/api/src/spare-space/idempotency.ts`). That table is append-only (`20261206120000_reserve_workflow`). A failed command stores no row. **Approved business rule TD-22** leaves that table untouched.

Authorization reads `request.auth.permissions`. Effects are `manage`, `view`, and `deny`. A missing row is not a denial (`apps/api/src/permissions/effective-permission.ts`, binding rule 4 in `docs/requirements/permission-matrix.md`). **Approved business rule.** Binding rule 2 is the Super Admin Override. It takes precedence over every grant and denial, including a stored SUPER_ADMIN `deny`, and it does not use role-to-role inheritance. **Committed implementation.** `effectivePermission` returns the stored cell or `missing` and does not inherit from another role. `permits()` allows an active authenticated SUPER_ADMIN for both `view` and `manage` before the stored effect is compared. ADMIN, CS, and DOC still use `allows()`. `GET /api/v1/permissions` and the session map still report stored effects, including the SUPER_ADMIN `deny` on `destination_history.export`. Phase A–C is committed on `main` as `b1ab5d0`. It is not pushed or deployed, and it is not production-verified. Phase D tracking notification recipients are implemented on `act_test`. Package A read routes are implemented and use the committed `permits()` check. Production `act` is not modified, and this work is not committed, pushed, or deployed.

### A.2 Module boundaries

```mermaid
flowchart LR
  Web["apps/web"] --> Api["apps/api /api/v1"]
  Api --> Freight["Freight booking module"]
  Api --> DocAssign["DOC assignment module"]
  Api --> Track["Tracking module"]
  Freight --> Pg["PostgreSQL"]
  DocAssign --> Pg
  Track --> Pg
  Worker["Postgres job worker"] --> Pg
  Api --> Redis["Redis login abuse only"]
```

| Module | Owns | Does not own |
|---|---|---|
| Freight booking | `FreightBooking`, existing SI / VGM / B/L `DocTask` | Container claims, tracking current data, DOC primary |
| Tracking | Container, claim, `ContainerTrackingState`, events, proposals, approvals, derived booking ETA, delay, tracking documents, tracking notifications | Spare-space quantities |
| DOC assignment | Destination responsibility, primary DOC, override, pending reassignment, assignment history | `DocTask.completedByUserId` |
| Worker | Leased jobs, 5-minute delay reconciliation, 24-hour bulk-receipt cleanup | Login counters, cut-off reminders |

**Approved business rule.** The tracking parent is `FreightBooking`. `ActualBooking` stays a spare-space quantity (`model ActualBooking` in `apps/api/prisma/schema.prisma`) and has no foreign key into tracking.

**Repository fact.** `FreightBooking` already links customer, optional shipper and consignee, voyage, and three contact snapshots. Voyage links vessel. Vessel links carrier. Destination is a separate master (`destinations`) and is not on the booking or the voyage. `portCode` and `portName` are attributes of Destination. There is no Port of Discharge model. **Approved business rule.** Destination, not Port of Discharge, is the DOC responsibility key.

`DocTask` is created with every freight booking (`si`, `vgm`, `bl`) in `executeCreate` (`apps/api/src/freight-bookings/freight-bookings.service.ts`). Completer is `completedByUserId`, set only in `applyTaskPatch`. That column is not DOC Responsible.

### A.3 API and web

**Repository fact.** The API enforces rules and permissions. The web is not the security boundary (`docs/requirements/requirements-and-architecture.md` §15). Screens live under `apps/web/src/features` and routes under `apps/web/src/app`. Navigation is gated in `apps/web/src/features/shell/navigation.ts`.

**Proposed technical design.** New screens call the routes in section M. They send `Idempotency-Key` and `version` the same way freight booking writes do. They display instants with `formatBangkokDateTime`. They do not decide claims, delay, or recipients in the browser.

### A.4 Worker

**Approved business rule TD-23.** Delay is recalculated in the tracking write and reconciled every 5 minutes.

**Proposed technical design.** One or more worker processes claim rows from a PostgreSQL job table with `FOR UPDATE SKIP LOCKED`. Redis is not a queue. `pg_cron` and BullMQ are not introduced. Carrier polling and inbound mail are job types that stay disabled until OD-INT-1 and OD-INT-2 are closed.

---

## B. Domain model and database design

All new tables below are **proposed technical design** unless a sentence is marked approved. Types are PostgreSQL. Identifiers are `uuid` with `gen_random_uuid()` unless noted. Timestamps are `timestamptz` stored in UTC (**TD-08**). `ON DELETE RESTRICT` matches the existing booking and master foreign keys. History tables follow `freight_booking_field_changes` in `20261206210000_freight_booking_foundation`: insert allowed for `act_runtime`, update and delete rejected by a trigger, truncate rejected.

`FreightBooking.status` stays the enum `draft | cancelled` (`enum FreightBookingStatus`). No Active, In Transit, Completed, or Restored value is added. **Approved business rule.**

### B.1 FreightBooking extensions

**Approved.** New drafts require customer, vessel/voyage, and at least one container (**TD-04**). Destination is not part of TD-04. One primary DOC per booking. Manual override persists.

| Column | Type | Null | Notes |
|---|---|---|---|
| `destination_id` | uuid | yes | FK `destinations.id` RESTRICT. Existing rows stay null. Baseline technical recommendation, canvas §3 |
| `doc_responsible_user_id` | uuid | yes | FK `users.id` RESTRICT. The primary. Not `DocTask.completedByUserId` |
| `manual_override` | boolean | no, default false | When true, a destination change keeps the primary (**Keep Old**) |

Existing `version` stays the optimistic lock. Existing `updated_at` stays. No booking ETA column. **Approved:** booking ETA is derived.

### B.2 Container

**Approved TD-10, TD-11.** A number is claimed per container. Comparison uses the section C function and no other normalization. That function trims only U+0020, removes the remaining U+0020 characters, then uppercases. The original text is kept.

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | uuid | no | PK |
| `freight_booking_id` | uuid | no | FK `freight_bookings.id` RESTRICT. Index |
| `container_number_original` | text | no | Stored as submitted, including internal spaces |
| `container_number_normalized` | text | no | TD-11 key. Check: equals the section C function of `container_number_original`, and `char_length > 0`. The partial unique index uses this checked column |
| `claim_released_at` | timestamptz | yes | Null means the claim is held |
| `completed_at` | timestamptz | yes | Set in the same transaction that sets tracking status to Completed. Not a freight status. Null unless that status is Completed |
| `version` | integer | no | Default 1. Check `>= 1` |
| `created_at`, `updated_at` | timestamptz | no | |

**Baseline technical recommendation (canvas §2).** Partial unique index `containers_held_claim_key` on `container_number_normalized` WHERE `claim_released_at IS NULL`. A partial index cannot see `freight_bookings.status`, so “active booking” is enforced by leaving `claim_released_at` null only while the booking is non-cancelled and the containers are not all completed.

**Invariant.** `completed_at` is not null if and only if `container_tracking_states.tracking_status` is `Completed`. The completion command writes both in one transaction. A check trigger rejects a commit that leaves them apart. All-completed claim release sets `claim_released_at` while `completed_at` stays set. `claim_released_at` may be null while `completed_at` is null.

Delete of a container row is not granted to `act_runtime`. Cancellation and completion release claims. They do not delete the row. **Proposed**, consistent with freight bookings, which also revoke DELETE.

### B.3 ContainerTrackingState

**Approved TD-15.** Container ETA lives here. Booking ETA is not copied.

| Column | Type | Null | Notes |
|---|---|---|---|
| `container_id` | uuid | no | PK and FK `containers.id` RESTRICT |
| `eta` | timestamptz | yes | Container ETA |
| `tracking_status` | text | yes | Null until a tracking write sets it. Any non-null value is one of the 11 approved statuses in section I. Check constraint. `Arrived` and `Completed` are tracking statuses, not freight statuses |
| `location_text` | text | yes | **Proposed** holder for a manual location change named in the manual-update scope. Not an approved master |
| `vessel_id` | uuid | yes | FK `vessels.id` RESTRICT. Null means no tracking vessel override. When `voyage_id` is set, this must equal that voyage’s `vessel_id` |
| `voyage_id` | uuid | yes | FK `voyages.id` RESTRICT. The command rejects a pair whose voyage belongs to a different vessel. If only `voyage_id` is sent, `vessel_id` is stored from that voyage |
| `delay_since` | timestamptz | yes | Set when the delay formula becomes true. Cleared when it becomes false. Derived cache of the formula, recomputed in the same transaction. Not a second formula |
| `current_decision_id` | uuid | yes | FK `approval_decisions.id` RESTRICT. The applied decision named by section T. Null before the first applied non-historical approval. Present on `act_test` through `20261211120000_tracking_consolidated`. Not applied to production `act` |
| `current_event_occurred_at` | timestamptz | yes | Event timestamp of the event behind `current_decision_id`. Used only to flag a later approval as retroactive. It does not choose which operation wins. Present on `act_test` through `20261211120000_tracking_consolidated`. Not applied to production `act` |
| `manual_corrected_at` | timestamptz | yes | **Approved 11 December 2026, Decision 1, section T.** Transaction timestamp of the latest non-no-op manual correction. Null when no such correction has committed. An approval overwrites current fields only when this is null or the decision’s `created_at` is strictly later. Present on `act_test` through `20261211120000_tracking_consolidated`. Not applied to production `act` |
| `version` | integer | no | Default 1 |
| `updated_at` | timestamptz | no | |

One row is inserted with the container, ETA null, status null. **Proposed.**

### B.4 TrackingEvent, Proposal, ProposalVersion, ApprovalRound, ApprovalDecision

**Approved TD-12 and TD-13.** Canvas §1 keeps this cardinality as previously approved and does not quote it. This reconciliation restores it. The original BRR file is not in the repository, so the sentences below are not presented as a BRR quotation.

- One Proposal references one Original Event.
- One Original Event can have multiple Proposals.
- Proposal Versions are immutable.
- An Approval Decision references the exact Proposal Version.
- One Approval Round belongs to one Proposal Version.
- Each Approval Round has one final decision.

| Table | Purpose | FK and uniqueness | Append-only |
|---|---|---|---|
| `tracking_events` | Original event for one container | `container_id` RESTRICT, index. Not unique | Payload, `occurred_at`, `received_at`, `source`, and `container_id` are immutable. Only `processing_status` may change. A trigger rejects every other update |
| `tracking_event_review_history` | Reason recorded for Needs Review | `tracking_event_id` NOT NULL RESTRICT | Yes. One row per Needs Review entry. `reason` is non-blank |
| `tracking_proposals` | A proposed change | `original_event_id` NOT NULL, FK `tracking_events.id` RESTRICT, index, **not unique**. `proposal_status` is one of the four TD-16 proposal statuses | `proposal_status` is mutable. Versions are not |
| `proposal_versions` | Immutable body of a proposal | `tracking_proposal_id` NOT NULL RESTRICT | Yes. Trigger rejects UPDATE and DELETE |
| `approval_rounds` | Immutable round of review | `proposal_version_id` NOT NULL RESTRICT. The parent is the version, not the proposal | Yes, from insert. No status column and no update. Closure is the child decision, not an update of the round |
| `approval_decisions` | The one final decision of a round | `approval_round_id` NOT NULL RESTRICT, **unique**. `proposal_version_id` NOT NULL RESTRICT. `retroactive` boolean not null | Yes. `created_at` is the approval timestamp |

**Round closure.** A round is open while it has no `approval_decisions` row. It is closed when that unique row exists. Closing it inserts the decision. It does not update the round. The unique key on `approval_decisions.approval_round_id` remains, so a closed round has one decision. Decisions stay append-only. A check constraint requires `approval_decisions.proposal_version_id` to equal the round’s `proposal_version_id`. That check names the version. It does not add another cardinality.

**One open round, enforced in the database.** An existence check alone is not enough under READ COMMITTED: two inserts can both see no open round and both commit. A partial unique index cannot express “a child decision does not exist,” and an open flag on the round would have to be updated when the decision is inserted. The round is immutable, so that flag is not used. A transaction advisory lock was considered and is not the enforcement. It serializes only a transaction that remembers to take it, and a hash of the version id is not the primary key. The idempotency helper’s advisory lock is a different lock and is not reused here.

The `BEFORE INSERT` trigger on `approval_rounds` is the enforcement. It is a PL/pgSQL function and it stays `VOLATILE`, the language default. It must not be marked `STABLE` or `IMMUTABLE`. The session isolation for this command is READ COMMITTED, which is the PostgreSQL default and the level this application already uses. The trigger runs two separate SQL statements. They must not be combined into one statement:

```text
SELECT id
FROM proposal_versions
WHERE id = NEW.proposal_version_id
FOR UPDATE;

SELECT 1
FROM approval_rounds AS round
WHERE round.proposal_version_id = NEW.proposal_version_id
  AND NOT EXISTS (
    SELECT 1
    FROM approval_decisions AS decision
    WHERE decision.approval_round_id = round.id
  );
```

If the second statement returns a row, the trigger raises `unique_violation` and the insert does not complete. A `VOLATILE` function takes a new snapshot at each statement under READ COMMITTED. The first statement waits on the parent row lock. That statement does not see the other transaction’s new round, because a `SELECT FOR UPDATE` refreshes only the locked row. The second statement starts after the wait. Its snapshot includes a round the other transaction has committed. A `STABLE` function, or one combined statement, would keep the outer insert’s snapshot and could miss that round. REPEATABLE READ and SERIALIZABLE keep the transaction’s first snapshot, so this trigger is specified only for READ COMMITTED.

The second insert waits on that one `proposal_versions` row. The lock is held until the inserting transaction ends. After the first transaction commits, the waiting insert’s second statement sees the open round and fails. The failed insert leaves no round. The command then reads the open round that exists. After the first transaction rolls back, the waiting insert’s second statement sees no open round and becomes the one open round. Concurrent inserts for different versions do not take the same lock. Two inserts for the same version both take the booking lock in the order below before the trigger runs, so they wait on the booking rather than locking the version and then the booking in opposite orders.

**Lock order for a command that inserts a round.** This matches section C.1 and then the proposal:

1. `freight_bookings` `FOR UPDATE`.
2. That booking’s `containers` `FOR UPDATE ORDER BY id`.
3. `container_tracking_states` `FOR UPDATE ORDER BY container_id` when the command writes current data, ETA, delay, or completion.
4. `tracking_proposals` `FOR UPDATE` on that proposal id.
5. `INSERT` into `approval_rounds`. The trigger locks that version. The command does not lock the version before the booking.

A deadlock `40P01` from this order is a transient abort. Bulk recovery in section F does not record it as Failed. A single approval stores no `idempotency_records` row for it. The unique decision key still rejects a second decision for one round. The loser does not open another round to get around that key.

**Proposed columns common to these tables:** `id` uuid PK, `created_at` timestamptz, actor uuid FK `users.id` RESTRICT where an actor exists.

**Approved TD-16.** Two vocabularies, each with its own column and check constraint. Neither is the 11 container tracking statuses in section I. `Pending` on a proposal is not container status `Pending`. Canvas §1 keeps TD-16 as previously approved. The original BRR file is not in the repository, so this list is not presented as a quotation from that file.

Event processing status, `tracking_events.processing_status`:

1. Received
2. Validating
3. Needs Review
4. Processed
5. Unmatched

Proposal status, `tracking_proposals.proposal_status`:

1. Pending
2. Approved
3. Rejected
4. Superseded

No other value is added to either list. Needs Review and Unmatched do not update current tracking data. Current data still changes only when a non-historical approval applies a proposal version under TD-17, or when a manual update follows section E.

**Approved TD-16 behavior that is specified:**

- Needs Review stores a non-blank reason and inserts `tracking_event_review_history`. The original event payload is not rewritten.
- Corrected and validated data may create a Proposal. The proposal body is a new `proposal_versions` row. The original event remains.
- Unmatched is a separate workflow from Needs Review and from proposal approval. It does not update current tracking data.
- A manual event, `source = manual`, passes the same validation as any other event. It is not exempt from Needs Review or Unmatched. This is not the section E current-data command.
- Original events remain preserved. Immutable columns are listed above.

**Processing transitions.** The lifecycle later in this section specifies which command sets Validating, Processed, Needs Review, or Unmatched, whether creating a proposal changes `processing_status`, what Unmatched stores, and which command sets Superseded. Those names do not add a TD-16 value and do not change an approved rule. Decision 2 is implemented: successful validation sets Processed and inserts one Pending proposal. The command that sets Superseded is an Open Decision and is not implemented. Conflict and out-of-order handling stay unresolved.

**Repository fact.** `source` is text, constrained to `manual` or `external`. `occurred_at`, `received_at`, and `payload` are stored. The implemented insert writes `source = manual`. The retroactive flag is on the approval decision, not on the original event, because the original event is preserved and the flag describes a later approval. External ingestion stays off until OD-INT-1 and OD-INT-2.

**Approved rule stated for this design.** API and email tracking events do not change current tracking data until approval. Manual updates are the exception in section E: they update current data in the same transaction. External and API-originated events go through proposal and approval first.

**Proposed.** A superseded proposal does not delete earlier versions or decisions.

#### B.4.1 Processing lifecycle

This subsection completes the transitions TD-16 left unnamed. It uses only the five event processing statuses and the four proposal statuses. Awaiting approval, approved, rejected, and applied are outcomes of the proposal and the decision. They are not extra `processing_status` values. A failed worker attempt is `worker_jobs.state`. It is not a sixth event status. **Approved 11 December 2026, Decision 2, section T. Implemented.** Successful validation inserts one Pending proposal and one immutable version and sets `processing_status` to Processed. It does not write current data. The conflict test, the out-of-order test, and the supersede command in this subsection stay unresolved Open Decisions. They are not approved business rules and are not implemented. Carrier API intake and email intake stay External Dependencies in section U.

**State definitions**

| State | Vocabulary | Meaning | Classification |
|---|---|---|---|
| Received | `processing_status` | The original event is stored. `occurred_at` is the event time supplied by the client or the future adapter. `received_at` is the server clock at insert. `source`, `container_id`, both timestamps, `payload`, and the actor are immutable. Current tracking data is unchanged | Approved status. Manual insert is existing implementation. External insert is not enabled |
| Validating | `processing_status` | A validation attempt has committed and has not yet recorded an outcome. Current tracking data is unchanged | Approved status. The transition into it is proposed |
| Needs Review | `processing_status` | Conflict or out-of-order data is waiting for a person. One non-blank `tracking_event_review_history` row records the reason. The payload is not rewritten. No proposal is opened by the validator. Current tracking data is unchanged | Approved status and approved review-history rule. The entry conditions are proposed |
| Unmatched | `processing_status` | The event is stored on a known container, and its payload cannot be normalized into a proposal. No proposal, no current-data write, and no automatic retry. The payload is kept | Approved status and approved separation from Needs Review. The entry conditions are proposed |
| Processed | `processing_status` | At least one proposal references this event. This status does not mean current tracking data was updated | Approved status. The entry condition is proposed |
| Pending | `proposal_status` | Awaiting approval. Current tracking data is unchanged | Approved status. Section D |
| Approved | `proposal_status` | One final decision approved that round. Application still follows TD-17 and may be skipped | Approved. Section D |
| Rejected | `proposal_status` | One final decision rejected that round. No current-data write. The decision and the original event remain | Approved. Section D |
| Superseded | `proposal_status` | This proposal will not be applied. Older versions and any closed decision remain | Approved status. The command that sets it is proposed |
| Applied | Not a status | `container_tracking_states.current_decision_id` names the decision just applied. A historical-only approval and an approval that is not the latest timestamp are Approved and not applied | Approved TD-17. Section D |
| Job failed | `worker_jobs.state = failed` | The validation job exhausted its reclaim count. The event status stays Received or Validating. This is not Unmatched | Proposed job machinery in section J. Not a business status |

**Event processing transitions. Proposed technical design.**

| From | To | Command | Same transaction also |
|---|---|---|---|
| No row | Received | Implemented manual `POST /api/v1/tracking-events`, or a future external adapter | Insert only. No current-data write. Manual create does not enqueue work today |
| Received | Validating | Proposed `tracking_event_validate` job | Status update only. A rollback leaves Received |
| Validating | Processed | Same job, in a later transaction | Insert one Pending proposal and its first immutable version. No current-data write |
| Validating | Needs Review | Same job | Insert one review-history row. No proposal |
| Validating | Unmatched | Same job | No proposal and no review-history row |
| Needs Review | Processed | **Approved 11 December 2026, Decision 2, section T.2.** Corrected-proposal command | Insert one Pending proposal and its first version. The command does not approve it. Another review-history row is allowed only while the status stays Needs Review; it does not by itself leave that status |
| Unmatched | Processed | Same approved corrected-proposal command | Insert one Pending proposal and its first version. The original payload stays |
| Processed | Any processing status | None | Processed is terminal for `processing_status` |

No other processing edge is valid. A committed Validating row does not return to Received. Rollback of the outcome transaction leaves Validating, and the job retries that outcome. The existing immutability trigger still allows only `processing_status` to change.

**Proposal transitions. Approved statuses. The edges are proposed where section D does not already name the command.**

| From | To | Command | Current tracking data |
|---|---|---|---|
| No proposal | Pending | Validation outcome, or the corrected-proposal command | Unchanged. `processing_status` becomes Processed in that same transaction |
| Pending | Approved | One approval decision. Section D and F.2 | Applied only when TD-17 says this decision is the latest non-historical approval |
| Pending | Rejected | One rejection decision | Unchanged |
| Pending, and no open round | Superseded | Insert of a newer proposal for the same original event | Unchanged. Versions and any closed decision stay |
| Approved, Rejected, or Superseded | Any other proposal status | None | A closed proposal is not reopened. A further decision needs a new proposal version and a new round |

Supersede is refused with HTTP 409 while that proposal has an open round. The command does not invent a rejection decision in order to close the round.

**Manual event flow and automated event flow**

The two intakes share the validation outcomes. They do not share the intake command. Neither flow is section E.

| Step | Manual event. `source = manual` | Automated event. `source = external` |
|---|---|---|
| Intake | **Existing implementation.** `POST /api/v1/tracking-events` inserts Received. The client sends `containerId`, `occurredAt`, and `payload`. The server sets `source`, `received_at`, and the actor. Permission is `tracking_event.create` at manage through `TrackingEventCreateGuard` | **Not enabled.** No adapter runs until OD-INT-1 or OD-INT-2. No credential is stored. A future adapter would insert Received with `source = external` and would not update current tracking data |
| After insert | **Existing implementation.** The create transaction stops. It does not validate the payload fields, open a proposal, or update `container_tracking_states` | **Proposed.** The insert and the enqueue of `tracking_event_validate` commit together. That job does not exist now |
| Validation | **Proposed, and not part of the create command.** The same job used for an external event. **Approved TD-16:** a manual event is not exempt from Needs Review or Unmatched | **Proposed.** The same four outcomes |
| Clean result | Pending proposal. Approval is still required before current data changes. Creating the event does not approve it | Same |
| Conflict or out of order | Needs Review before any proposal, approval, or application | Same |
| Permanent payload failure | Unmatched. No application | Same |
| Cancelled booking | The event is still stored. Freight status stays `cancelled`. A later approval is historical only | Same |

**Implemented follow-on for the manual create.** The create response remains the Received row. The same transaction enqueues `tracking_event_validate`. That enqueue is in `TrackingEventsService`. The worker moves a successful validation to Processed.

**Approval and rejection. Approved rules, with proposed request behavior where a repeat was unspecified.**

- **Approved.** An API or email event does not change current tracking data until an approval applies it. A manual event follows that same rule. Section E is the only current-data path without a proposal.
- **Approved.** Approve and reject require `tracking.approval.manage` at manage. ADMIN, CS, and DOC may do both for every destination. The command does not read destination assignment. SUPER_ADMIN is authorized by the Super Admin Override in OD-AUTH-6. Phase A–C of that override is committed on `main` as `b1ab5d0` and is not pushed or deployed. The approve and reject commands are implemented. See T.13.
- **Approved.** The decision row is append-only and references the exact proposal version. The round is closed by the insert. A second decision for that round violates the unique key. Rejection stores the decision and writes no current data. Approval of a cancelled booking stores `historical_only` and writes no current data.
- **Proposed request repeats.** The same Idempotency-Key and the same fingerprint return the stored decision and do not insert another row. The same key with a different fingerprint is HTTP 409. A new request after the round is closed is HTTP 409. It does not open another round and does not change `proposal_status`. Another decision requires a new proposal version and a new round. The rejected or approved decision stays.
- **Proposed audit row.** The decision row is the business history. The same transaction also inserts one `security_audit_events` row for that approve or reject. The security row does not replace the decision and is not the field ledger.
- **Implemented corrected proposal.** Leaving Needs Review or Unmatched by inserting a proposal uses `tracking.approval.manage`. That command does not also approve. It is `POST /api/v1/tracking-events/:id/corrected-proposal`. Approval remains the separate command in section D. No new permission key is introduced.

**One application.** **Approved TD-17** plus this enforcement. The apply writes `current_decision_id` in the same transaction as the decision. A replay that finds that same decision id already stored returns the decision and writes no state, no field history, and no notification. A decision that is not the latest approval timestamp stores the decision and does not write state. An equal timestamp does not replace the stored row. A historical-only decision does not write state. The unique decision key stops a second decision on the same round. The open-round trigger in this section stops a second open round. Two concurrent approvals therefore apply at most once.

**Conflict and out-of-order handling**

**Approved business rule stated for this design.** Conflicting tracking data is shown for a person to decide. An out-of-order event is accepted and stored, and it is presented for review. Neither case is discarded. The original payload remains after rejection, after Unmatched, and after Needs Review. The canvas is not in the repository, so this paragraph is not a BRR quotation.

**Proposed definitions, so a normal update is not treated as a conflict.**

- A difference between one coherent event and the current tracking row is not a conflict. Validation opens a Pending proposal. The approver sees that proposal and the current row. Approval or rejection is the decision.
- A conflict is two or more stored events for the same container that name different values for the same field among ETA, tracking status, vessel, voyage, and location, while neither event’s proposal is Rejected or Superseded. The newly validated event goes to Needs Review. No proposal is opened for it. The timeline read in section M returns every original payload, every review reason, and the current row. Nothing is hidden and nothing is deleted.
- An event is out of order when its `occurred_at` is earlier than the `occurred_at` of another stored event for the same container that is not Unmatched. It is stored and sent to Needs Review before a proposal exists. `occurred_at` is only this review test. **Approved TD-17** still chooses current data by the latest approval timestamp, and a later approval of the older event can replace current data with `retroactive` true.
- One event can be both. One Needs Review reason names both causes. Review is required before a proposal, and therefore before approval and before application. An in-order event that is not in conflict skips Needs Review and still waits for approval before application.
- Needs Review is not a new notification type. The status and the review-history row are the review signal. Holders of `tracking.view` read them on the timeline. Section K is not given another catalog entry.

**Applying current tracking state**

The apply is the approval transaction in section D and F.2. Lock order is section C.1, then the proposal. **Approved** effects stay as section D wrote them. The following placement is **proposed** only where it names the comparison inside that transaction.

| Question | Rule | Classification |
|---|---|---|
| What is written | The proposal version supplies ETA, tracking status, vessel, voyage, and location. Each changed field inserts one `tracking_change_history` row. Unchanged fields insert none. A no-op approval stores the decision and inserts neither history nor a notification | Approved no-op rule in section D. The field list matches section E and is the proposed body of a version |
| Event ordering | Review uses `occurred_at`. Current data uses `approval_decisions.created_at`. `current_event_occurred_at` only flags `retroactive` | Approved TD-17 |
| ETA change | Compare the locked state’s ETA with the version’s ETA, including a change to or from null. One difference writes one ETA Change Notification | Approved notification rule. Section I |
| Booking ETA | Not stored. After commit, the section B.13 read uses the maximum present container ETA, Incomplete when some are missing, and Unknown when all are missing. The apply does not write `freight_bookings` | Approved |
| Cancelled booking | The event and the decision are stored. `freight_bookings.status` stays `cancelled`. `historical_only` skips state, `current_decision_id`, delay, and notifications | Approved OD-CARD-2 |
| Transshipment history | When a non-historical apply changes `vessel_id` and the previous vessel was not null, insert one `transshipment_legs` row for that previous vessel with the next `leg_order`. Do not update or delete an existing leg. The new vessel is current state | Proposed. TD-14 says the model exists. This append rule is not an approved cardinality |
| Transaction | Decision, proposal status, optional state write, field history, optional leg, delay recalculation, and notification rows commit together or roll back together. Idempotency receipt for a single approval commits with them | Approved single-approval boundary in section F, with the leg insert proposed |

**Manual correction is not this lifecycle**

**Approved OD-AUTH-1 and section E.** `PATCH /containers/:id/tracking` uses `tracking.current.update`, requires a reason, writes one append-only history row per changed field, and writes one `security_audit_events` row. It does not insert a `tracking_events` row, a proposal, or a decision. It is refused when the booking is cancelled. A no-op writes neither history nor a notification. **Existing implementation** of `POST /api/v1/tracking-events` does not call that command and does not update current tracking data.

**Notification trigger points**

No notification is written at Received, Validating, Needs Review, Unmatched, Pending, rejection, supersede, historical-only approval, a non-latest approval, or a no-op. **Approved** triggers remain section I and K:

- A real container ETA change writes one ETA Change Notification, including a clear. The 24-hour threshold does not gate it.
- A delay-formula transition writes one Delay Alert. `Arrived` and `Completed` are excluded by the formula.
- One apply that does both writes both.
- **Proposed reuse of the approved manual split.** Other fields changed by that same apply share one combined notification. That notification does not absorb the ETA event or the Delay Alert. No catalog entry is added. SV-NTF-2 stays open.
- Recipients are holders of `tracking.view`. ADMIN, CS, and DOC use the explicit grant. SUPER_ADMIN is included by the Super Admin Override, which is committed on `main` as `b1ab5d0` for existing authorization checks and is not pushed or deployed. The recipient query is implemented. In-app is always inserted. Email follows global settings. No email provider is approved. A recorded failed email is not retried.
- **Approved retention.** Notification history is kept 30 days. Approval decisions, review history, field history, and `security_audit_events` are not deleted by that cleanup.

**Failure, retry, and recovery. Proposed technical design, using the section J lease that is not built.**

| Situation | Event row | Status left | Retry | Current data |
|---|---|---|---|---|
| Malformed manual body, or an `occurredAt` the schema rejects | None | None | The client sends a valid body. This is not a worker retry | Unchanged |
| Unknown `containerId` | None | None | No | Unchanged. Existing command returns 404 |
| Same manual Idempotency-Key and fingerprint | The stored row is returned | Unchanged | No second insert | Unchanged. Existing `tracking_event_create` ledger |
| Same key, different fingerprint | None added | Unchanged | No | HTTP 409. Existing ledger rule |
| Future external duplicate with the same `external_idempotency_key` | The stored row is returned | Unchanged | No second insert and no notification | Unchanged |
| External envelope that cannot be parsed, or that names no container | No `tracking_events` row, because `container_id` is required | None | The carrier raw payload can be kept in `carrier_sync_history` once OD-INT-1 allows a writer. Email has no archive until OD-INT-2 | Unchanged |
| Deadlock, lock timeout, or a lost database connection before commit | Unchanged if the transaction rolls back | The last committed status | Section J reclaims the job. A transient abort stores no idempotency row and no approval result | Unchanged |
| Validation outcome commit fails after Validating committed | Kept | Validating | The job retries the outcome. It does not insert a second proposal or a second review row if that outcome already committed | Unchanged |
| Permanent normalization failure | Kept | Unmatched | No automatic retry. Payload is immutable, so a retry cannot repair it | Unchanged |
| Validation job reaches five claims | Kept | Received or Validating, whichever committed | `worker_jobs.state` becomes `failed`. The event is not moved to Unmatched | Unchanged |
| Reprocess | Kept | Must be Received or Validating, with no pending or leased job for that event | Implemented `POST /api/v1/tracking-events/:id/reprocess`, permission `tracking_event.create` at manage. It enqueues one job and does not change the payload or the current state. Operation name `tracking_event_reprocess` on the permanent ledger | Unchanged |
| Concurrent approvals | One decision | Approved or Rejected once | The loser receives the unique-violation path in this section and does not apply | Applied at most once |
| Crash during apply | No decision if the transaction rolls back | Proposal stays Pending | The approval may be retried. A commit that already stored the decision is returned by the idempotency replay | Unchanged unless that commit applied it |
| Worker dies after a side effect and before the lease is finished | The database transaction is the boundary | As committed | A lost lease writes no further tracking side effect. Section J | No second apply |

The validation job type is `tracking_event_validate`. Its `worker_jobs` idempotency key is the event id, so the unique `(job_type, idempotency_key)` pair allows one job. `max_claims` of 5 and the 60-second lease are the technical parameters in section J, not a new business count. A PostgreSQL worker claims those jobs with `SKIP LOCKED` when `TRACKING_WORKER=1`. Redis stays login abuse protection. No Redis job runner is added.

**Columns and commands.** External columns stay unimplemented until section U is approved. Corrected proposal and reprocess are implemented.

| Addition | Rule |
|---|---|
| `external_idempotency_key` | External Dependency. Not implemented. Nullable text. Partial unique index where not null. Set on insert by a future adapter. Null on manual events. Immutable under the existing trigger, which must list the new column beside the columns it already rejects |
| `intake_channel` | External Dependency. Not implemented. Nullable text, check in `manual`, `carrier_api`, `email`. Existing rows stay null. New manual inserts set `manual`. A future adapter sets `carrier_api` or `email`. `source` stays `manual` or `external`. Immutable. This does not add a source enum |
| Corrected proposal | Implemented. New version body. Does not update the event payload. Moves Needs Review or Unmatched to Processed |
| Reprocess route | Implemented. Requeue only. It is not approval and not section E |

**Dependencies and what stays unresolved**

| Item | Classification |
|---|---|
| TD-16 vocabularies, TD-12 and TD-13 cardinality, TD-17 apply order, historical-only approval, manual create at Received | Approved. Manual create is existing implementation |
| Decision 2 validation, validation job, reprocess route, corrected-proposal command, and the decision audit row | Implemented. See T.13 |
| Conflict test, out-of-order test, and supersede command | Open Decision. Not approved by Decision 2. Not implemented |
| External idempotency column, intake channel, and transshipment append | Proposed. External columns wait on section U |
| `tracking_event_validate` and the section J worker | Implemented. The scheduler starts only when `TRACKING_WORKER=1`. It is not started against production `act` |
| Carrier adapter and mailbox adapter | External Dependency. OD-INT-1 and OD-INT-2 stay open. This lifecycle does not enable either one |
| Super Admin Override | Phase A–C is committed on `main` as `b1ab5d0` and is not pushed or deployed. OD-AUTH-6. Package A registers `TrackingViewGuard` for the read routes. Tracking notification recipients for `tracking.view` are implemented on `act_test`. See T.13 |
| Whether the canvas examples are a complete notification catalog | Source verification SV-NTF-2. No notification type is added here |
| A sixth processing status, or a processing status named Failed, Approved, or Applied | Not added. The approved list does not have those values |

### B.5 TrackingChangeHistory

**Approved TD-19 shape, as a changed-field history.** One row per changed field per manual or approved application.

| Column | Type | Null |
|---|---|---|
| `id` | uuid | no |
| `container_id` | uuid | no |
| `tracking_event_id` | uuid | yes |
| `field_name` | text | no |
| `previous_value` | text | yes |
| `new_value` | text | yes |
| `reason` | text | no, check btrim length > 0 for manual applies |
| `actor_user_id` | uuid | no |
| `transaction_id` | uuid | no | Groups fields written in one command |
| `created_at` | timestamptz | no |

Append-only trigger. Index `(container_id, created_at)`. No update, no delete.

### B.6 TransshipmentLeg

**Approved TD-14:** the model exists. **Proposed parent, matching the canvas recommendation:** `container_id` RESTRICT, because claims and ETA are per container. Sequence `leg_order` integer. Fields for port text, arrival, and departure are **proposed** and nullable. A unique `(container_id, leg_order)` is **proposed** so one container cannot have two legs in the same slot. That uniqueness is a technical recommendation, not an approved cardinality.

### B.7 DOC destination responsibility

**Approved.** Many DOC users per destination. Only an active user with role `DOC` is eligible at assignment time (`UserStatus.active`, role code `DOC` from `20261201160000_phase_1b1_permission_foundation`).

**Approved 10 December 2026.** This assignment does not limit Tracking Approval or Current Tracking Data. ADMIN, CS, and DOC may approve a tracking proposal, and may edit current tracking data, for every destination. A DOC user who is absent from `destination_doc_users`, and who is not `doc_responsible_user_id`, may still do both. Neither command reads those rows.

| Table `destination_doc_users` | |
|---|---|
| PK | `(destination_id, user_id)` |
| FKs | `destinations.id`, `users.id`, both RESTRICT |
| `created_at` | timestamptz |
| `created_by_user_id` | uuid RESTRICT |

The database check cannot see role and status cheaply. **Proposed:** the command rejects an ineligible user. A later inactivation does not delete the junction row. It unassigns Active bookings (section G). The junction row remaining is configuration history, not eligibility.

### B.8 Assignment history and pending reassignment

**Approved.** Assignment history is permanent. Same-DOC decision does not insert assignment history. It inserts pending decision history. Pending with no eligible DOC stays open.

`assignment_history` (append-only): `id`, `freight_booking_id`, `previous_user_id`, `new_user_id`, `destination_id`, `outcome` text, `reason` text, `actor_user_id`, `created_at`. **Proposed codes** for those approved outcomes: `manual`, `bulk`, `keep_old`, `auto_assign`, `unassigned_inactive_doc`. The words are not an approved vocabulary. Same-DOC is not an assignment-history outcome.

`pending_doc_reassignments`: `id`, `freight_booking_id` indexed, `state` text check in `open | closed`, `opened_at`, `closed_at`, `close_reason` text null. **Proposed** partial unique index: one `open` row per `freight_booking_id`.

`pending_decision_history` (append-only): `id`, `pending_doc_reassignment_id`, `freight_booking_id`, `decision` text, `doc_user_id`, `actor_user_id`, `created_at`. The approved use is the same-DOC decision. Keep Old and Assign New write `assignment_history` instead.

### B.9 Bulk approval receipt and results

**Approved TD-22.** Separate from `idempotency_records`. The request receipt is kept for 24 hours after the request completes. While any proposal is still unfinished, the receipt stays. There is no permanent bulk-operation history. Each proposal has its own transaction. Results are Success, Failed, or Skipped. The same key and the same fingerprint return that request. The same key and a different fingerprint return HTTP 409. After the receipt has expired and been removed, the key may be used for a new request. `idempotency_records` is not this receipt and is not deleted.

`bulk_approval_receipts` is the one request. `act_runtime` may insert it and may not update it.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `user_id` | uuid | FK users RESTRICT. No UPDATE grant |
| `idempotency_key` | text | Identity of the request. No UPDATE grant |
| `fingerprint` | text | Check 64-char hex, same shape as `idempotency_records`. No UPDATE grant |
| `created_at` | timestamptz | When the request was accepted. This does not start the 24-hour period |
| `completed_at` | timestamptz | Null until every proposal in the request has one result row. Set once |
| `expires_at` | timestamptz | Null until completion. Then `completed_at + interval '24 hours'`. Set once |

Unique `(user_id, idempotency_key)`. Check: `expires_at` is null exactly when `completed_at` is null, and when both are set, `expires_at = completed_at + interval '24 hours'`.

**Request completion.** The request’s proposals are the `bulk_proposal_approval` jobs inserted with the receipt. The request is complete when each of those proposals has one `bulk_approval_results` row. One unfinished proposal means the request is not complete. Unfinished is the absence of a business result. It is not a fourth result.

**Completion write.** `act_runtime` has no `UPDATE` on the receipt, so it cannot change the key, the fingerprint, or the expiry. The security-definer function `mark_bulk_receipt_complete(receipt_id)` is the only writer of `completed_at` and `expires_at`. It locks the receipt, does nothing when `completed_at` is already set, does nothing when any proposal job has no result row, and otherwise sets `completed_at` to the transaction timestamp and `expires_at` to that timestamp plus 24 hours. The transaction that inserts the last missing result calls it before commit. If that transaction rolls back, the completion timestamp rolls back with it. The function does not modify `user_id`, `idempotency_key`, or `fingerprint`.

`bulk_approval_results` is insert-only. One row per proposal for that receipt.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `receipt_id` | uuid | FK `bulk_approval_receipts.id` RESTRICT |
| `proposal_id` | uuid | FK `tracking_proposals.id` RESTRICT |
| `outcome` | text | Check in `success`, `failed`, `skipped` |
| `decision_id` | uuid | Null unless `outcome` is `success`. FK `approval_decisions.id` RESTRICT |
| `actor_user_id` | uuid | FK users RESTRICT |
| `created_at` | timestamptz | |

Unique `(receipt_id, proposal_id)`. These three outcomes are the only business results. Job state and a rolled-back transaction are not business results. Section F states which rollback may insert Failed. A Success row is inserted in the same transaction as that proposal’s approval decision, so a commit cannot exist without Success and a rollback cannot leave a Success row behind. A Skipped row is inserted when this receipt finds the proposal already approved by a different actor, and that insert does not write a second decision. A Failed row is inserted only for a business conflict, in a later transaction, after the proposal transaction has rolled back. A transient abort inserts nothing.

`act_runtime` receives `SELECT` and `INSERT` on both tables. It receives no `UPDATE` and no `DELETE`. `EXECUTE` on `mark_bulk_receipt_complete` and `delete_expired_bulk_receipts` are the only privileged writes. Cleanup locks a receipt only when `expires_at` is not null and `expires_at < now()`. A receipt that is still processing has a null `expires_at` and is not a cleanup target. Before deleting, cleanup locks that receipt’s jobs. If any of those jobs has `locked_until >= now()`, cleanup leaves the receipt, its results, and its jobs in place. Otherwise it deletes the result rows, then the jobs, then the receipt. `idempotency_records` stays `SELECT` and `INSERT` only. This design adds no `UPDATE` and no `DELETE` on `idempotency_records`.

### B.10 Job lease

**Proposed.** See section J. `worker_jobs`: `id`, `job_type`, `payload` jsonb, `idempotency_key` text, `state` text, `attempt_count` int, `lease_token` uuid null, `locked_by` text null, `locked_until` timestamptz null, `next_attempt_at` timestamptz, `last_error` text null, `created_at`, `completed_at`. Unique `(job_type, idempotency_key)`. A bulk proposal job’s payload carries `receipt_id` and `proposal_id`. Its `state` is execution state. It is not a Success, Failed, or Skipped result.

### B.11 Tracking notifications

**Approved.** In-app is always enabled. Email follows global notification settings. Channels are in-app and email only. LINE and 7/3/1 cut-off reminders are out (CO-04, baseline §6).

**Approved 10 December 2026.** A change to a container ETA is an ETA Change Notification. Every such change is its own event. That rule is independent of the 24-hour Delay Alert. Delay Alert is a separate event: it is raised when the section I delay condition is met, and tracking statuses `Arrived` and `Completed` are excluded. The two events are not combined. **Approved 10 December 2026.** Both go to users who hold `tracking.view`. That eligibility does not require `tracking.current.update` or `tracking.approval.manage`. ADMIN, CS, and DOC have explicit `view` grants. SUPER_ADMIN is included by the Super Admin Override, without a grant row and without role-to-role inheritance. `tracking.view` is seeded for ADMIN, CS, and DOC and is in the permission matrix. SUPER_ADMIN has no grant row. The notification events are implemented. `tracking.current.update` is seeded for the correction command. `tracking.approval.manage` is seeded for ADMIN, CS, and DOC by `20261211120000_tracking_consolidated`. SUPER_ADMIN has no grant row and uses the Super Admin Override.

`tracking_notifications`: `id`, `channel` text check in `in_app | email`, `situation` text, `recipient_user_id` uuid, `freight_booking_id` uuid null, `container_id` uuid null, `transaction_id` uuid null, `payload` jsonb, `created_at`, `read_at` timestamptz null for in-app only. `act_runtime` may `INSERT` and may `UPDATE` only `read_at`. It has no table-level `DELETE`. The 30-day function deletes deliveries first, then these rows. Approval and audit tables stay append-only and are not targets of that function.

`tracking_email_deliveries`: `id`, `tracking_notification_id` FK, unique on `tracking_notification_id`, `state` text check in `sent | failed`, `attempted_at` timestamptz, `error_text` text null. The row is insert-only. **Approved.** A recorded `failed` row is terminal. No update turns it into `sent`. The worker calls the mailer only when that notification has no delivery row. If a row exists, including `failed`, reclaim does not call the mailer. Reclaim may continue database work that is still idempotent.

**Mailer crash window. Technical, not a new notification rule.** The worker claims and commits the job lease first, then calls the mailer, then inserts the delivery row in a later transaction. A committed `failed` row is never retried. A committed `sent` row is not a second send. The design does not claim exactly-once delivery. There is no provider idempotency key and no provider confirmation store in the approved rules, and this draft does not add one. If the mailer has already accepted the message and the process dies before the `sent` insert commits, reclaim sees no delivery row and may call the mailer again. Two workers can also both see no row, both send, and then one insert loses the unique key. The unique key leaves one recorded row. It does not pull back the extra send. The same window applies when the mailer has already returned a failure and the `failed` insert has not committed: that failure is not yet recorded, so the terminal rule has not started. Once the `failed` insert commits, later reclaim does not call the mailer.

**Approved retention.** In-app notification history and email notification history are kept 30 days. The cleanup function deletes `tracking_email_deliveries` for the expired notifications first, then those notification rows. `ON DELETE RESTRICT` stays on the delivery foreign key, so a notification cannot be removed while a delivery row remains. There is no cascade from notifications, deliveries, or carrier-sync rows into approval decisions, tracking change history, assignment history, pending decision history, or `security_audit_events`. `act_runtime` has no `DELETE` on those permanent tables. Cleanup `DELETE` is granted only inside `delete_expired_notification_history()` and `delete_expired_carrier_sync_history()`, which are the only delete paths for the 30-day tables. Canvas §6 does not quote these periods. The original BRR file is not in the repository. The periods are closed and are not a new retention policy.

**Approved carrier sync history, technical table.** `carrier_sync_history` stores `id`, `created_at`, and `payload` jsonb. Rows are kept 30 days. No writer is added until OD-INT-1. The retention job does not depend on that writer.

Global settings: there is a permission `notification_settings.manage` and no settings table (**repository fact**). **Proposed** `tracking_email_settings` keyed by situation, boolean `email_enabled`, edited only with `notification_settings.manage`. In-app has no off switch.

### B.12 Tracking documents

**Source verification SV-DOC-1.** Eight categories plus Other are in scope. Neither the canvas nor the repository names the eight. This draft does not invent the names. This is missing source text, not an open business choice to drop the categories.

`tracking_documents`: `id`, `freight_booking_id` FK RESTRICT, `container_id` uuid null FK, `category_code` text not null, `other_label` text null, `storage_key` text not null, `file_name` text, `content_type` text, `byte_size` bigint, `created_by_user_id`, `created_at`, `deleted_at` timestamptz null. Check: `category_code <> 'other' OR other_label is not null`. The eight named codes are not checked until SV-DOC-1 supplies the labels.

**Proposed.** Bytes are not stored in PostgreSQL. `storage_key` is an opaque reference. No vendor is chosen. A client cannot download by presenting `storage_key` alone. The short-lived reference is minted by the API only after the same `booking.view` check as the metadata read, and the API checks that reference again on download. Delete sets `deleted_at` and writes an append-only `tracking_document_events` row (`uploaded` or `deleted`, actor, time). `act_runtime` cannot hard-delete the metadata row.

### B.13 Derived booking ETA

**Approved.** Not stored. For one freight booking:

- Let S be the set of its containers whose `container_tracking_states.eta` is not null.
- If S is empty, booking ETA is **Unknown**.
- If S is non-empty and some container has null ETA, booking ETA is **Incomplete**, and the value shown with that state is `max(S)`.
- If every container has an ETA, the booking ETA value is `max(S)`. The baseline names Incomplete and Unknown only. It does not give the all-present case a third label.

**Proposed read.** Computed in the query that returns current tracking data. Not written to `freight_bookings`.

---

## C. Container claim lifecycle

**Approved TD-10, TD-11, FB-03.** Normalize before compare. Original is preserved. Claims are all or nothing. A conflict rolls back the whole operation. Another booking’s row is never updated. Cancellation permanently releases claims on that booking row and does not return status to `draft`. Completion restore is not cancellation reversal. Completed in the pending-close rule is container completion, not a freight status.

**Approved TD-11, applied in this order, and not widened.** “Space” is the character U+0020. Trim removes leading and trailing U+0020 only. Internal U+0020 characters are then removed. The result is then uppercased. Tabs, newlines, and other Unicode whitespace are not spaces under this rule and are not removed. The normalized value must satisfy that function and `char_length > 0`.

```text
original stored as submitted
trimmed = strip leading and trailing U+0020
normalized = upper(remove every remaining U+0020 from trimmed)
```

Empty normalized value is rejected with HTTP 400 before insert. **Proposed**, so the unique index cannot collapse blank numbers.

### C.1 Lock order

**Baseline technical recommendation (canvas §2).** Used by every claim command. Same order every time. The third step is this draft’s extension when the command also writes ETA or delay.

1. `freight_bookings` row `FOR UPDATE`.
2. That booking’s `containers` rows `FOR UPDATE ORDER BY id`.
3. Their `container_tracking_states` rows `FOR UPDATE ORDER BY container_id` when the command also writes ETA, delay, completion, or current tracking data.

Do not `SELECT … FOR UPDATE` another booking’s containers. The partial unique index is the cross-booking lock.

### C.2 Operations

| Operation | Who | Transaction |
|---|---|---|
| Create draft | `booking.update` at manage, existing freight create guard | Implemented Phase 1A, 2026-12-10. Insert booking `draft`, then one container and one empty tracking-state row per submitted number with `claim_released_at` null, ETA null, and tracking status null. TD-04 requires at least one container. A request that omits `containers`, sends an empty array, or sends a blank normalized number is 400 `Invalid request`. Existing draft rows are not backfilled. A held-claim conflict is 409 and rolls back the booking, containers, tasks, history, and idempotency receipt. Operation remains `freight_booking_create` |
| Hold | Implicit | While status is `draft` and it is not true that every container has `completed_at`, claims stay held |
| Complete one container | `booking.update` at manage. Container completion is not authorized by the closed OD-AUTH-1 decision | Reject when the booking is `cancelled`. In one transaction set `tracking_status` to `Completed` and `completed_at` to `now()`. If every container on that booking now has `completed_at`, set `claim_released_at` on every container of this booking and close an open pending reassignment with no reassignment notification. If any container is still incomplete, leave every claim held |
| Cancel | Existing `freight_booking_cancel`. `booking.update` manage. DOC remains deny | Implemented Phase 1A, 2026-12-10, for claim release. Same transaction as today’s cancel in `executeCancel`: status `cancelled`, cancellation history, `claim_released_at` on every container of this booking whose claim is still held, then tasks `cancelled`. Pending-reassignment close is not implemented. Claims are not cleared later. Status is not set back to `draft`. This does not set tracking status, `completed_at`, or current tracking data, and it does not delete containers or events |
| Completion restore | `booking.update` manage. Completion restore is not authorized by the closed OD-AUTH-1 decision | Booking must be non-cancelled. Claim every normalized number on this booking’s containers, then clear `completed_at` and set tracking status off `Completed` in the same transaction. Unique violation rolls back both. A `cancelled` booking is rejected |
| Leave Completed | `booking.update` manage. Leaving Completed is not authorized by the closed OD-AUTH-1 decision | Reacquire every claim before the completion state changes, then clear `completed_at` and the Completed tracking status together. The baseline lists this separately from completion restore and does not give it a different side effect. This draft uses that same claim-first sequence. It does not invent a second outcome |

**Repository fact.** Today’s cancel already locks the booking, checks `version`, and cancels tasks in one idempotent transaction (`executeCancel`). The claim release is added inside that transaction. It does not open a second transaction.

**Concurrent claims.** Two drafts inserting the same normalized number: one commit wins, the other gets unique violation `23505`, maps to HTTP 409, and stores nothing. Replay of the winner with the same idempotency key and fingerprint returns the stored response from `idempotency_records` for `freight_booking_create`.

**Version.** Container writes compare `containers.version` and increment it. A mismatch is HTTP 409 `Version conflict`, the same message freight updates already return.

---

## D. Tracking event and approval architecture

**Approved.** API and email-originated tracking events do not change `container_tracking_states` until an approval applies them. That apply is skipped when the approval is historical only.

**Approved 10 December 2026. DOC Tracking Approval Scope.** ADMIN, CS, and DOC may approve and reject tracking proposals for every destination, including bulk approval. DOC is not limited to a destination that user is responsible for. The scope is the role. It is not destination assignment, `destination_doc_users`, or `doc_responsible_user_id`. The approval command does not consult those assignment records. The permission key is `tracking.approval.manage`. It is not `tracking.view`, not `tracking.current.update`, not `booking.update`, and not `doc_assignment.manage`. This 10 December decision does not itself insert a `tracking.approval.manage` grant. Section T and the permission matrix record the approved mapping. **Implemented.** Migration `20261211120000_tracking_consolidated` seeds that grant for ADMIN, CS, and DOC. SUPER_ADMIN has no grant row and uses the Super Admin Override. The approve, reject, and bulk commands are implemented. See T.13.

**Approved cardinality (TD-12, TD-13).** See section B.4. The diagram below matches it.

**Approved TD-17. Current tracking data follows the latest approval timestamp among decisions that apply.** This is a coverage correction of the design. It is not an open decision. **Approved 11 December 2026, Decision 1, section T.** A manual correction is a separate precedence barrier. `tracking_events.occurred_at` does not decide whether a correction or an approval wins.

- The current row is the proposal version of the applied decision with the latest `approval_decisions.created_at`, unless a later manual correction is protected by section T.
- `tracking_events.occurred_at` does not choose which approved proposal is current, and it does not choose between a correction and an approval.
- An older event approved later still replaces current tracking data when section T allows the apply. That decision is stored with `retroactive` true when `occurred_at` is earlier than `container_tracking_states.current_event_occurred_at`. A decision that does not apply does not set `retroactive` and does not change `current_event_occurred_at`.
- When the decision applies, the same transaction sets `current_decision_id` and `current_event_occurred_at` from the decision just applied. Decision 8 in section T does this even when the snapshot equals the current fields.
- Under the section C.1 lock, load `approval_decisions.created_at` through `container_tracking_states.current_decision_id` and load `manual_corrected_at`. A decision whose `created_at` is earlier than, or equal to, that stored approval timestamp does not overwrite the state. A decision whose `created_at` is earlier than, or equal to, `manual_corrected_at` does not overwrite the correction. When `current_decision_id` is null, there is no stored approval timestamp to compare. When `manual_corrected_at` is null, there is no correction barrier. Equal timestamps do not replace a row already stored.
- A historical-only approval after `freight_bookings.status = cancelled` writes the decision and does not change current tracking data, `current_decision_id`, `manual_corrected_at`, delay, or claims.

**Technical.** The decision row stores `historical_only` true when the booking is `cancelled` at approval time, and `retroactive` true only when a non-historical approval rolls current data back to an older event.

| Step | Effect on current data |
|---|---|
| Event inserted, including after cancellation | No change to ETA, status, vessel, voyage, or location. The event row is stored |
| Proposal opened | Proposal status becomes Pending. No change to current tracking data. Many proposals may reference one original event |
| Round rejected | Proposal status becomes Rejected. No current-data write. The one final decision row is append-only |
| Round approved, booking not cancelled | Proposal status becomes Approved. Section T.1 locks and re-reads `containers.version` and `manual_corrected_at`. The snapshot is written only when the decision is strictly newer than the stored approval and strictly newer than `manual_corrected_at`, or that correction timestamp is null. Otherwise the decision is stored and current fields stay. A write sets `current_decision_id`, may set `retroactive`, recalculates delay, and writes the section T.7 notifications. Recipients use `tracking.view`. The approval command is implemented. `tracking.approval.manage` is seeded for ADMIN, CS, and DOC. SUPER_ADMIN uses the Super Admin Override |
| Round approved, booking cancelled | Historical only. Decision is stored against that proposal version. `historical_only` is true. Current data, `current_decision_id`, and delay are not updated |
| Superseded | **Unresolved.** The status is an approved TD-16 value. The command that sets it is not approved. Section T.2 does not require an implementation to supersede an older proposal |
| No-op approval | **Approved 11 December 2026, Decision 8, section T.8.** The decision is stored, `applied` is true, and `current_decision_id` moves to it. No field-history rows and no notifications. One decision audit row is stored. `containers.version` is not incremented |

**Approved TD-16 statuses.** Event processing status is Received, Validating, Needs Review, Processed, or Unmatched. Proposal status is Pending, Approved, Rejected, or Superseded. See section B.4. These are not the 11 container tracking statuses. Needs Review and Unmatched do not update current data. Decision 2 in section T is implemented: successful validation creates one Pending proposal. The conflict, out-of-order, and supersede tests stay unresolved Open Decisions in section B.4.1 and are not implemented.

**Approval timestamp ordering. Approved TD-17, with this enforcement.** The approval timestamp is `approval_decisions.created_at`. Current data is the latest such timestamp among decisions that were applied, not the latest `occurred_at`. The one final decision is the only row for that round. A later round is a new immutable `approval_rounds` row. The insert trigger rejects it while an earlier round of that version has no decision. Applying an approval uses the `proposal_version_id` on the decision. A version created after that decision is not applied by it.

**Editing an approved event. Technical.** The event row and the approved version are not updated. A new proposal version is inserted. Current data changes only when a later round on that version is approved, and only when that approval is not historical only. The manual path in section E is the exception that writes current data without a round, and it is refused when the booking is cancelled.

```mermaid
flowchart TD
  Ev[Original TrackingEvent] --> Pr[TrackingProposal]
  Pr --> Ver[Immutable ProposalVersion]
  Ver --> Rnd[ApprovalRound]
  Rnd --> Dec[One final ApprovalDecision]
  Dec -->|references| Ver
  Dec -->|approved and not historical only| St[ContainerTrackingState]
  Dec -->|approved and not historical only| Hist[TrackingChangeHistory]
```

---

## E. Manual tracking updates

**Approved TD-18 and TD-19, as carried by this design’s closed list.** A manual update is not held for a second approval. It updates current tracking data in the same transaction. A reason is required. Actor, time, previous value, and new value are stored. Fields changed together share one `transaction_id`.

**Approved 10 December 2026. DOC Current Tracking Data Scope.** ADMIN, CS, and DOC may edit current tracking data for every destination. DOC is not limited to a destination that user is responsible for. The scope is the role. It is not destination assignment, `destination_doc_users`, or `doc_responsible_user_id`. The command does not consult those assignment records.

**Approved 10 December 2026. Dedicated correction permission.** Current Tracking Data Correction uses `tracking.current.update`. That key is not `booking.update`, not `tracking.approval.manage`, not `tracking.view`, and not `doc_assignment.manage`. ADMIN, CS, and DOC hold the business authorization for every destination. This decision names the key and does not insert a `tracking.current.update` grant. It does not add that key to the permission registry or the permission matrix. `booking.update` does not authorize this command.

**Approved 10 December 2026. Correction history.** A manual correction requires a non-blank reason. Each changed field writes one append-only `tracking_change_history` row with the previous value, the new value, the actor, the time, the reason, and the shared `transaction_id`. The same transaction inserts one `security_audit_events` row for the command. That security row is the audit log. It is not a substitute for the field history. A no-op writes neither.

**Proposed command** `applyManualTracking`:

1. Lock order C.1, including the tracking-state row.
2. Reject when the booking is `cancelled`. A manual update writes current tracking data. The approved historical-only policy forbids that write. Post-cancellation events still use section D.
3. Reject when `reason` is blank.
4. Compare `container.version`.
5. For each of ETA, tracking status, vessel, voyage, and location, if the submitted value differs, write one history row and stage the new column. `trackingStatus`, when sent, must be one of the 11 approved statuses.
6. If none differ, commit no history and send no notification. Return 200 with `noOp: true`. Still store the idempotency receipt for the manual operation because the command succeeded. **Technical** operation name `tracking_manual_update` on `idempotency_records` via a new allowed value in the existing check constraint. Adding a value does not drop the append-only trigger.
7. If any field changed, update the state, set `manual_corrected_at` to the transaction timestamp, increment `containers.version`, and recalculate `delay_since` by section I and section T.7. Do not write `completed_at` or `claim_released_at`.
8. **Approved 11 December 2026, Decision 5.** Reject a change into `Completed` and a change out of `Completed`. This command does not release or reacquire claims. Completion and restoration stay outside section T. The earlier completion side effects in this step are withdrawn for this command.
9. **Approved 10 December 2026. Approved extension 11 December 2026, Decision 7. Implemented with section T.** An ETA change writes one ETA Change Notification. That event is written whether or not the 24-hour condition is met. A delay transition writes one Delay Alert. The two events stay separate. Other changed fields in that `transaction_id` still share one combined notification. In-app delivery is always enabled. Email follows global notification settings and is sent only after this transaction commits. Recipients of the ETA Change Notification and the Delay Alert are users who hold `tracking.view`. That eligibility does not require `tracking.current.update` or `tracking.approval.manage`. A no-op sends none.

**Permission.** **Project Owner decision OD-AUTH-1, 2026-12-10, key named in this reconciliation.** ADMIN, CS, and DOC may edit current tracking data for every destination through `tracking.current.update`. DOC is not limited to a responsible destination. The scope is the role, not destination assignment. The key is not `booking.update` and is not `tracking.approval.manage`. DOC remains deny on `booking.update`. `booking.update` does not authorize this command. The same decision does not authorize manual event creation, proposal approval, container completion, completion restore, leaving Completed, document upload, document soft-delete, or ordinary freight booking edit. SUPER_ADMIN may perform this correction through the Super Admin Override. This decision does not insert a Super Admin grant row.

**Implemented Package B, 11 December 2026.** `PATCH /api/v1/containers/:id/tracking` is registered. Migration `20261211110000_tracking_current_update` seeds permission `20000000-0000-4000-8000-000000000047`, key `tracking.current.update`, resource `tracking`, action `current.update`, effect `manage`, for ADMIN, CS, and DOC only. The client lock is `containers.version`. Mutable state columns are `eta`, `tracking_status`, `location_text`, `vessel_id`, and `voyage_id`. A transition into or out of `Completed` is rejected. `completed_at`, `claim_released_at`, and `container_tracking_states.version` are not written. A real field change sets `manual_corrected_at`, recalculates `delay_since`, and writes the section T.7 notifications. A container with no tracking-state row returns HTTP 409 and the row is not created. A no-op returns `noOp: true`, does not increment `containers.version`, and writes neither history, a security-audit row, nor a notification. The idempotency receipt for `tracking_manual_update` is still stored. The command does not insert a tracking event, proposal, or approval decision. The earlier Package B verification on `act_test` passed 61 files and 414 tests before Decision 7 was added to this command. The combined section T verification is recorded in T.13.

---

## F. Transaction and concurrency design

**Repository fact.** `withIdempotency` takes a session advisory lock, waits up to 10 seconds, then returns 409 `IDEMPOTENCY_IN_PROGRESS`. The business work and the receipt commit together. Fingerprint mismatch is 409. Deadlock `40P01` is retried inside `withDeadlockRetries`.

**Approved bulk rules.** Each proposal is its own transaction. Partial success is allowed. Work continues after the browser disconnects. Each stored business result is Success, Failed, or Skipped. There is no fourth business result and no permanent bulk-operation history. The receipt remains until the request is complete, then for 24 hours, as section B.9 defines completion. A replay with the same key and fingerprint returns that receipt and does not add jobs. A different fingerprint on that key returns 409. The key can be inserted again only after cleanup has removed the expired receipt.

**Three different facts.** A business result is a row in `bulk_approval_results`. A job state is `worker_jobs.state` and is not that result. A transaction outcome is commit or rollback. Rollback by itself does not insert Failed. The worker reads any existing result for that receipt and proposal before it locks or changes the proposal.

| Command | Transaction | Locks | Idempotency | Conflict |
|---|---|---|---|---|
| Create draft with containers | One | New rows. Uniqueness is the partial index | `freight_booking_create` on existing ledger | 409 on number clash. Full rollback |
| All completed / leave completed / completion restore | One | Order C.1 | New operation name on existing ledger | 409 version or unique. Full rollback |
| Cancel booking | Existing cancel transaction | Booking, tasks, then containers by id | `freight_booking_cancel` | Already cancelled: 409, no second history |
| Approve one proposal | One | Order in section T.1: C.1, then the proposal, then the round insert locks the version. Re-read `containers.version` and `manual_corrected_at` after those locks | `tracking_proposal_approve` on the permanent ledger. No `bulk_approval_results` row | Replay with the same idempotency key and fingerprint returns the stored response. A different fingerprint is 409. A business conflict, including a stale `containers.version`, rolls back and stores no idempotency row. A transient abort stores no idempotency row and does not become a bulk Failed result |
| Reject one proposal | One | Same locks. No current-data write and no `containers.version` increment | `tracking_proposal_reject` on the permanent ledger | Same replay and conflict rules. No field-history rows |
| Bulk approval | One transaction **per proposal**, after the HTTP request has inserted the receipt and one job per proposal | Same lock order as single approval, per item. Lock the job by lease token, then read the result | One receipt for the request. It stays through processing and for 24 hours after completion. One insert-only result row per proposal | See the recovery rules below this table |
| Manual update | One | Order C.1 | `tracking_manual_update` | No-op writes no history |
| DOC assign / reassignment decision | One | Booking, then open pending row | New operation name | Version 409 |
| DOC user inactivation | One transaction per Active booking, in ascending booking id. Active here is the section C hold: non-cancelled and not all-completed | That booking only | System job idempotency key per user id | Second run finds those primaries already null and skips. Cancelled and all-completed bookings are not unassigned |

**Bulk recovery.** The receipt’s proposal set is the set of `bulk_proposal_approval` jobs inserted with that receipt. A read or replay lists every one of those proposals. A proposal with a result row returns that stored outcome. A proposal with no result row is unfinished for as long as the request is not complete. Unfinished is not a business result. Replay does not invent Failed for it. Repeated transient aborts do not complete the request and do not make the receipt eligible for cleanup.

The claim transaction only sets the lease. The proposal transaction then locks that job with `SELECT … FROM worker_jobs WHERE id = ? AND lease_token = ? FOR UPDATE`. That lock does not test `locked_until`. Zero rows means this worker no longer owns the lease. It inserts nothing and does not change the job. While that lock is held, another claim’s `FOR UPDATE SKIP LOCKED` skips this row and does not wait. A later claim can take the row only after this transaction commits, rolls back, or the server terminates the session, and only when the claim predicate matches. A stale worker therefore cannot commit a decision after a newer worker has taken the lease, and it cannot update the job row because its token no longer matches.

**Proposal transaction duration. Technical parameter, not a business rule.** Repository fact: `docker-compose.yml` runs `postgres:18` with no custom server configuration. `transaction_timeout`, `statement_timeout`, and `idle_in_transaction_session_timeout` are therefore at the PostgreSQL default of 0, which disables them. The API sets `lock_timeout` to 2 seconds only around a spare-space quantity or allocation `FOR UPDATE`, then clears it (`apps/api/src/spare-space/idempotency.ts`). That setting does not cover a tracking proposal transaction, and it does not limit execution time. `PrismaService` does not set an interactive-transaction timeout, and these commands use a `pg` client. No worker-cancellation timeout exists. A live session can hold a row lock until the server ends that transaction.

The proposal transaction supplies the missing limit. This behavior was observed on a disposable PostgreSQL 18.7 server, not on the ACT database. `transaction_timeout` does not start at `BEGIN`. Time already spent in the open transaction is not counted. The limit starts when the setting is applied, and it then includes later statement execution, lock waits, and idle time between statements. The observed failure is fatal `25P04`, `terminating connection due to transaction timeout`. The server rolls the open transaction back. An insert made in that transaction was not visible afterward. `SET LOCAL` restores the previous session value after a normal commit or rollback. A `25P04` failure leaves no session to restore.

The remaining lease is calculated in PostgreSQL, not from application-server time:

```text
floor(extract(epoch FROM (locked_until - clock_timestamp())) * 1000)
```

The value is an integer number of milliseconds. A fractional setting is not used: on this server, `1.5` became `2ms` and `0.4` became `0`. `set_config('transaction_timeout', '0', true)` succeeds and leaves the timeout disabled, so a result below 1 must not be passed to `set_config`. A second `clock_timestamp()` in the same statement can reach that result after an earlier check has passed: that call returned `0`, and the next statement ran. A negative value raises an error instead. The floor is computed once. The armed value is that floor minus 1 millisecond, and only when the deadline check in the arming statement passes.

An inherited timeout can change this result. With `statement_timeout` at 10 seconds and `transaction_timeout` at 1 second, the server reported `25P04`. With both set to 1 second, it again reported `25P04`. With `statement_timeout` at 300 milliseconds and `transaction_timeout` at 5 seconds, the server reported `57014` and did not terminate the connection. With `idle_in_transaction_session_timeout` at 400 milliseconds and `transaction_timeout` at 5 seconds, the idle wait ended in fatal `25P03`. Setting `statement_timeout` to 0 does not disable `transaction_timeout`. Those two assignments are steps 2 and 3 of the proposal transaction order below. They are local to this transaction. They do not change `postgresql.conf` or the session value of any other command. The order is `BEGIN`, those two settings, `SET LOCAL lock_timeout = '2s'`, the pre-arm `worker_jobs` lock, the lease-arming statement while that lock timeout is still 2 seconds, `SET LOCAL lock_timeout = '0'` only after arming returns, then the booking, container, tracking-state, and proposal locks and the result handling in steps 9 and 10. Arming is not the next statement after the two timeout settings.

The job-row lock is taken before `transaction_timeout` is armed, so that wait is not covered by it. **Repository fact:** `lockRows` in `apps/api/src/spare-space/idempotency.ts` runs `SET LOCAL lock_timeout = '2s'`, then the SQL passed to it, then `SET LOCAL lock_timeout = '0'`. `withIdempotency` does not set `lock_timeout`. The only callers are spare-space reserve, confirm, release, cancel, actual-booking, and voyage-replacement commands. No tracking module calls `lockRows`. A `pg` connection that does not call it keeps the server default, which is 0 and means the lock can wait without a limit. The spare-space helper therefore does not bound this job lock, and this design does not call it.

**Proposed for this transaction only.** After the two timeout assignments above, and before the job lock, this transaction runs `SET LOCAL lock_timeout = '2s'`. The 2 seconds are a technical parameter for this one wait. They are the same number the spare-space helper uses, not a setting that helper applies here, and spare-space behavior is unchanged. The pre-arm statement is:

```text
SELECT id
FROM worker_jobs
WHERE id = $job_id
  AND lease_token = $token
FOR UPDATE
```

Zero rows means this token does not own the job. The worker rolls back and writes nothing. `55P03` also rolls the transaction back and writes no business result. `lock_timeout` stays at 2 seconds through the arming statement below. After that statement returns, the worker runs `SET LOCAL lock_timeout = '0'`, so the later booking, container, tracking-state, and proposal locks are not cut off at 2 seconds. Those later waits are inside `transaction_timeout`.

The arming statement runs only after the statement above has locked the row in this same transaction. On PostgreSQL 18.7, a statement that both waits for `FOR UPDATE` and calls `clock_timestamp()` reads the clock before the wait. After a 2480 ms wait, the armed value was 7299 ms, the remaining time from the start of the wait, so the timeout outlived the lease by the wait. Passing that floor straight to `set_config` is also late without a wait. `set_config` starts the timeout when it executes, which is after the floor was calculated. In 1,000 trials on this server, with the fractional millisecond of `locked_until` spread across the millisecond, 17 configured deadlines were already past the lease at a timestamp taken before `set_config` ran. The largest overshoot was 0.291 ms. One millisecond is the smallest integer this server can subtract: the exact arming statement reached its post-setting clock in at most 0.220 ms across 1,000 trials, a fractional setting can round upward, and zero disables the timeout. A floor below 2 leaves nothing to arm.

```sql
WITH raw AS MATERIALIZED (
  SELECT locked_until, clock_timestamp() AS calc_at
  FROM worker_jobs
  WHERE id = $job_id
    AND lease_token = $token
  FOR UPDATE
),
calc AS MATERIALIZED (
  SELECT locked_until,
         floor(extract(epoch FROM (locked_until - calc_at)) * 1000)::bigint - 1 AS ms
  FROM raw
),
applied AS MATERIALIZED (
  SELECT set_config('transaction_timeout', calc.ms::text, true) AS applied,
         calc.ms,
         calc.locked_until
  FROM calc
  WHERE calc.ms >= 1
),
checked AS MATERIALIZED (
  SELECT applied.applied,
         applied.locked_until > clock_timestamp() + (applied.ms * interval '1 millisecond') AS inside
  FROM applied
)
SELECT CASE
         WHEN checked.inside THEN checked.applied
         ELSE pg_catalog.div(1, CASE WHEN checked.inside THEN 1 ELSE 0 END)::text
       END
FROM (SELECT 1) AS anchor
LEFT JOIN checked ON true
```

`calc_at` is the one lease clock. `ms` is its floor minus 1 millisecond. `set_config(..., true)` is local to this transaction and runs only when `ms` is at least 1. The `checked` clock is read after that call returns. The statement returns the setting only when `locked_until` is strictly after that later clock plus the armed interval, so the configured deadline is earlier than the lease. On a 20-second lease the returned setting was `19995ms`. In 1,000 uncontended trials the check passed every time, with at least 0.848 ms between the configured deadline and the lease. A 20 ms stall between `set_config` and the check raised `22012`. Waiting 646 ms for a row another session held also raised `22012`. The next statement did not run in either case.

A missing id, a different token, or a floor below 2 ms takes the same `22012` path. The `applied` query is empty, so `set_config` is not called. A 0.4 ms lease produced no call. A 1.5 ms lease aborted. `22012` writes no decision and no business result. It is not a Failed result. After `ROLLBACK`, the session value of `transaction_timeout` is 0 again. The `FOR UPDATE` inside `raw` locks `worker_jobs`. When arming succeeds, that lock is still held: another session’s `FOR UPDATE` ended with `55P03` while this transaction slept. The lock remains until commit, rollback, or session termination. With a 350 ms lease the statement armed `328ms`, `pg_sleep(2)` then ended the connection with fatal `25P04`, and the insert from that transaction was not visible afterward. The fatal log fell in the millisecond of `locked_until` or the millisecond before it. This check bounds the configured deadline. It does not claim the backend’s timer signal is delivered early.

Cleanup locks a job with `FOR UPDATE` only while deleting a receipt whose `expires_at` is already past. An unfinished proposal receipt has a null `expires_at`, so cleanup does not take this row during normal processing. Another worker’s claim uses `FOR UPDATE SKIP LOCKED` and does not wait on this row. The pre-arm statement does not use `SKIP LOCKED`, so it waits if a proposal transaction already holds the row. That wait stops at 2 seconds instead of continuing until the other transaction ends.

**Proposal transaction order.** The worker takes a `pg` connection from its pool. That connection does not pass through `withIdempotency` or `lockRows`. The claim transaction has already committed on its own connection and released its row lock. This transaction then runs:

1. `BEGIN`.
2. `SET LOCAL statement_timeout = 0`.
3. `SET LOCAL idle_in_transaction_session_timeout = 0`.
4. `SET LOCAL lock_timeout = '2s'`.
5. The first `worker_jobs` statement above. The `WHERE` clause is the lease-token check. This is the lock that can wait, and the wait stops at 2 seconds.
6. On zero rows or `55P03`, `ROLLBACK` and stop. No decision and no result.
7. The arming statement above, with `lock_timeout` still at 2 seconds. It locks the same row again, subtracts 1 millisecond from the floor, and returns a setting only when the configured deadline is strictly before `locked_until`. `22012` aborts the transaction. `ROLLBACK` and stop. No decision and no result.
8. `SET LOCAL lock_timeout = '0'`.
9. Lock the booking, its containers, its tracking state, and the proposal, in the section B.4 order. Read `bulk_approval_results` in a new statement.
10. Apply the proposal, or roll back. A commit writes the decision and the Success row together. A timeout, a transient abort, a lost token, or `22012` from the arming statement writes neither.

When the limit is reached, the dead connection cannot commit. The approval decision, the Success result, and the current tracking data are written only in this transaction, so a timeout leaves none of them. This is a transient abort, not a business Failed result. The worker discards the connection. On a new connection it may set the job back to `pending` and clear `locked_until` only where `lease_token` still matches. Zero rows means a newer claim owns the job, and that update writes nothing. The timed-out worker does not insert a decision or a result. A Success row that was committed by an earlier transaction is read and is not applied again.

After that job lock, the worker locks the proposal in the section B.4 order and then, as a new statement, reads `bulk_approval_results` again. The new statement is required so READ COMMITTED can see a result the other worker committed while this one waited.

- A stored Success, Failed, or Skipped row is returned as stored. The worker does not apply the proposal and does not change the row. A committed Success cannot become Failed. This is also the path after a crash that happened once the decision transaction had committed.
- No row, and another actor already approved the proposal: insert Skipped. Do not write a second decision.
- No row, and this attempt hits a business conflict: the proposal transaction rolls back, so no decision remains. A following transaction locks the same job by lease token, reads the result again, and inserts Failed only when that read is still empty. If the unique `(receipt_id, proposal_id)` key rejects the insert, the stored row is the result. Business conflicts are validation failure, version mismatch, and a proposal state this actor cannot approve. An approval by another actor is Skipped, not Failed.
- No row, and this attempt hits a transient abort: roll back and insert no result. A follow-up update that matches the lease token sets the job back to `pending` and clears `locked_until`, so the proposal stays reclaimable. Transient aborts include deadlock `40P01`, serialization failure `40001`, connection failure in class `08`, admin shutdown `57P01`, too many connections `53300`, lock timeout `55P03`, and proposal-transaction timeout `25P04`. `22012` from the lease-arming statement is the refusal in section F. It inserts no result and is not retried as a deadlock. The existing deadlock helper may retry inside the attempt. A retry that still aborts this way inserts no Failed row. `25P04` closes the connection, so the follow-up uses a new connection.
- The worker dies before commit: PostgreSQL rolls the open transaction back, including the job lock. No result row is written. The lease stays until `locked_until`. The next claim starts by reading results, finds none, and may run the proposal again.
- The worker dies after commit: the decision and the Success row are already stored. If that row was the last missing result, the same commit called `mark_bulk_receipt_complete`. The next claim reads Success and does not run the proposal again. Its job update matches its own lease token only.

**Retry.** Database deadlock retry stays the existing helper. A unique violation on a container claim is not retried. **Approved:** a recorded failed tracking email is not retried. The mailer window is section B.11.

**Worker crash.** The lease remains until `locked_until`. The database does not clear it when the process dies. After expiry another worker may claim the row. Completion updates only when `lease_token` still matches. A bulk claim that finds a stored result completes the job and does not apply the proposal.

### F.1 Sequence: container creation

```mermaid
sequenceDiagram
  participant API
  participant DB
  API->>DB: BEGIN
  API->>DB: Insert freight_bookings draft
  API->>DB: Insert each container claim held
  API->>DB: Insert one empty container_tracking_states row per container
  API->>DB: Insert DOC tasks and booking history
  alt unique violation or blank normalized number
    API->>DB: ROLLBACK including the idempotency receipt
  else ok
    API->>DB: Insert idempotency_records
    API->>DB: COMMIT
  end
```

### F.2 Sequence: proposal approval

**Approved 10 December 2026.** The actor check is the tracking-approval role. It is not a destination filter. ADMIN, CS, and DOC pass for every destination. The sequence does not read `destination_doc_users` or `doc_responsible_user_id`.

```mermaid
sequenceDiagram
  participant W as Worker
  participant DB
  W->>DB: BEGIN
  W->>DB: SET LOCAL statement_timeout = 0
  W->>DB: SET LOCAL idle_in_transaction_session_timeout = 0
  W->>DB: SET LOCAL lock_timeout = 2s
  W->>DB: Lock worker_jobs by id and lease_token FOR UPDATE
  alt zero rows or 55P03
    W->>DB: ROLLBACK. No decision and no result
  else token owns the job
    W->>DB: Arm transaction_timeout while lock_timeout is still 2s
    alt 22012
      W->>DB: ROLLBACK. No decision and no result
    else armed
      W->>DB: SET LOCAL lock_timeout = 0
      W->>DB: Lock the booking, its containers, its tracking state, and the proposal in section B.4 order
      W->>DB: Re-read bulk_approval_results
      alt stored Success, Failed, or Skipped
        W->>DB: Return the stored row. Do not apply
      else another actor already approved it
        W->>DB: Insert Skipped. Do not write a second decision
      else business conflict
        W->>DB: ROLLBACK the proposal transaction
        W->>DB: A later transaction inserts Failed only when the result read is still empty
      else transient abort
        W->>DB: ROLLBACK. Insert no result
      else apply and booking not cancelled
        W->>DB: Apply only if this approval timestamp is latest
        W->>DB: Flag retroactive when the event is older
        W->>DB: Recalculate delay
        W->>DB: Insert the one final decision and the Success row together
        W->>DB: COMMIT
      else historical only
        W->>DB: Insert the one final decision with historical_only and the Success row together
        W->>DB: Leave current tracking data unchanged
        W->>DB: COMMIT
      end
    end
  end
```

The numbered proposal transaction in this section is the authoritative sequence. This diagram follows that sequence: the job lock, the arming statement, the section B.4 locks, and the post-lock re-read come before any stored-result, Skipped, Failed, or apply branch. The Success, Failed, and Skipped branches are the bulk receipt. A single approval does not write `bulk_approval_results`. Its replay is the existing `idempotency_records` row for that operation, which is insert-only. A single-approval transient abort stores no idempotency row.

### F.3 Sequence: manual update

Section E. Lock order C.1. No approval row, no worker-job lock, and no bulk result row. History and current data commit together. No-op skips history and notifications and still commits the idempotency receipt. **Approved 10 December 2026.** The actor check is `tracking.current.update`. It is not `booking.update`, not `tracking.approval.manage`, not `tracking.view`, and not a destination filter. ADMIN, CS, and DOC pass for every destination. The sequence does not read `destination_doc_users` or `doc_responsible_user_id`.

### F.4 Sequence: bulk approval

```mermaid
sequenceDiagram
  participant API
  participant DB
  participant W as Worker
  API->>DB: Insert one receipt and one job per proposal
  Note over API: HTTP returns 202. Browser may close
  loop each proposal
    W->>DB: Run the numbered proposal transaction and the F.2 diagram
    Note over W,DB: Stored result, Skipped, Failed, or Apply is chosen only after the post-lock re-read
  end
```

Each proposal iteration uses the numbered proposal transaction and the F.2 diagram. A result read before those locks does not choose Skipped, Failed, or Apply. That choice uses the post-lock re-read. Each business result is an insert into `bulk_approval_results`. Success is in the same transaction as the decision. That same transaction calls `mark_bulk_receipt_complete` when no proposal remains unfinished. Identity columns of the receipt are not modified. `idempotency_records` is not updated or deleted. Replay of a stored result does not apply the proposal again and does not change Success to Failed. Cleanup does not delete a receipt whose `expires_at` is null, and it does not insert Failed.

### F.5 Sequence: booking cancellation

Existing cancel, plus claim release, plus pending close with no reassignment notification, one commit.

### F.6 Sequence: completion restore

One transaction. Lock the booking. Reject if `cancelled`. Reacquire every claim. On a unique violation, roll back the claim changes and the completion changes together. On success, clear `completed_at` and the Completed tracking status in that same transaction, then commit.

### F.7 Sequence: DOC reassignment

```mermaid
sequenceDiagram
  participant API
  participant DB
  API->>DB: Lock freight booking
  API->>DB: Read destination doc users and user status
  alt same DOC as current primary
    API->>DB: Insert pending_decision_history only
  else primary changes
    API->>DB: Update primary and insert assignment_history
  end
  API->>DB: Insert notifications for that situation
  API->>DB: COMMIT
```

---

## G. DOC assignment architecture

**Approved baseline §4 and §6.**

Eligibility is evaluated at decision time: `users.status = active` and role code `DOC`. Inactive or non-DOC users are ignored for auto-assign. They are rejected for manual assign.

| Situation | Data | Notification (approved) |
|---|---|---|
| Manual or bulk assign by Admin or Super Admin | Set the one primary, `manual_override = true`, insert `assignment_history` | Not a pending-created event unless the command also opens pending. Do not invent a manual-assign recipient list |
| Pending reassignment created | Insert open `pending_doc_reassignments` | In-app: Super Admin and Admin. Email follows global settings. CS and DOC are not notified |
| Destination change, override set | Keep old primary | Notify old DOC and Admin |
| Destination change, override clear | Auto-assign from eligible DOC users on the new destination | Assign New: old DOC, new DOC, and Admin |
| Auto-assign selects the user who is already primary | Do not insert `assignment_history`. Insert `pending_decision_history` | Notify that DOC and Admin |
| No eligible DOC | Leave pending open. Do not choose a new primary. Do not clear a primary this command did not already replace. The baseline does not say to null an existing primary (OD-NONE-1) | Notify Admin to configure Destination Responsibility in User Management |
| DOC user becomes inactive | Every Active booking whose primary is that user becomes unassigned. Active means non-cancelled and not all-completed, the same meaning as the claim hold in section C. **Baseline technical recommendation (canvas §4):** also clear `manual_override` in that history entry so a later destination change can auto-assign. This is not a new business rule | Normal unassigned: no recipient and no notification |
| Normal unassigned change | Primary cleared without the pending situations above | No notification |
| All containers completed, or freight status set to `cancelled`, while pending is open | Close pending, set `close_reason`, keep rows | No reassignment notification |

**Concurrency.** Destination changes and assign commands take the booking lock first. Two assigns: the second sees the new `version` and returns 409. Inactivation walks booking ids in ascending order so two inactivation jobs cannot deadlock on a pair of bookings.

**Permission** for manual and bulk assign is `doc_assignment.manage`, not `booking.update`. **Baseline technical recommendation (canvas §5).**

**DOC bulk assignment is not TD-22.** It is an Admin or Super Admin operation under `doc_assignment.manage`. The 24-hour receipt, the Success / Failed / Skipped vocabulary, and continuation after the browser closes are approved for tracking Bulk Approval only. This draft does not copy them onto DOC bulk assignment.

**Technical design question TQ-BULK-DOC, not an approved business rule and not an open business decision.** Idempotency and partial-success reporting for DOC bulk assignment are unspecified. Until that technical choice is made, the command locks and commits one booking at a time, the HTTP request waits until the loop finishes, and it does not write `bulk_approval_receipts`. That waiting behavior is a technical placeholder, not a closed business rule.

---

## H. Permission and security

**Repository fact.** The foundation through `20261206200000_doc_task_manage_admin_cs` is 44 keys and 162 grants. Migration `20261210140000_tracking_event_create` adds `tracking_event.create` and four explicit `manage` grants. It does not change earlier rows. Migration `20261211100000_tracking_view` adds `tracking.view` and `view` grants for ADMIN, CS, and DOC. It does not add a SUPER_ADMIN row. Migration `20261211110000_tracking_current_update` adds `tracking.current.update` and `manage` grants for ADMIN, CS, and DOC. It does not add a SUPER_ADMIN row. `doc_assignment.manage` is still not seeded. CS and DOC stay unspecified for that key (OD-AUTH-2).

| Key | Super Admin | Admin | CS | DOC | Use in this design |
|---|---|---|---|---|---|
| `booking.view` | manage | manage | manage | view | Read the freight booking. Not the Tracking Overview, container tracking status, ETA, or event timeline. Those reads use `tracking.view` |
| `booking.update` | manage | manage | manage | deny | Create with containers. Cancel. Not Current Tracking Data Correction. That correction is `tracking.current.update`. Manual Tracking Event Creation approved by OD-AUTH-4 is not this key. Not bulk approval. Not DOC assign |
| `tracking.view` | override; no grant row | view, explicit, seeded | view, explicit, seeded | view, explicit, seeded | Read-only for every destination. Resource `tracking`, action `view`, effect `view`. Tracking Overview, container tracking status, derived ETA, and the tracking event timeline. Recipient key for ETA Change Notification and Delay Alert. Not edit. Not approval for ADMIN, CS, and DOC. Seeded by `20261211100000_tracking_view`. SUPER_ADMIN has no row |
| `tracking.current.update` | override; no grant row | manage, explicit, seeded | manage, explicit, seeded | manage, explicit, seeded | Current Tracking Data Correction for every destination. Resource `tracking`, action `current.update`, effect `manage`. Seeded by `20261211110000_tracking_current_update`. Not `booking.update`. Not `tracking.approval.manage`. Not `tracking.view` |
| `tracking.approval.manage` | override; no grant row | manage, explicit, seeded | manage, explicit, seeded | manage, explicit, seeded | Approve and reject tracking proposals, including bulk, for every destination. Resource `tracking.approval`, action `manage`, effect `manage`. Seeded by `20261211120000_tracking_consolidated`. Not `tracking.view`. Not `tracking.current.update` |
| `doc_task.manage` | manage | manage | manage | manage | Existing SI, VGM, B/L only |
| `destination.view` | view | view | view | view | Read destinations |
| `carrier.view` | view | view | view | view | Read carrier through the voyage |
| `notification_settings.manage` | manage | manage | no row | no row | Tracking email settings. Do not add CS or DOC rows |
| `doc_assignment.manage` | manage | manage | do not seed | do not seed | Manual assign, bulk assign, destination-responsibility membership, pending decisions. Not tracking approval. Not current tracking data |
| `tracking_event.create` | manage | manage | manage | manage | Manual Tracking Event creation only. Approved 2026-12-10. Guard is `TrackingEventCreateGuard`. Not `booking.update`. Not current tracking data, proposal approval, or tracking documents |

**Approved business role policy for tracking approval.** ADMIN, CS, and DOC may approve and reject tracking proposals, including bulk approval, for every destination. **Approved 10 December 2026.** DOC approval is not limited to the destination that user is responsible for. Tracking Approval Scope is the role. It is not destination assignment. This is not inferred from `booking.update` or from `doc_assignment.manage`. DOC remains deny on `booking.update`. Existing grants are not changed.

**Approved permission mapping.** Authorization reads `permission.key`. `resource` and `action` are stored metadata. The grant `effect` is not the action. `tracking.view` is seeded for ADMIN, CS, and DOC and is in `docs/requirements/permission-matrix.md`. SUPER_ADMIN has no `tracking.view` row. `tracking.current.update` is seeded for ADMIN, CS, and DOC and is in the permission matrix. SUPER_ADMIN has no `tracking.current.update` row. `tracking.approval.manage` is seeded for ADMIN, CS, and DOC by `20261211120000_tracking_consolidated`. None of these keys changes the meaning of `booking.update`.

| Permission key | Resource | Action | Effect | Explicit roles |
|---|---|---|---|---|
| `tracking.view` | `tracking` | `view` | `view` | ADMIN, CS, DOC |
| `tracking.current.update` | `tracking` | `current.update` | `manage` | ADMIN, CS, DOC |
| `tracking.approval.manage` | `tracking.approval` | `manage` | `manage` | ADMIN, CS, DOC |

SUPER_ADMIN has no row in this table. That role is authorized by the Super Admin Override.

**Approved authorization rules.** A `view` effect allows a view check and does not allow a manage check. A `manage` effect passes a view check. `tracking.view` is checked at view level. It does not use `PermissionGuard`, because that guard requires `manage`. `tracking.current.update` and `tracking.approval.manage` are checked at manage level. DOC is not filtered by destination assignment for these three keys. `booking.update` stays the freight-booking edit and cancel key.

**Technical implementation dependency TD-IMPL-APPROVAL.** The stored row is key `tracking.approval.manage`, resource `tracking.approval`, action `manage`, and effect `manage` for ADMIN, CS, and DOC. Migration `20261211120000_tracking_consolidated` seeds permission `20000000-0000-4000-8000-000000000048` and those three grants. `TrackingApprovalGuard` requires that key at manage. It does not read `booking.update`, `tracking.current.update`, or `tracking.view`, and it does not filter by `destination_doc_users` or `doc_responsible_user_id`. SUPER_ADMIN has no grant row.

**Approved business rule. Super Admin Override.** SUPER_ADMIN is the highest role and has full system authority. An active authenticated SUPER_ADMIN may perform every permission in every module and every destination. That authority does not require an explicit grant for each permission. Role-to-role inheritance is not the authorization mechanism. The authorization layer applies a Super Admin Override. The override takes precedence over every permission grant and denial, including an explicit `allow`, `view`, `manage`, or `deny` row stored for SUPER_ADMIN. It covers permissions that exist now and permissions added later, including `tracking.view`, `tracking.current.update`, and `tracking.approval.manage`. Authentication, business validation, data integrity, mandatory reasons, approval requirements, and audit logging still apply. A correction by SUPER_ADMIN still requires a reason, field history, and one security-audit row. An approval by SUPER_ADMIN still follows the approval transaction. This decision does not seed a grant and does not change the permission registry.

**Approved business rule. `destination_history.export`.** SUPER_ADMIN may use `destination_history.export` through the Super Admin Override. That authority supersedes the stored SUPER_ADMIN `deny` on this key. ADMIN, CS, and DOC remain denied by their existing grants. No grant row is added. The permission matrix records this cell. The registry row is not changed by this document.

**Committed implementation.** Phase A–C is committed on `main` as `b1ab5d0`. It is not pushed or deployed, and it is not production-verified. `effectivePermission` in `apps/api/src/permissions/effective-permission.ts` returns the direct stored effect, or `missing` when that role has no row. It does not inherit from ADMIN, CS, or DOC. `permits(role, effect, required)` returns true for `SUPER_ADMIN` on both `view` and `manage`, including a stored `deny` and a missing row. ADMIN, CS, and DOC use `allows()`. Existing module guards and the frontend helper in `apps/web/src/features/shell/navigation.ts` call `permits()`. `GET /api/v1/permissions` and the session map still call `effectivePermission`, so both keep stored effects. The SUPER_ADMIN row for `destination_history.export` remains `deny`. No grant row was added or removed. `CutoffReadGuard` remains a four-role read check. `rejectOtherSuperAdmin` still rejects an edit of another Super Admin. Inactive users still fail authentication. Business validation, mandatory reasons, concurrency checks, and audit logging stay outside the override. On 11 December 2026 the two Redis persistence cases in `apps/api/test/abuse-redis.e2e-spec.ts` passed when Docker was available. This documentation pass did not re-run the full API or web suites. Package A read routes are implemented. Correction, approval, and notification recipient routes are not implemented.

**Closed business decision OD-AUTH-5, as amended by the Super Admin Override.** ADMIN, CS, and DOC each have an explicit `view` grant on `tracking.view`. SUPER_ADMIN does not need that row. The scope is every destination. The key authorizes Tracking Overview, container tracking status, ETA, and the tracking event timeline. It is also the recipient criterion for ETA Change Notification and Delay Alert. For ADMIN, CS, and DOC it does not authorize current-data correction or tracking approval. Role-to-role inheritance does not apply. Migration `20261211100000_tracking_view` seeds the ADMIN, CS, and DOC `view` grants. SUPER_ADMIN has no grant row. `GET /api/v1/tracking`, `GET /api/v1/freight-bookings/:id/tracking`, and `GET /api/v1/containers/:id/timeline` are registered. The web overview is `/tracking` and the detail is `/tracking/[id]`. The notification recipient query is implemented on `act_test`. SUPER_ADMIN is authorized by `permits()`, committed on `main` as `b1ab5d0`, without a grant row. Stored effects stay on the session map and on `GET /api/v1/permissions`.

**Approved 10 December 2026. Tracking notification recipients.** ETA Change Notification and Delay Alert go to users who hold the explicit `tracking.view` grant. Holding that key is enough. The recipient does not also need `tracking.current.update` or `tracking.approval.manage`. Recipient eligibility is separate from edit permission and from approval permission. The recipient query does not filter by destination assignment. In-app delivery stays always enabled. Email follows global notification settings. `booking.view` stays the freight-booking read check. It is not the tracking read key and it is not the recipient key. ADMIN, CS, and DOC use the explicit `tracking.view` grants from OD-AUTH-5. SUPER_ADMIN is a recipient through the Super Admin Override. The `tracking.view` grant is already seeded. This recipient rule does not add another grant. The recipient query is implemented on `act_test`.

**Technical implementation dependency TD-IMPL-TRACKING-NOTIFY.** The recipient query uses the explicit `tracking.view` grant for ADMIN, CS, and DOC, and the Super Admin Override for SUPER_ADMIN. No grant is changed by this document. The query is not `booking.view`, not `tracking.current.update`, and not `tracking.approval.manage`. It does not use role-to-role inheritance and it does not filter by destination assignment.

**Closed business decision OD-AUTH-1.** Project Owner decision, 2026-12-10. ADMIN, CS, and DOC may edit current tracking data through `PATCH /containers/:id/tracking` for every destination. DOC is not limited to a destination that user is responsible for. Current Tracking Data Scope is the role. It is not destination assignment. The correction uses `tracking.current.update`. That key is not `booking.update` and is not `tracking.approval.manage`. This decision names the key and does not insert a `tracking.current.update` grant. It does not add that key to the permission registry or the permission matrix. It does not authorize `POST /tracking-events`, proposal approval, container completion, completion restore, leaving Completed, tracking document upload, tracking document soft-delete, or ordinary freight booking edit. Proposal approval remains TD-IMPL-APPROVAL. Manual event creation is the separate closed decision OD-AUTH-4. SUPER_ADMIN may perform this correction through the Super Admin Override. This decision does not insert a Super Admin grant row.

**Implemented permission mapping TD-IMPL-DOC-CURRENT.** The stored row is key `tracking.current.update` (`20000000-0000-4000-8000-000000000047`), resource `tracking`, action `current.update`, and effect `manage` for ADMIN, CS, and DOC. SUPER_ADMIN has no row. `TrackingCurrentUpdateGuard` requires that key at manage through `permits()`. It does not accept `booking.update`, `tracking.approval.manage`, or `tracking.view`, and it does not filter by `destination_doc_users` or `doc_responsible_user_id`. `PATCH /api/v1/containers/:id/tracking` is registered. The command writes one `tracking_change_history` row per changed field and one `security_audit_events` row. `tracking.approval.manage` remains unseeded.

**Closed business decision OD-AUTH-4.** Project Owner decision, 2026-12-10, with no conditions. SUPER_ADMIN, ADMIN, CS, and DOC may create Manual Tracking Events through `POST /tracking-events` with `source = manual`. This decision applies only to that manual creation. The business decision itself does not select a permission key. It does not change Section D: the insert does not update current tracking data. It does not authorize current tracking data writes, proposal approval, container completion, completion restore, leaving Completed, tracking document upload, tracking document soft-delete, ordinary freight booking edit, or external ingestion. Current tracking data remains closed OD-AUTH-1 and TD-IMPL-DOC-CURRENT. Proposal approval remains TD-IMPL-APPROVAL. External ingestion remains OD-INT-1.

**Implemented permission mapping TD-IMPL-MANUAL-EVENT.** Project Owner approval, 2026-12-10. The key is `tracking_event.create` (`20000000-0000-4000-8000-000000000045`, resource `tracking_event`, action `create`). SUPER_ADMIN, ADMIN, CS, and DOC each have an explicit `manage` grant. `TrackingEventCreateGuard` reads `request.auth.permissions["tracking_event.create"]` and calls `permits(request.auth.user.role, effect, "manage")`. Missing authentication is 401. For ADMIN, CS, and DOC a missing effect, `deny`, or `view` is 403, and `manage` passes. SUPER_ADMIN passes through `permits()` even when the stored effect is `deny` or missing. `booking.update` is not read. `effectivePermission` returns the stored cell and does not inherit. The stored `tracking_event.create` grants are unchanged. This mapping does not reopen OD-AUTH-4. `POST /api/v1/tracking-events` is implemented. The insert sets `processing_status` to Received, `source` to `manual`, and `received_at` from the server clock. The idempotency operation is `tracking_event_create` on the permanent `idempotency_records` ledger. The client sends `containerId`, `occurredAt`, and `payload`. The insert does not update current tracking data. Later processing-status transitions are the proposed lifecycle in section B.4.1. They are not implemented.

**Guards.** Reuse `AccessTokenGuard`. `TrackingEventCreateGuard` is implemented and is mounted with `AccessTokenGuard` on `TrackingEventsController` (`apps/api/src/tracking-events/tracking-events.controller.ts`). It checks `tracking_event.create` at manage. **Repository fact.** `PermissionGuard` always requires `manage`, so it is not the guard for `tracking.view`. The tracking read guard checks `tracking.view` at view, the same level pattern as `freight-booking.guards.ts`. A `view` effect fails a manage check. A `manage` effect passes a view check. Missing auth is 401. For ADMIN, CS, and DOC a missing effect, `deny`, or an effect below the required level is 403. SUPER_ADMIN passes through `permits()`, committed on `main` as `b1ab5d0`. That check allows SUPER_ADMIN before the stored effect is compared. ADMIN, CS, and DOC use the explicit rows in the mapping table. SUPER_ADMIN uses the Super Admin Override and does not need a grant row. `booking.update`, `tracking.current.update`, and `tracking.approval.manage` do not satisfy the `tracking.view` check for ADMIN, CS, and DOC. Notification recipients use that same read authority. The recipient query is not implemented. The check does not use role-to-role inheritance and does not filter by destination. `tracking.view` is seeded for ADMIN, CS, and DOC. `tracking.current.update` and `tracking.approval.manage` are not seeded.

**Repository facts.** `tracking.view` is seeded for ADMIN, CS, and DOC. SUPER_ADMIN has no `tracking.view` row. `tracking.current.update` is seeded for ADMIN, CS, and DOC. SUPER_ADMIN has no `tracking.current.update` row. `tracking.approval.manage` is not in the registry or the permission matrix. There is no notification module under `apps/api/src` and no notification settings table. `POST /api/v1/tracking-events` exists and uses `tracking_event.create`. `GET /api/v1/tracking`, `GET /api/v1/freight-bookings/:id/tracking`, and `GET /api/v1/containers/:id/timeline` are the Package A reads and include `containers.version`. `PATCH /api/v1/containers/:id/tracking` is the Package B correction. `tracking_change_history` is in the schema. Proposal, approval, and tracking notification storage are not in the schema.

**Audit.** Business field changes go to the append-only history tables in section B. `security_audit_events` stays the security log. It is not the tracking field ledger (**repository fact**, phase-1 design). A current-data correction writes both: one history row per changed field, and one security-audit row for the command.

**Credentials.** Carrier API secrets and mailbox credentials are not columns on `carriers`. They are not designed until OD-INT-1 and OD-INT-2. Logs keep the existing Pino redaction list in `apps/api/src/app.module.ts`.

---

## I. ETA, delay, and tracking status

**Approved TD-15 and TD-23.**

Container ETA is `container_tracking_states.eta`. Booking ETA is derived (section B.13). Clearing ETA sets that column to null and, in the same transaction, recomputes derived booking ETA for the response and recomputes delay.

**Approved tracking statuses.** These are container tracking statuses on `container_tracking_states.tracking_status`. They are not `FreightBookingStatus`.

1. Pending
2. Empty Picked Up
3. Gate In
4. Loaded
5. In Transit
6. Transshipment
7. Arrived
8. Discharged
9. Gate Out
10. Empty Returned
11. Completed

A non-null value outside this list is rejected. Null remains allowed until the first status write. That null is a technical representation of “not set,” not a twelfth status. Canvas §1 and §3 name Arrived and Completed for the delay exclusion and do not quote the other nine. The original BRR file is not in the repository. The list is closed.

**Approved 10 December 2026. ETA Change Notification.** Notify whenever a container ETA changes, including a change to null. Every ETA change is a notification event. This event does not depend on the 24-hour delay threshold.

**Approved 10 December 2026. Delay Alert.** The threshold is 24 hours. Notify when the delay condition below is met. Tracking statuses `Arrived` and `Completed` are excluded. Delay Alert is a separate notification event from ETA Change Notification. One write that changes ETA and also meets or leaves the delay condition writes both events. **Approved 10 December 2026.** Users who hold the explicit `tracking.view` grant receive both events for every destination. They do not need `tracking.current.update` or `tracking.approval.manage`. In-app is always enabled. Email follows global notification settings. ADMIN, CS, and DOC receive them through the explicit `tracking.view` grants. SUPER_ADMIN receives them through the Super Admin Override. `tracking.view` is seeded for ADMIN, CS, and DOC. SUPER_ADMIN has no grant row. The Delay Alert is implemented. A rising edge writes one alert. A falling edge clears `delay_since` and writes no Delay Alert.

**Delay formula, exact:**

```text
delayed = eta is not null
  AND now() >= eta + interval '24 hours'
  AND tracking_status IS DISTINCT FROM 'Arrived'
  AND tracking_status IS DISTINCT FROM 'Completed'
```

`now()` is the transaction timestamp. `Arrived` and `Completed` are tracking-status strings, not `FreightBookingStatus`.

| Transition | In the same transaction |
|---|---|
| Formula becomes true | Set `delay_since` if null. Write one Delay Alert for that rising edge (section K). This event is not an ETA Change Notification |
| Formula becomes false, including ETA clear, status Arrived, or status Completed | Clear `delay_since`. Do not write a Delay Alert. An ETA clear in the same write still writes a separate ETA Change Notification |
| ETA changes, including a clear | Recalculate booking ETA for the response and delay in the same transaction. Write one ETA Change Notification whether or not the 24-hour condition is met. If that write also raises delay, write a separate Delay Alert. Clearing delay does not write a Delay Alert. Section E does not merge these two events |
| Leave Arrived or Completed | Recalculate with the formula after the status write. Claims follow section C if completion is involved. Notify according to the status and delay transitions that actually changed |
| 5-minute job | Take lock order C.1, including `FOR UPDATE` on `container_tracking_states`. Recompute the same formula. If this transaction changes `delay_since` from null to a value, set it and send the one rising-edge notification. If the formula becomes false, clear `delay_since` and do not send a notification. If `delay_since` is already set and the formula is still true, repair only a drifted timestamp and do not send a notification |

---

## J. Worker and background jobs

**Proposed schema** is section B.10.

**Claim:**

**Technical parameters, not approved business rules.** `lease_duration` is 60 seconds. `max_claims` is 5 for every job type except `bulk_proposal_approval`. Either number may be changed without a business-rule change. The bulk exception is the technical correction below. The lease stays 60 seconds for bulk jobs too.

```text
UPDATE one row
SET state = 'leased', lease_token = new uuid,
    locked_until = now() + interval '60 seconds',
    attempt_count = attempt_count + 1
WHERE id = (
  SELECT id FROM worker_jobs
  WHERE next_attempt_at <= now()
    AND (locked_until IS NULL OR locked_until < now())
    AND state IN ('pending', 'leased')
    AND (
      job_type = 'bulk_proposal_approval'
      OR attempt_count < 5
    )
  ORDER BY next_attempt_at, id
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING *
```

A `bulk_proposal_approval` job is claimable while its receipt exists. Cleanup does not remove that receipt until 24 hours after `completed_at`. The claim transaction commits before the proposal transaction. The proposal transaction locks the job with `WHERE id = ? AND lease_token = ? FOR UPDATE`, then arms `transaction_timeout` from `clock_timestamp()` and `locked_until` as section F specifies. It does not use application-server time. A second worker’s claim uses `FOR UPDATE SKIP LOCKED`. A job row already locked by the proposal transaction is skipped, not taken, and this claim does not wait on it. After that transaction commits, rolls back, or the session is terminated by `transaction_timeout`, a later claim can see the row. Cleanup locks jobs with `FOR UPDATE`, so it waits. That wait ends when the proposal transaction ends, including when `25P04` releases the lock. Cleanup then applies the `locked_until` check again. It still does not delete a receipt whose `expires_at` is null.

The external call, if any, runs after the claim commits. Before a tracking email is sent, the worker reads `tracking_email_deliveries` for that notification. A row of either `sent` or `failed` means the mailer is not called. A recorded failed row is never updated and never retried. The gap between mailer acceptance and the delivery insert is the section B.11 crash window. This is not exactly-once delivery. Finish the job with `UPDATE … WHERE id = ? AND lease_token = ?`. Zero rows means the lease was lost. Do not write tracking side effects after a lost lease. A bulk reclaim that lost the token inserts no result. Database reclaim does not by itself send email.

**Crash.** Lease stays until `locked_until`. Then the row is claimable. **Approved baseline** statement: the database does not release the lease at crash time. For a bulk proposal job, a crash before commit leaves no result and the next claim may try again. A crash after the decision commits leaves Success, and the next claim returns that row.

**Multiple workers.** `SKIP LOCKED` plus the lease token. The 5-minute reconciliation is one job type with a fixed idempotency key per window, so two workers do not sweep the same window twice.

**Claim limit.** **Technical parameter, not an approved business count.** After `max_claims` of 5, a non-bulk job is set to `state = failed` and is not reclaimed. That job state is not a tracking-approval result. `bulk_proposal_approval` does not stop at five claims. Stopping there, or expiring the receipt on a clock that starts at insert, would either drop an unfinished proposal or record Failed for a transient abort. Neither is allowed under TD-22. A lasting database outage reclaims that job about once per 60-second lease until a real Success, Failed, or Skipped row is stored. The receipt and the idempotency key stay until then, and for 24 hours after the request completes. That is the technical consequence of keeping the receipt until completion. It is not a new business result and it does not change the 24-hour period.

A unique violation or a validation failure on a bulk item is a business result on `bulk_approval_results`. It is not another email attempt and it is not a reason to change a committed Success row to Failed. A transient abort is not that business result.

**24-hour cleanup.** Job type `bulk_receipt_cleanup` calls `delete_expired_bulk_receipts()`. The function selects receipts whose `expires_at` is in the past. It locks the receipt and its jobs. A job with `locked_until >= now()` keeps the receipt for a later pass. When every lease is free, the function deletes that receipt’s result rows, then its jobs, then the receipt. It does not delete a receipt that is still processing, and it does not delete `idempotency_records`. After that delete, the same key may be used for a new request.

**30-day cleanup. Approved retention.** `delete_expired_notification_history()` deletes delivery rows for notifications older than 30 days, then those notification rows. `delete_expired_carrier_sync_history()` deletes only `carrier_sync_history` rows older than 30 days. Neither function deletes approval decisions, tracking change history, assignment history, pending decision history, or `security_audit_events`. Carrier sync history has no writer until OD-INT-1. The function still exists so the retention rule is not dropped when polling is later enabled.

**Not started.** Job types `carrier_poll` and `inbound_email` are not inserted until OD-INT-1 and OD-INT-2. Redis stays login abuse (`AbuseRedisModule`).

---

## K. Notification architecture

**Approved tracking notification policy.** Canvas §6 states that in-app is always enabled and email follows global settings. It does not quote the recipient sentence or the manual-update sentences. Those sentences are closed by this reconciliation. The original BRR file is not quoted here because it is not in the repository.

- **Approved 10 December 2026.** Recipients of an ETA Change Notification and a Delay Alert are users who hold `tracking.view`. That eligibility does not require `tracking.current.update` and does not require `tracking.approval.manage`. Recipient eligibility is separate from edit permission and from approval permission.
- The combined notification for other changed manual fields uses the same `tracking.view` eligibility. It still does not absorb an ETA Change Notification or a Delay Alert.
- **Closed decision OD-AUTH-5.** ADMIN, CS, and DOC each receive an explicit `view` grant on `tracking.view` for every destination. SUPER_ADMIN uses the Super Admin Override and does not need that row. Role-to-role inheritance does not apply. For ADMIN, CS, and DOC the key does not authorize correction or approval. Migration `20261211100000_tracking_view` seeds that grant for ADMIN, CS, and DOC. SUPER_ADMIN has no row. This notification section does not add another grant. `booking.view` is not that key.
- **Technical implementation dependency TD-IMPL-TRACKING-NOTIFY.** The `tracking.view` grant exists. The recipient query is implemented on `act_test`. This dependency does not add another grant.
- In-app rows are always created for those recipients. In-app tracking notification is always enabled.
- Email rows are created only when global settings enable email for that situation. A recorded failed send is stored and is not retried. The crash window before that row commits is section B.11. It does not add a notification rule.
- **Approved 10 December 2026.** Every container ETA change writes an ETA Change Notification. The 24-hour threshold does not gate that event.
- **Approved 10 December 2026.** Delay Alert is a separate event. It uses the 24-hour condition in section I and excludes tracking statuses `Arrived` and `Completed`. A write that does both writes both events.
- The schedule categories already named in canvas §6 are ETD changes, ETA changes, Delay, and Vessel/Voyage changes. ETA Change Notification and Delay Alert are the ETA-change and Delay categories. No further event name is added.
- Other changed fields in one manual-update transaction still share one combined notification. That combined notification does not absorb an ETA Change Notification or a Delay Alert. A no-op sends none.
- The seven pending-reassignment situations in section G keep their own recipient matrix. That matrix is not widened to all staff, and it is not copied onto tracking events.
- CO-04 is unchanged. No LINE. No 7/3/1 cut-off reminder. No cut-off source `SYSTEM` writer.
- The named tracking examples in canvas §6 are examples. Whether they are a complete catalog is source verification SV-NTF-2. This draft does not invent catalog entries.

**Delivery history.** Notification rows are inserted and may be updated only to set in-app `read_at`. They are deleted after 30 days. Email delivery rows are deleted with them. Approval history and the audit log are permanent.

---

## L. Tracking documents

**Source verification SV-DOC-1** for the eight category labels. Eight categories plus Other are in scope. The canvas does not name them, so the eight names are not listed here. `other` is the only category code this draft hard-codes, and it requires a label. Missing names are not treated as a decision to invent labels.

**Proposed access.** Read and download use `booking.view` at view. The download reference is not a bearer for `storage_key` by itself. Section B.12 states the check. Upload and soft-delete remain the proposed `booking.update` manage cells in section M. Tracking document upload is not authorized by the closed OD-AUTH-1 decision. Tracking document soft-delete is not authorized by the closed OD-AUTH-1 decision. The API does not embed file bytes in the JSON body.

**Audit.** Upload and delete insert `tracking_document_events`. Those audit rows are permanent. The 30-day notification retention job does not delete document metadata or file bytes. Document-byte retention is not one of the four approved retention rules, so this draft does not apply 30 days to documents and does not open a new business decision to invent one.

---

## M. API contracts

**Status of this section:** Package A read paths, Package B correction, and the Section T routes in T.13 are implemented. Tracking-document and DOC-assignment paths stay proposed. This draft does not add paths to the generated OpenAPI client.

**Conventions. Repository fact.** Prefix `/api/v1`. Bearer access token. Errors `{ statusCode, message, code? }`. Writes that mutate send header `Idempotency-Key`. Bodies that change a row include `version`. Missing version or blank reason on a manual write is 400 `Invalid request`.

| Method | Path | Permission | Idempotency | Transaction |
|---|---|---|---|---|
| POST | `/freight-bookings` | `booking.update` manage | Existing `freight_booking_create`. The fingerprint includes `containers` | Implemented Phase 1A. Body requires `containers: [{ containerNumber }]` length >= 1. Omitting it, an empty array, or a blank normalized number is 400 `Invalid request`. A held claim is 409. Existing drafts are not backfilled. `destinationId` remains absent |
| GET | `/tracking` | Explicit `tracking.view` at view for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.view`. The ADMIN, CS, and DOC grants are seeded | None | Implemented Package A. Tracking Overview. Paginated freight bookings and their containers. Query `q`, `page`, and `limit`. Each container includes `version` from `containers.version`. It does not return events and it does not write |
| GET | `/freight-bookings/:id/tracking` | Explicit `tracking.view` at view for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.view`. Role-to-role inheritance does not apply. The ADMIN, CS, and DOC grants are seeded | None | Implemented Package A. Detail. Returns containers, stored state, events ordered by `occurred_at`, derived booking ETA, a read-only delay flag, and each container's `containers.version`. It does not write |
| POST | `/freight-bookings/:id/containers` | `booking.update` manage | New key | Claim insert. Lock the booking `FOR UPDATE` and compare `freight_bookings.version`. Reject if cancelled or all-completed without restore |
| POST | `/containers/:id/complete` | `booking.update` manage. Container completion is not authorized by the closed OD-AUTH-1 decision | New key | Sets tracking status Completed and `completed_at` together. 409 if the booking is cancelled. Releases claims only when every container is completed |
| POST | `/freight-bookings/:id/completion-restore` | `booking.update` manage. Completion restore is not authorized by the closed OD-AUTH-1 decision | New key | Section C restore. 409 if cancelled |
| POST | `/tracking-events` | `tracking_event.create` at manage through `TrackingEventCreateGuard`. SUPER_ADMIN, ADMIN, CS, and DOC have explicit `manage` grants. The key is not `booking.update`. The server sets `source = manual`. External ingest has no permission until OD-INT-1 | `tracking_event_create` on the permanent `idempotency_records` ledger. No expiry | Body: `containerId`, `occurredAt`, `payload`. Server sets `source`, `received_at`, `processing_status = Received`, and the actor. The insert does not update current tracking data. A cancelled booking still stores the event. The same transaction enqueues validation. Decision 2, reprocess, and corrected proposal are implemented. Conflict, out-of-order, and supersede stay Open Decisions. Section E is `PATCH /containers/:id/tracking` |
| GET | `/containers/:id/timeline` | Explicit `tracking.view` at view for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.view`. Role-to-role inheritance does not apply. The ADMIN, CS, and DOC grants are seeded | None | Implemented Package A and Section T. Stored tracking events are ordered by `occurred_at`, then `received_at`, then `id`. The response includes `containers.version`, proposals, versions, review history, and decisions |
| POST | `/tracking-proposals/:id/approve` | `tracking.approval.manage` at manage for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.update`, not `tracking.view`, not `tracking.current.update`, and not `doc_assignment.manage`. The command does not filter by destination responsibility. The mapping is seeded for ADMIN, CS, and DOC | `tracking_proposal_approve` on the permanent `idempotency_records` ledger | **Implemented, section T.3.** Body: `proposalVersionId`, `version` (`containers.version`), non-blank `reason`. Unknown keys rejected. One final decision. Section T decides whether it applies |
| POST | `/tracking-proposals/:id/reject` | Same key and the same role scope. The grant is seeded for ADMIN, CS, and DOC | `tracking_proposal_reject` on the permanent `idempotency_records` ledger | **Implemented, section T.3.** Body: non-blank `reason`. Unknown keys rejected. One final decision. No field history and no current-data write |
| POST | `/tracking-proposals/bulk-approve` | Same key and the same role scope. The grant is seeded for ADMIN, CS, and DOC | TD-22 receipt. Not the permanent ledger and not DOC-assignment bulk | **Implemented, section T.6.** 202 plus one job per proposal. Each item carries the approve fields. Destination responsibility does not remove a proposal from the batch |
| PATCH | `/containers/:id/tracking` | `tracking.current.update` at manage for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.update`, not `tracking.approval.manage`, not `tracking.view`, and not `doc_assignment.manage`. The command does not filter by destination responsibility. `booking.update` alone is 403. The ADMIN, CS, and DOC grant is seeded | `tracking_manual_update` | Implemented and verified on `act_test`, 11 December 2026. Not applied to production `act`. Body: `version` (`containers.version`), `reason`, optional eta, trackingStatus, vesselId, voyageId, locationText. Unknown keys are rejected. A change into or out of `Completed` is 400. A missing tracking-state row is 409. A no-op writes neither history nor an audit row and still stores the idempotency receipt. A real correction writes one history row per changed field, one security-audit row, `delay_since` when the delay formula changes, and the Section T.7 notifications. It does not write a tracking event, a proposal, or a decision |
| PUT | `/freight-bookings/:id/doc-responsible` | `doc_assignment.manage` | New key | Manual assign, sets override |
| POST | `/doc-responsible/bulk` | `doc_assignment.manage` | TQ-BULK-DOC. Not a 24-hour bulk-approval receipt | One transaction per booking. The request waits. That wait is a technical placeholder |
| POST | `/freight-bookings/:id/pending-reassignment/decide` | `doc_assignment.manage` | New key | Section G, including same-DOC history rule |
| GET | `/destinations/:id/doc-users` | `destination.view` view | None | Read junction |
| POST | `/destinations/:id/doc-users` | `doc_assignment.manage` | New key | Insert pair if user is active DOC |
| DELETE | `/destinations/:id/doc-users/:userId` | `doc_assignment.manage` | New key | Removes configuration. Does not by itself unassign bookings unless the removed user was primary and is no longer eligible. Unassign uses the inactive rule only when the user is inactive. Removing a still-active user from a destination is **proposed** not to clear primaries that were manual overrides |
| POST | `/freight-bookings/:id/tracking-documents` | `booking.update` manage. Tracking document upload is not authorized by the closed OD-AUTH-1 decision | New key | Metadata plus storage key. Named categories wait on SV-DOC-1. `other` requires a label |
| GET | `/tracking-documents/:id` | `booking.view` view | None | Metadata. The download reference is minted only after this same check and is checked again on use. `storage_key` is not a public URL. 404 if soft-deleted |
| POST | `/tracking-documents/:id/delete` | `booking.update` manage. Tracking document soft-delete is not authorized by the closed OD-AUTH-1 decision | New key | Sets `deleted_at`, writes audit |
| GET | `/tracking-email-settings` | Existing `notification_settings.manage`. SUPER_ADMIN and ADMIN. CS and DOC have no grant | None | Implemented. CS and DOC receive HTTP 403 and the UI sentence “You cannot manage notification settings.” |
| PATCH | `/tracking-email-settings` | Existing `notification_settings.manage`. SUPER_ADMIN and ADMIN. CS and DOC have no grant | `tracking_email_settings_update` | Implemented. Does not add a CS or DOC grant. No email provider is approved |
| GET | `/containers/:id/history` | Explicit `tracking.view` at view for ADMIN, CS, and DOC, every destination. SUPER_ADMIN uses the Super Admin Override and needs no grant row. Not `booking.view`. Role-to-role inheritance does not apply. The `tracking.view` grant is seeded. This change-history route is not registered | None | Change history. Not implemented |

**Validation.** Container numbers are non-blank after TD-11. UUIDs are parsed the way freight routes parse them. Unknown JSON keys are rejected (`.strict()`), matching `freight-bookings.controller.ts`.

**Errors.** 400 invalid. 401 unauthenticated. 403 forbidden. 404 missing booking, container, or document. 409 version, claim conflict, cancelled booking, idempotency mismatch, idempotency in progress.

---

## N. Migration and backfill strategy

**Do not edit** existing migration files. **Do not drop** `idempotency_records_append_only`, `doc_task_manage_reconciliation`, or existing history triggers. Comments in `schema.prisma` already warn that Prisma cannot see several of those objects.

**Repository fact.** `20261210140000_tracking_event_create` and `20261210150000_manual_tracking_event` already exist. `20261211100000_tracking_view` and `20261211110000_tracking_current_update` exist in the working tree and were applied to `act_test` only. Do not recreate `containers`, `container_tracking_states`, `tracking_events`, `tracking_change_history`, `security_audit_events`, or `idempotency_records`. Do not edit those historical migrations. The next migration for section T is specified in section T.5. It does not create DOC-assignment tables or tracking-document tables. The diagram below is the older conceptual order. Where it disagrees with section T.5, section T.5 is the migration order.

**Order:**

```mermaid
flowchart TD
  P[Insert doc_assignment.manage for SUPER_ADMIN and ADMIN only]
  F[Nullable columns on freight_bookings]
  C[containers and partial unique index]
  S[container_tracking_states]
  H[Append-only histories]
  B[bulk_approval_receipts]
  J[worker_jobs]
  P --> F --> C --> S --> H
  B --> J
```

1. Permission insert only. No update of the 162 rows.
2. Nullable `destination_id`, `doc_responsible_user_id`, `manual_override` default false.
3. `containers` plus partial unique index and normalize check.
4. `container_tracking_states`.
5. Event, proposal, version, round, and decision tables with the TD-12 and TD-13 keys in section B.4: proposals are not unique on the original event; decisions are unique on the round; versions are append-only. `tracking_status` check allows null or the 11 approved container statuses. `processing_status` check is the five TD-16 event processing statuses. `proposal_status` check is the four TD-16 proposal statuses.
6. Append-only history and document tables.
7. `destination_doc_users`, pending tables.
8. `bulk_approval_receipts` and `bulk_approval_results`. `SELECT` and `INSERT` for `act_runtime`. No table `UPDATE` and no direct `DELETE`. `mark_bulk_receipt_complete()` sets completion once. `delete_expired_bulk_receipts()` deletes only a receipt whose `expires_at` is past and whose jobs are not leased: results, then jobs, then the receipt. No privilege change on `idempotency_records`.
9. `worker_jobs`.
10. Extend `idempotency_records_operation_check` with the new operation names. Do not replace the append-only trigger.

**Backfill.** None for container numbers, destinations, primaries, or events. Existing drafts remain valid without a container and without a destination. TD-04 is enforced in the create command for new drafts only. A current client that omits `containers`, or sends an empty array, receives 400 `Invalid request`. Those existing draft rows are not given container numbers by a migration.

**Rollback.** Forward-fix with a new migration. Do not delete `idempotency_records`. Dropping new tables is possible only while no approved history must be kept. Once assignment history or tracking history exists, rollback is a restore from backup, not a drop. Production backup ownership is still requirements open question 11. That question is unchanged.

**Deploy.** Apply migration before the API that writes the new columns. Old API servers ignore unknown columns. A new API server must not start claim logic until the partial index exists.

---

## O. Testing strategy

**Repository fact.** API tests use Vitest and Supertest against PostgreSQL. Playwright is not part of the current API suite (phase-1 technical design). New tests follow that suite. Browser coverage is not required to invent a Playwright harness in the design phase.

| Area | Cases |
|---|---|
| Normalize | Leading and trailing U+0020 removed, remaining U+0020 removed, then uppercased. A tab is not removed. Blank rejected. Original preserved |
| Claims | Two concurrent creates, one 201 and one 409, loser has no booking row. Cancel releases and a new draft may claim the number. Cancelled row cannot completion-restore and cannot complete a container. Completing the last container sets tracking status Completed and `completed_at` together, then releases claims. One incomplete container leaves every claim held |
| Rollback | Unique violation mid-create leaves zero containers. Version mismatch writes zero history rows and zero idempotency rows |
| Delay | `eta + 24 hours` boundary, one millisecond before and after. Arrived and Completed are not delayed. ETA null clears delay and writes an ETA Change Notification. Clearing delay does not write a Delay Alert. An ETA change that does not meet the 24-hour condition still writes the ETA Change Notification and does not write a Delay Alert. The 5-minute job takes the tracking-state lock. It writes a Delay Alert only when it changes `delay_since` from null. A concurrent manual update that already set `delay_since` leaves no second Delay Alert |
| Booking ETA | All null is Unknown. Mixed is Incomplete with max of present ETAs. All present is the max. No column on `freight_bookings` |
| Approval | A non-manual event does not change state before approval. One final decision per round. Two concurrent round inserts for one version take the booking lock, then the version lock. Under READ COMMITTED the second insert’s later statement sees the committed open round and fails. A rollback of the first insert lets the waiter insert the one open round. A second decision for that round is rejected. A later approval of an older event replaces current data and is flagged retroactive. An earlier approval timestamp does not replace a later one. The comparison reads `approval_decisions.created_at` through `current_decision_id`. Historical-only approval on a cancelled booking stores the decision and does not change ETA, status, or `current_decision_id`. Reject writes the decision and no state change. No-op approval writes no field history and no notification |
| Manual | Reason required. Container status outside the 11 is rejected. Setting Completed also sets `completed_at`. An event processing status outside the five TD-16 values is rejected. A proposal status outside the four TD-16 values is rejected. Needs Review without a reason is rejected and writes no review history. Other changed fields share one `transaction_id` and one combined notification. An ETA change in that command is a separate ETA Change Notification, and a delay transition is a separate Delay Alert. The recipient assertion uses `tracking.view`. It does not use `booking.view`, `tracking.current.update`, or `tracking.approval.manage`. A correction without a reason is rejected and writes no history and no security-audit row. A successful correction writes both. No-op sends none. Cancelled booking rejects the current-data write and still accepts an event through the historical path |
| Bulk | Three proposals, middle one conflicts, results success, failed, success. The request stays incomplete, and the receipt is not deleted, while one proposal has no result. A transient abort writes no result. The same key and fingerprint returns that receipt. A different fingerprint returns 409. Replaying the successful proposal returns success and does not write a second decision. A second worker whose lease is older inserts nothing. A crash after commit still returns success. A proposal already approved by another actor is skipped. Completion sets `expires_at` to 24 hours after `completed_at`. Cleanup then deletes results, jobs, and the receipt, and does not delete `idempotency_records`. DOC bulk assignment does not write that receipt |
| DOC | Override keeps old primary on destination change. No eligible DOC leaves pending open, does not clear an existing primary, and notifies Admin only for that situation. Same DOC writes pending decision history and no assignment history. Inactive DOC unassigns Active bookings only and sends no unassigned notification. Pending close on cancel sends no reassignment notification. CS call to assign is 403 |
| Permissions | DOC `booking.update` remains 403. `PATCH /containers/:id/tracking` requires `tracking.current.update`. `booking.update`, `tracking.view`, and `tracking.approval.manage` alone each return 403 on that route. Once the grant is seeded, ADMIN, CS, and DOC may edit current tracking data for every destination, including a DOC who is not responsible for that destination. The command does not read destination assignment. `tracking_event.create` is `manage` for SUPER_ADMIN, ADMIN, CS, and DOC. `TrackingEventCreateGuard` accepts only that key at manage. `POST /api/v1/tracking-events` creates a manual event with `processing_status` Received and operation `tracking_event_create`. Unseeded `doc_assignment.manage` cells stay absent. The `tracking.view`, `tracking.current.update`, and `tracking.approval.manage` grants are seeded for ADMIN, CS, and DOC. Approve and reject require `tracking.approval.manage`. ADMIN, CS, and DOC may approve every destination, including a DOC who is not responsible for that destination. SUPER_ADMIN may view, correct, and approve through the Super Admin Override without a grant row. Role-to-role inheritance is not used. ADMIN, CS, and DOC use the explicit `tracking.view` grant for reads and recipients. `tracking.view` alone returns 403 on correction and approval for those three roles |
| Worker | Expired lease can be claimed. Unexpired lease is skipped. Lost token does not apply a second event. The configured `transaction_timeout` deadline is strictly before `locked_until`. The test does not assert that the PostgreSQL timeout signal arrives before that lease deadline. If the signal terminates the transaction, the transaction rolls back and no decision or business result is written. A bulk reclaim reads the stored result before it touches the proposal. A failed delivery row is not followed by another mailer call. A crash after the mailer accepts a message and before the delivery insert can send again. A 30-day cleanup deletes delivery rows before notification rows and leaves approval decisions |
| Documents | The test does not invent the eight names. `other` without a label is 400. A download reference without `booking.view` is rejected |

---

## P. Implementation roadmap

The approved manual-event create path, Package A Tracking Overview reads, Package B current tracking correction, and the section T manual workflow are implemented. Section T covers validation, proposals, single and bulk approval, delay, and notifications. Section U keeps Carrier API and Email Intelligence outside it. Tracking documents and DOC assignment stay outside it. Open decisions block only the area that names them.

| Milestone | Scope | Depends on | Database | API | Web | Acceptance |
|---|---|---|---|---|---|---|
| 0 | This review | None | None | None | None | Status remains Technical Design Final. Manual `POST /api/v1/tracking-events`, Package A Tracking Overview reads, Package B `PATCH /api/v1/containers/:id/tracking`, and Section T are implemented and verified on `act_test`. See T.13. Section U is an External Dependency. Tracking documents and DOC assignment remain outside section T |
| 1 | Extensions, containers, claims, cancel release, completion restore | Design approval. Not OD-INT | Sections B.1, B.2, partial index | Create body, complete, restore | Container fields on freight create | Tests in section C green. Earlier grants stay unchanged. The four `tracking_event.create` rows are already present. Milestone 1 does not insert permissions. Milestone 4 may add only the two assignment rows |
| 2 | Tracking state, the 11 statuses, derived ETA, delay formula, manual update | Milestone 1. `tracking.view` and `tracking.current.update` are seeded for ADMIN, CS, and DOC only. GET tracking reads and the correction PATCH are implemented. SUPER_ADMIN has no grant row. The Super Admin Override authorizes that role. Role-to-role inheritance is not used. The correction key is not `booking.update` and is not `tracking.approval.manage`. Decision 7 is implemented. A real correction writes `delay_since` and the three notification situations. A rising edge writes one Delay Alert. A falling edge clears `delay_since` and writes no Delay Alert | B.3, B.5, status check | PATCH tracking, GET tracking | Detail panel has no correction control | Formula boundaries. No freight status enum change. ADMIN, CS, and DOC follow closed OD-AUTH-1 for every destination. Destination responsibility is not a filter. A correction stores the reason, field history, and one security-audit row. A change into or out of `Completed` is rejected |
| 3 | Events, proposals, immutable versions, one final decision per round | Milestone 2. Manual `POST /api/v1/tracking-events` is implemented with initial status Received and operation `tracking_event_create`. Decision 2, approve, and reject are implemented. `tracking.approval.manage` is seeded. Conflict, out-of-order, and supersede stay Open Decisions. OD-INT-1 remains open before external ingestion | B.4 | Timeline. Inserting a tracking event from every source, including manual, follows Section D and does not update current tracking data. Manual event ingestion is not the Section E current-data command. Approve is not wired to `booking.update` | Proposal review timeline. Package A already shows the stored event timeline on `/tracking/[id]` | Inserting a tracking event from every source, including manual, does not update current tracking data. SUPER_ADMIN, ADMIN, CS, and DOC have explicit `manage` grants on `tracking_event.create`. The manual create route is registered. External ingestion stays off until OD-INT-1. `PATCH /containers/:id/tracking` remains the separate Section E command. Approve routes are registered. ADMIN, CS, and DOC may approve every destination, and destination responsibility is not a filter. Cancelled booking approval is historical only. Two concurrent round inserts leave one open round |
| 4 | DOC assignment and the seven notifications | Milestone 1 | B.7, B.8, B.11 | Assign, pending decide, destination doc users | Assignment controls for Admin and Super Admin | Recipient matrix tests. CS 403 on assign |
| 5 | Tracking bulk receipts and the worker | Milestone 3. DOC assignment bulk does not use this receipt | B.9, B.10 | Implemented. Tracking bulk uses the approver role policy | None required for the worker | Implemented. Lease token fencing. The receipt remains until completion, then 24 hours. Cleanup deletes only an expired completed receipt whose jobs are not leased |
| 6 | 5-minute reconciliation | Milestone 2 and 5 | Job row only | None | None | Implemented. A rising edge notifies once. A falling edge clears `delay_since` and does not notify. An existing `delay_since` does not notify again |
| 7 | Documents | SV-DOC-1 for the eight names. Milestone 1 for the parent booking | B.12 | Document routes | Upload | Other requires a label. Names are not invented |
| 8 | Email delivery and 30-day history | Milestone 2 for the situations that notify | Email table and retention job | Implemented settings patch. No email provider is approved | Implemented settings for Super Admin and Admin. CS and DOC cannot manage them | Implemented. In-app is written when email is off. A failed email is stored and is not retried. Approval rows remain after 30 days |
| 9 | Carrier poll and inbound mail | OD-INT-1, OD-INT-2 | No credential columns until then | None | None | Jobs remain absent |

**Risks.** A Prisma migrate that does not include the SQL-only triggers can drop append-only protection. Partial unique indexes must be written in SQL. Extending the idempotency check constraint must not rebuild `idempotency_records`. Derived booking ETA must not be cached on the booking row.

---

## Q. Inconsistency and open-decision register

Canvas §1 says TD-12, TD-13, TD-16, TD-17, and TD-18 through TD-21 stay as previously approved. It does not quote every sentence. Those quotations are not in the repository. This reconciliation restores them as closed business rules and does not invent BRR quotations. TD-17 current-data order is specified in section D. It is not an open decision.

### Closed in this reconciliation

These are not open business decisions.

| Former ID | Closed rule | Trace |
|---|---|---|
| OD-DEST-1 | A new draft does not require Destination. TD-04 requires customer, vessel/voyage, and at least one container. `destination_id` stays nullable | Approved TD-04. Canvas §1. Canvas §9 lists the topic, and the text in that row is this closed rule |
| OD-CARD-1 | One proposal references one original event. One event can have many proposals. Versions are immutable. A decision references that version. One round belongs to one version. Each round has one final decision | Approved TD-12 and TD-13. Canvas §1 and §3. Section B.4 |
| OD-CARD-2 | After cancellation, events are stored, history is kept, status does not change, and a historical-only approval does not update current tracking data | Approved with TD-16 and TD-17. Canvas §1. Section D |
| OD-NTF-1 | Users who hold `tracking.view` receive ETA Change Notification and Delay Alert. They do not need `tracking.current.update` or `tracking.approval.manage`. Recipient eligibility is separate from edit and approval. In-app is always on. Email follows global settings. Every container ETA change is an ETA Change Notification and is not gated by the 24-hour threshold. Delay Alert is a separate event: 24 hours, excluding `Arrived` and `Completed`. One approval that changes ETA and also changes the delay condition writes both notifications. Other fields in one manual transaction still share one combined notification, and that notification uses `tracking.view` and does not absorb the ETA or delay events. A no-op sends none | Approved with TD-18 and canvas §6. Recipient key named in this reconciliation. Sections B.11, E, H, I, and K. The seven DOC rows stay as written in canvas §6 and are not widened. The explicit `view` grants are the closed OD-AUTH-5 decision |
| OD-NTF-2 | The Tracking View Permission key is `tracking.view`. It is read-only. It covers Tracking Overview, container tracking status, ETA, and the tracking event timeline. It is also the notification recipient key. It is not `booking.view` | Closed by this reconciliation. The key is named and is seeded for ADMIN, CS, and DOC. Notification delivery is implemented on `act_test`. The explicit grants are the closed OD-AUTH-5 decision |
| OD-AUTH-5 | `tracking.view` has an explicit `view` grant for ADMIN, CS, and DOC. SUPER_ADMIN does not need that row. The scope is every destination. It authorizes Tracking Overview, container tracking status, ETA, and the tracking event timeline, and it selects recipients for ETA Change Notification and Delay Alert. For ADMIN, CS, and DOC it does not authorize correction or approval. Role-to-role inheritance does not apply. The ADMIN, CS, and DOC `view` grants are seeded. SUPER_ADMIN has no row | Approved explicit grants, amended by the Super Admin Override. Sections H, I, K, M, and R. Migration `20261211100000_tracking_view`. Notification delivery is implemented on `act_test`. See T.13 |
| OD-AUTH-6 | SUPER_ADMIN has full system authority through a Super Admin Override at the authorization layer. The override takes precedence over every grant and denial, including a stored SUPER_ADMIN `deny`. `destination_history.export` is allowed for SUPER_ADMIN by the override. ADMIN, CS, and DOC remain denied on that key. The override covers every current and future permission, in every module and every destination, without an explicit grant and without role-to-role inheritance. It covers `tracking.view`, `tracking.current.update`, and `tracking.approval.manage`. Authentication, business validation, data integrity, mandatory reasons, approval requirements, and audit logging still apply. SUPER_ADMIN must be an active authenticated user. Phase A–C is committed on `main` as `b1ab5d0`. It is not pushed or deployed, and it is not production-verified. `effectivePermission` reports the stored effect. `permits()` applies the override at check time. `GET /api/v1/permissions` and the session map still report stored effects, including the SUPER_ADMIN `deny` on `destination_history.export`. Package A read routes are implemented. Phase D tracking notification recipients are implemented on `act_test` and are not production-verified | Approved policy. Existing guards and the frontend helper are committed on `main` as `b1ab5d0`. Sections H, Q, R, and S |
| OD-MAIL-1 | A failed tracking email is not retried | Approved. Canvas §6 does not quote the sentence. Section B.11 and K |
| OD-RET-1 | In-app history 30 days. Email history 30 days. Carrier sync history 30 days. Approval history and the audit log are permanent | Approved. Canvas §6 does not quote the periods. Section B.11 and J |
| OD-STAT-1 | The 11 container tracking statuses in section I. `In Transit` and `Completed` are not freight statuses | Approved. Canvas §3 names Arrived and Completed as tracking statuses. Section I |
| OD-AUTH-3 | Tracking approval roles are ADMIN, CS, and DOC for every destination at effect `manage`. Resource is `tracking.approval` and action is `manage`. DOC is not limited to a responsible destination. The key is not `tracking.view` or `tracking.current.update` and does not change `booking.update`. SUPER_ADMIN is authorized by the Super Admin Override without a grant row. Grants are seeded for ADMIN, CS, and DOC by `20261211120000_tracking_consolidated` | Approved business role policy. Implemented. See T.13. Destination scope approved 10 December 2026. Mapping approved in this reconciliation. SUPER_ADMIN authority is OD-AUTH-6. Sections B.7, D, F.2, H, and M |
| OD-AUTH-1 | ADMIN, CS, and DOC may edit current tracking data through `PATCH /containers/:id/tracking` for every destination with `tracking.current.update` at effect `manage`. Resource is `tracking` and action is `current.update`. DOC is not limited to a responsible destination. The key is not `booking.update` and does not change that key. A correction requires a reason, writes append-only field history, and writes one security-audit row. This does not authorize manual event creation, proposal approval, container completion, completion restore, leaving Completed, document upload, or document soft-delete | Project Owner decision, 2026-12-10, seeded 11 December 2026. Sections B.7, E, F.3, H, and M. Migration `20261211110000_tracking_current_update` |
| OD-AUTH-4 | SUPER_ADMIN, ADMIN, CS, and DOC may create Manual Tracking Events through `POST /tracking-events` with `source = manual`. No additional conditions. Decision date 2026-12-10. This decision applies only to that creation. It does not update current tracking data and does not authorize any other operation. The business decision itself does not name the permission key. The later permission approval on 2026-12-10 selected `tracking_event.create` and four explicit `manage` grants | Project Owner decision, 2026-12-10. Sections D, H, and M. The implemented permission mapping is TD-IMPL-MANUAL-EVENT |
| CT-11DEC | Eight consolidated decisions: correction-versus-approval precedence, proposal creation after successful validation, approve and reject contracts, proposal-version snapshot, Completed and claims excluded, approval history reason, Package B delay and notification extension, and no-op approval. Specification approved 11 December 2026. Implementation is authorized and done on `act_test` | Project Owner, 11 December 2026. Section T. Verified. See T.13. The correction command writes `delay_since` and the three notifications. Production `act` was not modified |

### Technical items that are not open business decisions

| ID | Topic | Classification |
|---|---|---|
| TD-IMPL-APPROVAL | Key `tracking.approval.manage`, resource `tracking.approval`, action `manage`, effect `manage` for ADMIN, CS, and DOC. Grant rows are seeded by `20261211120000_tracking_consolidated`. The guard checks manage, does not use `PermissionGuard`’s key by accident for a view route, does not use `booking.update`, `tracking.view`, or `tracking.current.update`, and does not filter by destination assignment. SUPER_ADMIN is authorized by the Super Admin Override without a grant row. The guard does not copy another role’s grant | Implemented. See T.13. The role scope for ADMIN, CS, and DOC is the closed OD-AUTH-3 decision. SUPER_ADMIN is OD-AUTH-6 |
| TD-IMPL-DOC-CURRENT | Key `tracking.current.update`, resource `tracking`, action `current.update`, effect `manage` for ADMIN, CS, and DOC on every destination. `booking.update` is not the mapping. The guard checks manage and does not filter by destination assignment. `PATCH /api/v1/containers/:id/tracking` is registered. The command writes field history and one security-audit row. A real field change writes `delay_since` and the Section T.7 notifications. It does not change `Completed` | Implemented and verified on `act_test`, 11 December 2026. Not applied to production `act`. The destination scope is the closed OD-AUTH-1 decision |
| TD-IMPL-MANUAL-EVENT | Implemented on 2026-12-10. Key `tracking_event.create`. Explicit `manage` grants for SUPER_ADMIN, ADMIN, CS, and DOC. Guard `TrackingEventCreateGuard`. Initial status Received. Operation `tracking_event_create` on the permanent idempotency ledger. `booking.update` is not the mapping. `effectivePermission` returns the stored cell and does not inherit. `TrackingEventCreateGuard` calls `permits()`. The insert does not update current tracking data | Implemented manual-event create. Decision 2 processing is implemented. Conflict, out-of-order, and supersede remain Open Decisions |
| TD-IMPL-EVENT-LIFECYCLE | Validation job `tracking_event_validate`, corrected-proposal command, reprocess route, and the successful-validation transition from Received. No new TD-16 status. The worker starts only when `TRACKING_WORKER=1`. Carrier and email intake stay off. Conflict, out-of-order, and supersede remain Open Decisions | Implemented for validation, corrected proposal, and reprocess. See T.13. The status names are approved TD-16 |
| TD-IMPL-TRACKING-NOTIFY | The recipient query uses the explicit `tracking.view` grant for ADMIN, CS, and DOC, and the Super Admin Override for SUPER_ADMIN. It does not wait for a SUPER_ADMIN grant row. `booking.view`, `tracking.current.update`, and `tracking.approval.manage` are not that mapping for the other roles. Role-to-role inheritance is not used. No grant is changed by this document | Implemented on `act_test`. See T.13. The eligibility rule is the closed OD-NTF-1 decision. The key name is the closed OD-NTF-2 decision. ADMIN, CS, and DOC grants are OD-AUTH-5. SUPER_ADMIN is OD-AUTH-6 |
| TD-IMPL-OVERRIDE | One authorization-layer check, `permits()`, for an active authenticated SUPER_ADMIN. It takes precedence over grant and deny rows, including `destination_history.export`. It does not insert a grant and does not inherit from another role. Existing guards and the frontend helper call it. The session map and `GET /api/v1/permissions` still report stored effects. Business validation, reasons, approval history, and audit logging stay outside it | Committed on `main` as `b1ab5d0`. Not pushed, deployed, or production-verified. Tracking notification recipients are implemented on `act_test`. The policy is the closed OD-AUTH-6 decision |
| TQ-BULK-DOC | Idempotency and partial-success reporting for DOC bulk assignment are unspecified. TD-22’s 24-hour receipt is not applied. The waiting HTTP loop in section G is a technical placeholder | Technical design question |
| SV-NTF-2 | Canvas §6 event examples are not confirmed as a complete catalog. No extra event is added | Source verification |
| SV-DOC-1 | The eight tracking document category names are not in the canvas or the repository. `other` is the only hard-coded category | Source verification |

### Open business decisions

| ID | Topic | Source | What remains unresolved | Impact | Can design proceed | Owner |
|---|---|---|---|---|---|---|
| OD-AUTH-2 | CS and DOC cells for `doc_assignment.manage` | Canvas §5 and §9 | Confirmed grants are Super Admin and Admin only. Other cells are not seeded. This row is assignment only. It does not limit tracking approval or current tracking data | Those roles receive 403 on assignment. Tracking approval stays the closed OD-AUTH-3 scope. Current tracking data stays the closed OD-AUTH-1 scope | Yes | Project owner |
| OD-INT-1 | Carrier API provider and credentials | Canvas §7 and §9. Requirements open question 14 | No provider | Poll job is not created. No secret columns. Carrier sync retention still applies once rows exist | Yes for manual tracking | Project owner |
| OD-INT-2 | Mailbox access | Canvas §7 and §9 | No mailbox | Inbound job is not created | Yes for manual tracking | Project owner |
| OD-NONE-1 | Existing primary when no eligible DOC exists | Canvas §4: pending stays open and no primary is chosen | The sentence does not say to clear a primary already stored | This draft does not null `doc_responsible_user_id` in that case | Yes, without a clear | Project owner if the old primary must be cleared |

---

## R. Source traceability

| Design point | Kind | Source |
|---|---|---|
| Tracking parent, ActualBooking excluded | Approved | Canvas §1 |
| TD-04 container minimum, destination not required | Approved. OD-DEST-1 closed | Canvas §1. Canvas §9 states the same rule |
| TD-11 normalize, keep original | Approved | Canvas §2 |
| Claim operations and completion restore | Approved | Canvas §2 |
| FB-03 no reopen | Approved | Canvas §1 and §2. Also `docs/requirements/customer-uat-business-decisions-2026-12-06.md` |
| Derived booking ETA, max, Incomplete, Unknown | Approved | Canvas §3 |
| Delay formula and 5-minute pass | Approved | Canvas §1 TD-23 and §3 |
| Eleven tracking statuses | Approved. OD-STAT-1 closed. BRR text is not in the repository | Canvas §3 for Arrived and Completed. Section I for the full list restored by this reconciliation |
| TD-12 and TD-13 cardinality | Approved. OD-CARD-1 closed. BRR text is not in the repository | Canvas §1 and §3. Section B.4 |
| Historical-only approval after cancellation | Approved. OD-CARD-2 closed. BRR text is not in the repository | Canvas §1 TD-16 and TD-17. Section D |
| Current data follows the latest approval timestamp. An older event approved later is applied and flagged retroactive | Approved TD-17. Not an open decision | Section D |
| Tracking recipients are ADMIN, CS, and DOC through an explicit `tracking.view` grant, and SUPER_ADMIN through the Super Admin Override. They receive ETA Change Notification and Delay Alert without needing `tracking.current.update` or `tracking.approval.manage`. In-app is always on. Email follows global settings | Approved. OD-NTF-1, OD-NTF-2, OD-AUTH-5, and OD-AUTH-6 are closed. Not mapped to `booking.view`. `tracking.view` is seeded for ADMIN, CS, and DOC and is in the permission matrix. SUPER_ADMIN has no grant row. The notification events are implemented on `act_test` | Sections B.11, H, I, K, and T.13. Recipient delivery is TD-IMPL-TRACKING-NOTIFY |
| Super Admin Override takes precedence over every grant and denial, including the stored SUPER_ADMIN `deny` on `destination_history.export`. ADMIN, CS, and DOC remain denied on that key. No Super Admin grant row is added. Inheritance is not the mechanism | Committed on `main` as `b1ab5d0`. Not pushed, deployed, or production-verified | OD-AUTH-6. Binding rule 2. `permits()` applies the override. The stored SUPER_ADMIN `deny` on `destination_history.export` remains |
| TD-16 event processing status and proposal status | Approved. Separate from the 11 container statuses. SV-PROC is closed | Section B.4 and D. Canvas §1 keeps TD-16 as previously approved. The BRR file is not in the repository |
| Successful validation, the validation job, and reprocess | Implemented. Not a new TD-16 status | Section B.4.1 and T.13. TD-IMPL-EVENT-LIFECYCLE |
| Conflict and out-of-order tests, and the supersede command | Open Decision. Not a new status and not an approved business rule. Not implemented | Section B.4.1 and T.2 |
| No retry of a failed tracking email | Approved. OD-MAIL-1 closed. Canvas §6 does not quote it | Section B.11 and K |
| 30-day notification and carrier-sync history. Permanent approval and audit history | Approved. OD-RET-1 closed. Canvas §6 does not quote the periods | Section B.11 and J |
| Tracking approval roles ADMIN, CS, and DOC for every destination. DOC approval is not limited by destination responsibility. The key is `tracking.approval.manage`. SUPER_ADMIN is authorized by the Super Admin Override without a grant row | Approved business rule. OD-AUTH-3 closed as a role policy. SUPER_ADMIN authority is OD-AUTH-6. Destination scope approved 10 December 2026. Not `doc_assignment.manage`. The grant is seeded | Sections B.7, D, F.2, H, M, and T.13. Seeding is TD-IMPL-APPROVAL |
| ADMIN, CS, and DOC may edit current tracking data for every destination with `tracking.current.update`. SUPER_ADMIN may do the same through the Super Admin Override without a grant row. The key is not `booking.update` and is not `tracking.approval.manage`. A correction stores a reason, field history, and one security-audit row. DOC is not limited by destination responsibility | Approved business decision. OD-AUTH-1 closed on 2026-12-10 and seeded 11 December 2026. SUPER_ADMIN authority is OD-AUTH-6. The registry and the matrix include the seeded key | TD-IMPL-DOC-CURRENT. Sections B.7, E, F.3, H, and M |
| Manual Tracking Event Creation authorization | Approved business decision. OD-AUTH-4 closed on 2026-12-10 with no conditions for SUPER_ADMIN, ADMIN, CS, and DOC. The permission mapping is the implemented key `tracking_event.create` with explicit `manage` grants. Initial status is Received. Operation is `tracking_event_create` on the permanent ledger. Request fields are `containerId`, `occurredAt`, and `payload`. The server sets `source = manual` and `received_at`. The insert does not update current tracking data | TD-IMPL-MANUAL-EVENT. Sections D, H, and M. Migrations `20261210140000_tracking_event_create` and `20261210150000_manual_tracking_event` |
| DOC rules and seven notifications | Approved | Canvas §4 and §6 |
| 44 keys and 162 grants through the DOC task migration, plus `tracking_event.create` and four `manage` grants. `doc_assignment.manage` stays limited to Super Admin and Admin and is not seeded | Approved. Earlier grants are unchanged | Canvas §5. Migrations through `20261206200000_doc_task_manage_admin_cs` and `20261210140000_tracking_event_create` |
| CO-04 | Approved | Canvas §1 and §6. Decision file CO-04 |
| Redis login only, lease until `locked_until` | Approved baseline plus repository | Canvas §7. `abuse-redis.ts`, `docker-compose.yml` |
| Idempotency append-only | Approved and repository | Canvas TD-22. `20261206120000_reserve_workflow`, `idempotency.ts` |
| Existing freight cancel and tasks | Repository | `freight-bookings.service.ts`, `freight-booking.rules.ts` |
| Partial unique index and lock order | Baseline technical recommendation | Canvas §2. `freight_bookings_active_booking_number_key` in `20261206210000_freight_booking_foundation` |
| Nullable destination FK, primary DOC, and manual override flag | Baseline technical recommendation | Canvas §3. Schema has no destination on `FreightBooking` or `Voyage` |
| Clear override when an inactive DOC is unassigned | Baseline technical recommendation | Canvas §4 |
| DOC bulk assignment is not the TD-22 receipt | Technical boundary. Idempotency is TQ-BULK-DOC | Canvas §4 and TD-22. Section G |
| Decision version check, null container status before the first write | Technical implementation | Sections B.4 and I |
| Approved registry mapping: `tracking.view` is resource `tracking`, action `view`, effect `view`. `tracking.current.update` is resource `tracking`, action `current.update`, effect `manage`. `tracking.approval.manage` is resource `tracking.approval`, action `manage`, effect `manage`. Explicit grants are ADMIN, CS, and DOC. SUPER_ADMIN uses the override. `view` does not pass a manage check. `manage` passes a view check. `tracking.view` does not use `PermissionGuard` | `tracking.view`, `tracking.current.update`, and `tracking.approval.manage` are seeded and are in the permission matrix. SUPER_ADMIN has no grant row for these keys. These keys do not change `booking.update` | Section H and T.13. `tracking.view` is migration `20261211100000_tracking_view`. Correction seeding is migration `20261211110000_tracking_current_update`. Approval seeding is migration `20261211120000_tracking_consolidated` |
| Correction and approval grants are seeded for ADMIN, CS, and DOC. CS and DOC assignment cells, carrier, mailbox, catalog completeness, eight document names, and clearing a primary when no DOC is eligible stay open | Open Decision or External Dependency for the items that stay open. Correction and approval grants are implemented | Section Q and T.13. Manual-event initial status Received and operation `tracking_event_create` are approved and implemented. The OD-AUTH-1 and OD-AUTH-4 business decisions are closed |

---

## S. Requirement status after this reconciliation

This section classifies the design. It does not turn a Proposed row into an Approved row. Recording a status here does not insert a grant.

| Area | Status | Evidence |
|---|---|---|
| Freight booking parent, draft and cancelled only, container claim on create, claim release on cancel | Implemented | `FreightBooking`, `Container`, migration `20261210150000_manual_tracking_event`, freight create and cancel services |
| Manual tracking event insert at Received | Implemented and verified | `POST /api/v1/tracking-events`, `TrackingEventCreateGuard`, `tracking_event.create`, `apps/api/test/tracking-events.e2e-spec.ts` |
| Permission mapping for `tracking.view` | Implemented Package A. Resource `tracking`, action `view`, effect `view` for ADMIN, CS, and DOC. SUPER_ADMIN has no row | Migration `20261211100000_tracking_view`. `docs/requirements/permission-matrix.md` |
| Permission mapping for `tracking.current.update` | Implemented and verified on `act_test`, 11 December 2026. Resource `tracking`, action `current.update`, effect `manage` for ADMIN, CS, and DOC. SUPER_ADMIN has no row. Not applied to production `act` | Migration `20261211110000_tracking_current_update`. `docs/requirements/permission-matrix.md`. See T.13 |
| Permission mapping for `tracking.approval.manage` | Implemented and verified on `act_test`. Resource `tracking.approval`, action `manage`, effect `manage` for ADMIN, CS, and DOC. SUPER_ADMIN has no row and uses the Super Admin Override. Not applied to production `act` | Migration `20261211120000_tracking_consolidated`, permission `20000000-0000-4000-8000-000000000048`. See T.13 |
| Explicit grants: `manage` for ADMIN, CS, and DOC on the correction key and the approval key. Every destination. No destination filter for DOC | Implemented | OD-AUTH-1 and OD-AUTH-3. See T.13 |
| SUPER_ADMIN full system authority by Super Admin Override. The override takes precedence over every grant and denial, including `destination_history.export`. No per-permission grant. No role-to-role inheritance | Committed on `main` as `b1ab5d0`. Not pushed, deployed, or production-verified | OD-AUTH-6. Binding rule 2. `permits()` allows SUPER_ADMIN before the stored effect. `effectivePermission` no longer inherits. The stored SUPER_ADMIN `deny` on `destination_history.export` remains in the catalog and the session map |
| Central authorization-layer override and frontend check. Session map and permission catalog keep stored effects | Committed on `main` as `b1ab5d0`. Not pushed, deployed, or production-verified | TD-IMPL-OVERRIDE. Existing guards and `apps/web/src/features/shell/navigation.ts` call `permits()`, committed on `main` as `b1ab5d0`. Package A read routes use that check. Tracking notification recipients are implemented on `act_test` |
| ETA Change Notification, Delay Alert, separate events, in-app always, email from global settings, recipients by `tracking.view` | Implemented on `act_test`. Categories remain `eta_change`, `delay_alert`, and `tracking_fields_changed`. A rising edge writes one Delay Alert. A falling edge clears `delay_since` and writes none. No email provider is approved | Sections B.11, I, K, and T.7. See T.13 |
| `PermissionGuard` requires `manage`. `tracking.view` needs a view-level check. `POST /api/v1/tracking-events` uses `tracking_event.create` | Implemented. `tracking.view`, `tracking.current.update`, and `tracking.approval.manage` are implemented and seeded for ADMIN, CS, and DOC. SUPER_ADMIN uses the override | `permission.guard.ts`, `tracking-view.guard.ts`, `tracking-current-update.guard.ts`, `tracking-approval.guard.ts`, `tracking-event-create.guard.ts` |
| Proposal, approval, and tracking notification storage | Implemented on `act_test` | Prisma models and migration `20261211120000_tracking_consolidated`. `TrackingChangeHistory` is implemented |
| Correction reason, append-only field history, and one security-audit row | Implemented and verified on `act_test`, 11 December 2026. Not applied to production `act` | Section E. `tracking_change_history` and `PATCH /api/v1/containers/:id/tracking`. See T.13 |
| Proposal, approval, one final decision, historical-only approval after cancel, retroactive later approval | Implemented on `act_test`. Supersede remains an Open Decision | Sections B.4, D, and T. See T.13 |
| Derived booking ETA | Implemented Package A as a read. Maximum present container ETA. `Incomplete` when some ETAs are missing. `Unknown` when none are present. The all-present case has no extra label. Not stored on the booking | Section B.13. `GET /api/v1/freight-bookings/:id/tracking` and `GET /api/v1/tracking` |
| 24-hour delay formula as a notification or a stored `delay_since` write | Implemented. The overview still returns a read-only `delayed` flag. A write sets or clears `delay_since`. A rising edge sends one Delay Alert. A falling edge does not | Section I and T.7. See T.13 |
| Successful validation creates one Pending proposal and one immutable version. `processing_status` becomes Processed. Current data is unchanged | Implemented. Decision 2, 11 December 2026 | Section T.2. TD-16 statuses are unchanged |
| Conflict test, out-of-order test, and supersede command | Unresolved. Not approved by Decision 2. Not implemented | Section B.4.1 and section T.2. Do not treat these as approved business rules |
| Carrier API and mailbox | External dependency and open decision | OD-INT-1 and OD-INT-2 |
| DOC assignment cells for CS and DOC, and whether an existing primary is cleared when no eligible DOC remains | Open decision | OD-AUTH-2 and OD-NONE-1 |
| Eight tracking document names and the notification catalog completeness | Source verification | SV-DOC-1 and SV-NTF-2 |
| Worker lease, bulk receipt, email no-retry, and 30-day retention | Implemented on `act_test`. No email provider is approved. Redis remains login abuse only | Sections B.9, B.11, J, and T.13 |
| Transshipment leg fields, document storage vendor, and several API paths in section M | Proposed | Those rows stay proposed until a later approval |

---

## T. Consolidated specification, approved 11 December 2026

**Implemented and verified on `act_test`.** The Project Owner approved the eight decisions below on 11 December 2026 and later authorized this implementation. They are one scope. Validation, proposals, approval, bulk approval, delay, and notifications are implemented. Package A and Package B stay implemented. Decision 7 is implemented: a real correction writes `delay_since` and the approved notifications. A rising edge writes one Delay Alert. A falling edge clears `delay_since` and writes none. Production `act` was not modified. This work is not committed, pushed, or deployed. Conflict, out-of-order, and supersede remain Open Decisions. Carrier API and mailbox remain External Dependencies in section U.

Where an earlier sentence in sections B.4.1, D, E, I, M, N, or P disagrees with this section, this section is the specification.

### T.1 Decision 1 — manual correction versus approval

**Approved.** TD-17 still orders approvals by `approval_decisions.created_at`. `tracking_events.occurred_at` does not decide whether a correction or an approval wins. Retroactive semantics are unchanged: `retroactive` is true only when a non-historical decision applies and the event’s `occurred_at` is earlier than the stored `current_event_occurred_at`. A decision that does not apply does not set `retroactive` and does not change that column.

`container_tracking_states.manual_corrected_at` is null until a manual correction changes at least one tracking field. That command sets it to the transaction timestamp after the locks below. A no-op correction does not change it. A later approval does not clear it.

An approval may write ETA, tracking status, location, vessel, or voyage only when `manual_corrected_at` is null, or when `approval_decisions.created_at` is strictly greater than `manual_corrected_at`. An equal timestamp does not overwrite the correction. An earlier timestamp does not overwrite it. The decision row is still stored. `applied` is false. `current_decision_id` stays where it was. Field history and notifications are not written.

Among approvals, a new decision replaces stored current data only when it is allowed by the correction rule and its `created_at` is strictly greater than the `created_at` of the decision named by `current_decision_id`. An equal approval timestamp does not replace the stored decision. When `current_decision_id` is null, there is no stored approval timestamp to compare.

Both commands take this lock order before they read version or timestamps:

1. `freight_bookings` `FOR UPDATE`.
2. That booking’s `containers` `FOR UPDATE ORDER BY id`.
3. That booking’s `container_tracking_states` `FOR UPDATE ORDER BY container_id`.
4. For approval only, `tracking_proposals` `FOR UPDATE`, then the round insert, which locks the proposal version.

After those locks, the command re-reads `containers.version`, `manual_corrected_at`, `current_decision_id`, and the tracking fields. It does not use values read before the lock. A correction that changes fields increments `containers.version` in that same transaction. An approval that changes fields, or that changes `delay_since`, does the same. A stale `containers.version` on a single approval is HTTP 409 `Version conflict`, the transaction rolls back, and no decision and no idempotency receipt are stored. The same mismatch on one bulk item is Failed for that item only.

A waiting transaction sees the committed row after it acquires the lock. It cannot write over the winner with the values it read before the wait.

### T.2 Decision 2 — proposal creation

**Approved cardinality, unchanged.** One proposal references one original event. One event may have many proposals. Versions are immutable. One round belongs to one version. One round has one final decision.

**Approved lifecycle for a manual event.**

| Step | State | What commits |
|---|---|---|
| Intake | `processing_status = Received` | Implemented `POST /api/v1/tracking-events`. No proposal and no current-data write. The same idempotency key and fingerprint return that row and do not enqueue a second validation job |
| Validation | `processing_status = Validating` | Proposed job `tracking_event_validate`. Its worker idempotency key is the event id, so one job exists. A rollback of this step leaves Received |
| Outcome | Processed, Needs Review, or Unmatched | The outcome transaction. A retry that finds the outcome already committed does not insert a second proposal or a second review row |

**Approved success outcome.** Validation accepts the payload when it can store the section T.4 snapshot without reading mutable current tracking fields as the source of that snapshot, the container exists, the vessel and voyage pair matches the Package B rule, and `tracking_status` is null or one of the eleven statuses other than `Completed`. The outcome transaction inserts one `tracking_proposals` row with `proposal_status = Pending`, one `proposal_versions` row, and sets `processing_status` to Processed. It does not insert a round, a decision, or a current-data change.

**Approved Decision 5 outcome.** A snapshot whose tracking status is `Completed` does not become a proposal. The outcome transaction inserts one `tracking_event_review_history` row with reason code `completed_status_out_of_scope` and a non-blank reason, and sets `processing_status` to Needs Review. This reason code is only that case. It does not approve any other Needs Review entry.

**Approved corrected and reprocessed handling.** A corrected-proposal command on an event in Needs Review or Unmatched inserts a new Pending proposal and its first immutable version, and sets `processing_status` to Processed, in one transaction. It does not approve the proposal and does not change the original payload. `POST /tracking-events/:id/reprocess` is allowed only while `processing_status` is Received or Validating and no pending or leased validation job exists for that event. It enqueues one `tracking_event_validate` job. Operation name `tracking_event_reprocess` on the permanent ledger. It does not change the payload or the current state. Permission is `tracking_event.create` at manage.

**Unresolved. Not approved by Decision 2.** The conflict test, the out-of-order test, and the supersede command in section B.4.1 stay proposed. The validator specified here does not apply them. An implementation must not add them until a later decision approves them. A second proposal for the same event is allowed by the cardinality rule. This section does not define a command that marks an older proposal Superseded.

### T.3 Decision 3 — approve and reject contracts

Both routes require a bearer access token and header `Idempotency-Key` of 1 to 255 characters after trim. Missing authentication is HTTP 401 `Unauthorized`. The guard is a dedicated check of `tracking.approval.manage` at manage. `tracking.view`, `tracking.current.update`, and `booking.update` do not pass it. Missing permission is HTTP 403 `Forbidden`. Unknown JSON fields are rejected with HTTP 400 `Invalid request`. The permanent ledger operations are `tracking_proposal_approve` and `tracking_proposal_reject`. The resource id is the proposal id. The same key and the same fingerprint return the stored response and do not insert another decision. A different fingerprint is HTTP 409 `Idempotency key was reused with a different request`. A business conflict rolls back and stores no receipt. A transient abort stores no receipt.

**Approve.** `POST /api/v1/tracking-proposals/:id/approve`

```json
{
  "proposalVersionId": "uuid",
  "version": 1,
  "reason": "Apply the carrier ETA"
}
```

`proposalVersionId` is required and must belong to `:id`. `version` is required and is `containers.version`. `reason` is required, trimmed, and must not be blank. There is no maximum length in this decision.

**Round resolution.** Load that version under the section T.1 locks. If it does not belong to the proposal, the response is 400 `Invalid request`. If that version has more than one open round, the response is 409 `Round is ambiguous` and no decision is written. If it has one open round, that round is the target and it must reference this version. If it has a closed round and no open round, the response is 409 `Round is closed`. The command does not open another round on that version. If it has no round, this transaction inserts one round for this version and then the decision. A second decision for the chosen round violates the unique key and rolls back.

**Reject.** `POST /api/v1/tracking-proposals/:id/reject`

```json
{ "reason": "Duplicate of an earlier event" }
```

`reason` is required, trimmed, and must not be blank. Reject does not send `containers.version` and does not increment it. If the proposal has exactly one version, and that version has one open round or no round, that version is the target. The no-round case inserts one round and then the rejection. If the proposal has more than one version, or more than one round is open, the response is 409 `Round is ambiguous`. If the only version’s round is closed, the response is 409 `Round is closed`. The command does not guess.

A missing proposal or a missing version is HTTP 404. The message is `Proposal not found` or `Proposal version not found`.

**Approve response.** HTTP 200.

```json
{
  "noOp": false,
  "applied": true,
  "historicalOnly": false,
  "retroactive": false,
  "blockedByCorrection": false,
  "decisionId": "uuid",
  "proposalId": "uuid",
  "proposalVersionId": "uuid",
  "containerId": "uuid",
  "version": 2,
  "currentDecisionId": "uuid"
}
```

`noOp` is true only for Decision 8. `applied` is true when this decision becomes `current_decision_id`. `blockedByCorrection` is true when `manual_corrected_at` blocks the apply. `version` is `containers.version` after the transaction. A cancelled booking returns 200 with `historicalOnly: true` and `applied: false`. It is not HTTP 409.

**Reject response.** HTTP 200.

```json
{
  "applied": false,
  "decisionId": "uuid",
  "proposalId": "uuid",
  "proposalVersionId": "uuid",
  "containerId": "uuid"
}
```

**Transaction.** One transaction holds the locks, inserts the round when required, inserts the decision, and then either applies section T.1 or leaves current data unchanged. Proposal status becomes Approved or Rejected in that same transaction. Commit includes the idempotency receipt. Rollback removes the decision, any new round, any history, any notification rows, and the receipt.

### T.4 Decision 4 — proposal version snapshot

`proposal_versions` is append-only. A trigger rejects UPDATE, DELETE, and TRUNCATE. The apply reads this row and does not read `tracking_events.payload` or the mutable tracking state as the source of the new values.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | uuid | no | Primary key |
| `tracking_proposal_id` | uuid | no | FK `tracking_proposals.id` RESTRICT |
| `eta` | timestamptz | yes | Snapshot. Null clears ETA on an apply that is allowed to write |
| `tracking_status` | text | yes | Null or one of the eleven statuses except `Completed`. A check constraint rejects `Completed` and any other value |
| `location_text` | text | yes | Snapshot. Not trimmed |
| `vessel_id` | uuid | yes | FK `vessels.id` RESTRICT. Stored from the voyage when only the voyage is supplied |
| `voyage_id` | uuid | yes | FK `voyages.id` RESTRICT. The voyage’s vessel must equal `vessel_id` |
| `created_at` | timestamptz | no | Insert time |
| `actor_user_id` | uuid | no | FK `users.id` RESTRICT |

The pair is validated in the insert command. A mismatch is a failed validation, not a stored version. After insert, the row is the snapshot even if the voyage’s vessel later changes on the master.

### T.5 Decision 5 and Decision 6 — Completed, claims, and history reason

**Approved Decision 5.** Approval and manual correction must not set or clear tracking status `Completed`. Neither writes `completed_at` or `claim_released_at`. Neither releases or reacquires claims. The Package B restriction stays. Completion and restoration remain outside this scope and stay on `booking.update`. They are not implemented by section T.

**Approved Decision 6.** An approval that changes at least one tracking field requires the non-blank approve reason and stores that trimmed reason on every `tracking_change_history` row for that apply. `tracking_event_id` is the original event. Reject inserts no field-history row. The existing check `char_length(btrim(reason)) > 0` and the append-only triggers stay. This specification does not drop or weaken them.

`approval_decisions` stores `applied` boolean not null, `historical_only` boolean not null, `retroactive` boolean not null, `reason` text not null with the same non-blank check, `actor_user_id`, and `created_at`. The decision row is append-only. `created_at` is the approval timestamp used by TD-17 and by Decision 1.

One `security_audit_events` row is inserted in the same transaction as every stored approve or reject decision, including a no-op and a decision that does not apply. `action` is `tracking.approval.manage`. `target_type` is `container`. `target_id` is the container id. `actor_user_id` is the authenticated user. That row is the decision audit. It is not a field-change record. A no-op does not add a second audit row and does not write field history.

### T.6 Bulk approval

**Approved TD-22.** One `bulk_approval_receipts` row per request. Unique `(user_id, idempotency_key)`. One `worker_jobs` row of type `bulk_proposal_approval` per proposal, payload `receipt_id` and `proposal_id`. One transaction per proposal after the HTTP request has committed the receipt and the jobs. Results are `success`, `failed`, and `skipped` only. The receipt stays until every item has one result, then `expires_at` is `completed_at` plus 24 hours. Cleanup deletes results, then jobs, then the receipt, and only when `expires_at` is past and no job is leased. It does not delete `idempotency_records`.

`POST /api/v1/tracking-proposals/bulk-approve` returns 202 with the receipt id. The body is `{ "items": [{ "proposalId", "proposalVersionId", "version", "reason" }] }` with at least one item. Each item uses the approve contract. The same header key and fingerprint return that receipt and do not add jobs. A different fingerprint is 409. This receipt is not the DOC-assignment bulk path and does not use TQ-BULK-DOC.

Each item transaction uses section T.1. Success inserts the decision and the result in the same transaction, and that transaction calls `mark_bulk_receipt_complete` when no item remains unfinished. Replay of Success returns the stored result and does not insert a second decision. A lost lease token inserts nothing. A transient abort inserts no result and is not Failed. A stale version, a closed round, or a validation failure is Failed in a later transaction after the proposal transaction has rolled back, and only when that item still has no result row. An item already approved by another actor is Skipped and does not write a second decision. A proposal blocked by `manual_corrected_at` still stores the decision with `applied` false and a Success result, because the decision committed. It does not write current fields.

The claim lease is 60 seconds. `bulk_proposal_approval` does not stop at five claims. The proposal transaction locks the job with `id` and `lease_token` before it applies. Zero rows means the worker no longer owns the lease.

### T.7 Decision 7 — delay and notifications

**Implemented.** A rising edge sets `delay_since` and writes one Delay Alert. A falling edge clears `delay_since` and does not write a Delay Alert. The notification situations remain `eta_change`, `delay_alert`, and `tracking_fields_changed`.

The same rules apply to a manual correction that changes fields, a single approval that applies field changes, a bulk item that applies field changes, and the five-minute job.

The delay formula stays:

```text
delayed = eta is not null
  AND now() >= eta + interval '24 hours'
  AND tracking_status IS DISTINCT FROM 'Arrived'
  AND tracking_status IS DISTINCT FROM 'Completed'
```

`now()` is the transaction timestamp. When the formula becomes true and `delay_since` is null, set `delay_since` and write one Delay Alert. When the formula becomes false, clear `delay_since` and do not write a Delay Alert. When `delay_since` is already set and the formula is still true, the five-minute job may repair the stored timestamp and must not write another Delay Alert. A later rising edge, after `delay_since` has been cleared, writes a new Delay Alert.

An ETA change, including a change to or from null, writes one ETA Change Notification in addition to any Delay Alert. Other changed fields in the same transaction share one combined notification. That combined notification does not include the ETA change or the Delay Alert. A no-op writes none. A decision that does not apply writes none. Rejection, Needs Review, Unmatched, and supersede write none.

The only situation values in this scope are `eta_change`, `delay_alert`, and `tracking_fields_changed`. SV-NTF-2 stays open. This section adds no other catalog entry.

Recipients are active users who hold `tracking.view`, using the explicit grant for ADMIN, CS, and DOC, and the Super Admin Override for SUPER_ADMIN. The query does not require `tracking.current.update` or `tracking.approval.manage`. The browser does not choose recipients.

In-app rows are always inserted in the business transaction. Unique `(transaction_id, situation, recipient_user_id, channel)` prevents a second row for the same delivery. Email rows are inserted in that same transaction only when `tracking_email_settings.email_enabled` is true for that situation. A missing settings row means email is off. The mailer runs in a later job, after the business transaction has committed. `tracking_email_deliveries` is insert-only and unique on the notification id. A stored `sent` or `failed` row is not updated and is not retried. The crash window in section B.11 remains: a death after the mailer accepts and before the delivery insert can send again. This specification does not add a provider idempotency key.

`GET /api/v1/tracking-email-settings` and `PATCH /api/v1/tracking-email-settings` use the existing `notification_settings.manage` grant. That grant is present for SUPER_ADMIN and ADMIN. This specification does not add a CS or DOC grant. The matrix cell for those two roles stays **ยังไม่ระบุ**. The patch operation on the permanent ledger is `tracking_email_settings_update`. The body is `{ "situation", "emailEnabled" }` and `situation` must be one of the three values above.

### T.8 Decision 8 — no-op approval

When the decision is allowed to apply, it is not historical, it is strictly newer than the stored approval timestamp, it is strictly newer than `manual_corrected_at` or that column is null, and every snapshot field equals the locked current field:

- Store the decision with `applied` true and `historical_only` false.
- Set `current_decision_id` to that decision.
- Set `current_event_occurred_at` from the original event.
- Set `retroactive` by the unchanged retroactive rule.
- Set proposal status to Approved.
- Do not insert `tracking_change_history`.
- Do not insert notification rows.
- Do not insert a field-change audit. Insert the one decision audit from section T.5.
- Do not increment `containers.version`.
- Do not change `delay_since`, `manual_corrected_at`, `completed_at`, or `claim_released_at`.
- Return HTTP 200 with `noOp: true` and `applied: true`.
- Store the idempotency receipt.

The test expectation is one decision row, one audit row, `current_decision_id` equal to that decision, zero history rows, and zero notification rows.

### T.9 Database objects and migration order

**Do not recreate** `containers`, `container_tracking_states`, `tracking_events`, `tracking_change_history`, `security_audit_events`, or `idempotency_records`. **Do not edit** historical migration files. **Do not drop** existing append-only triggers or grants. A later Prisma migration must repeat every SQL-only trigger and grant that Prisma cannot see, including `tracking_change_history` and `idempotency_records`.

**Not in this migration.** DOC-assignment tables, tracking-document tables, and `carrier_sync_history`. Section U forbids the carrier table until that dependency is approved.

The next migration, and no earlier one, adds the following, in this order:

1. `tracking_event_review_history`, `tracking_proposals`, `proposal_versions`, `approval_rounds`, and `approval_decisions`, with the section B.4 cardinality, the open-round trigger, and append-only protection on versions, rounds, decisions, and review history.
2. Nullable `current_decision_id`, `current_event_occurred_at`, and `manual_corrected_at` on `container_tracking_states`. The decision foreign key is added after `approval_decisions` exists.
3. `tracking_notifications`, `tracking_email_deliveries`, and `tracking_email_settings`, including the unique notification key and the 30-day delete function that deletes deliveries first.
4. `worker_jobs`.
5. `bulk_approval_receipts`, `bulk_approval_results`, `mark_bulk_receipt_complete`, and `delete_expired_bulk_receipts`.
6. Extend `idempotency_records_operation_check` with `tracking_proposal_approve`, `tracking_proposal_reject`, `tracking_event_reprocess`, and `tracking_email_settings_update`. Do not rebuild the table and do not drop its append-only trigger.
7. Seed `tracking.approval.manage` for ADMIN, CS, and DOC at manage. Resource `tracking.approval`, action `manage`. No SUPER_ADMIN row. The permission id is the next unused id at migration time. This documentation task does not seed it.

Job types in this scope are `tracking_event_validate`, `tracking_event_reprocess`’s enqueued validation, `bulk_proposal_approval`, `tracking_email_send`, `delay_reconciliation`, `bulk_receipt_cleanup`, and `notification_retention`. `carrier_poll` and `inbound_email` are not inserted.

### T.10 Permissions

| Key | Resource | Action | ADMIN, CS, DOC | SUPER_ADMIN | Status |
|---|---|---|---|---|---|
| `tracking.view` | `tracking` | `view` | `view` | Override, no grant row | Seeded. Package A implemented |
| `tracking.current.update` | `tracking` | `current.update` | `manage` | Override, no grant row | Seeded. Package B implemented. Decision 7 delay and notifications are written by the correction command. See T.13 |
| `tracking.approval.manage` | `tracking.approval` | `manage` | `manage` | Override, no grant row | Seeded at `20000000-0000-4000-8000-000000000048` by `20261211120000_tracking_consolidated`. Implemented. See T.13 |

DOC approval is not filtered by destination assignment. Each key authorizes only its own command. `tracking.view` does not approve or correct. `tracking.current.update` does not approve. `tracking.approval.manage` does not correct and does not edit a booking.

### T.11 Frontend

The browser sends `Idempotency-Key` and, on approve, `version`. It does not decide claims, delay, recipients, or whether a correction or an approval wins.

| Screen | Permission | Behavior |
|---|---|---|
| Tracking Overview | `tracking.view` | Implemented Package A. Remains a read of bookings, containers, version, derived ETA, and the read-only delay flag |
| Container tracking detail | `tracking.view` | Implemented events, version, current fields, proposals, versions, review reasons, and decisions |
| Approve and Reject | `tracking.approval.manage` | Shown only when the session may call the route. Hidden for `tracking.view` alone. Errors 400, 403, 404, and 409 are shown from the API body |
| Bulk approval | `tracking.approval.manage` | Submits the section T.6 body and shows Success, Failed, and Skipped per item. 202 does not mean every item succeeded |
| In-app notifications | `tracking.view` | Lists the caller’s in-app rows and sets `read_at` for that caller’s row. It does not choose who was notified |
| Email settings | `notification_settings.manage` | Edits `email_enabled` for the three situations. CS and DOC are not granted by this specification |

Package A stays read-only except for these specified controls. Package B has no correction control on these screens.

### T.12 Acceptance coverage

The combined verification recorded in T.13 covers: one proposal and one version after successful validation; no second proposal on a validation retry; `Completed` routed to `completed_status_out_of_scope` with no proposal; approve and reject contracts, unknown fields, and the round rules; a correction newer than an approval surviving an older approval; a later approval replacing that correction; equal timestamps leaving the stored row; historical-only and retroactive flags; Decision 8 with one audit row and zero history and zero notifications; field history reason on a real apply; reject with zero history; bulk Success not applied twice; a lost lease writing nothing; a transient abort not stored as Failed; one Delay Alert for a rising edge, none for a falling edge, and none for a repair; email not sent before commit; a stored `failed` delivery not retried; Package A reads and Package B correction, including Decision 7. Conflict, out-of-order, and supersede tests are not acceptance tests until those rules are approved.

### T.13 Implementation record, 11 December 2026

The Project Owner authorized this implementation. Migration `20261211120000_tracking_consolidated` is applied to `act_test` only. It is not applied to production `act`.

**Schema.** The migration adds review history, proposals, immutable versions, rounds, decisions, the three current-state references, notifications, email deliveries, email settings, worker jobs, and bulk receipts and results. Append-only triggers stay in place. `act_runtime` may select and insert the append-only tables. It may update only `tracking_proposals.proposal_status` and `tracking_notifications.read_at`. Receipt completion and retention run through `mark_bulk_receipt_complete` and `delete_expired_bulk_receipts`. Notification retention runs through `delete_expired_notification_history`. The receipt HTTP path does not use `FOR UPDATE`, because that role cannot update the receipt table. The unique `(user_id, idempotency_key)` rejects a concurrent duplicate, and the same fingerprint returns the stored receipt.

**Permission.** `tracking.approval.manage` is `20000000-0000-4000-8000-000000000048`, resource `tracking.approval`, action `manage`, effect `manage`, for ADMIN, CS, and DOC. SUPER_ADMIN has no grant row. `TrackingApprovalGuard` checks that key at manage. Email settings use the existing `notification_settings.manage` key. No CS or DOC grant was added for that key.

**Routes.** `POST /api/v1/tracking-proposals/:id/approve` and `POST /api/v1/tracking-proposals/:id/reject` use the permanent ledger operations `tracking_proposal_approve` and `tracking_proposal_reject`. `POST /api/v1/tracking-proposals/bulk-approve` returns 202 and stores a bulk receipt, not a permanent ledger row. `GET /api/v1/tracking-proposals/bulk-receipts/:id` returns that caller’s receipt and per-item outcomes. A missing receipt is 404 `Bulk receipt not found`. `POST /api/v1/tracking-events/:id/reprocess` uses `tracking_event.create` and operation `tracking_event_reprocess`. `POST /api/v1/tracking-events/:id/corrected-proposal` uses `tracking.approval.manage` and operation `tracking_proposal_correct`. That operation is an addition to the T.9 check list so a repeated submit cannot insert a second proposal. `GET /api/v1/tracking-notifications` and `PATCH /api/v1/tracking-notifications/:id/read` require `tracking.view`. `GET /api/v1/tracking-email-settings` and `PATCH /api/v1/tracking-email-settings` require `notification_settings.manage`. The patch operation is `tracking_email_settings_update`.

**Messages named by this implementation where section T did not name one.** Reprocess while a validation job is pending or leased returns 409 `Validation is already queued`. Reprocess from any other blocked state returns 409 `Event cannot be reprocessed`. A corrected proposal from a status other than Needs Review or Unmatched returns 409 `Event cannot be corrected`. A missing event returns 404 `Tracking event not found`.

**Worker.** PostgreSQL `SKIP LOCKED` claims jobs. The scheduler starts only when `TRACKING_WORKER=1`. Tests call `runTrackingWorkerOnce`. Job payload fields are camelCase: `receiptId`, `proposalId`, `proposalVersionId`, `version`, and `reason`. The five-minute delay job writes a Delay Alert only on a rising edge. A falling edge clears `delay_since` and does not write a Delay Alert. It does not increment `containers.version`. It does not send another alert when `delay_since` is already set and the formula is still true. Cancelled bookings are skipped.

**Email.** No provider is approved. A send job stores one `tracking_email_deliveries` row with state `failed` and error text `No email provider is configured`. It does not call the network and does not store `sent`. A stored failed row is not retried. In-app rows are inserted in the business transaction. An email notification row is inserted in that transaction only when `tracking_email_settings.email_enabled` is true for that situation. A missing settings row leaves email off.

**Still outside this implementation.** Conflict, out-of-order, and supersede behavior. Carrier API, carrier polling, mailbox ingestion, and any external email provider. DOC assignment, tracking documents, completion, and completion restore. The worker does not start against production `act`.

**Verification.** Verified on `act_test` on 11 December 2026. The final combined API run exited 0. `vitest list` counted 62 files and 427 tests, with no skipped tests. The web suite passed 25 files and 146 tests. API and web TypeScript, ESLint, and production builds passed. Browser verification used isolated servers on `http://127.0.0.1:3010` and `http://127.0.0.1:3011` against `act_test`. CS and DOC saw “You cannot manage notification settings.” and could not change Email Settings. Unauthorized management requests returned HTTP 403. ADMIN and SUPER_ADMIN retained Email Settings access. Tracking Overview and Tracking Notifications navigation stayed available. Stored email settings were unchanged. `act_test` has 23 migrations and is up to date. Production database `act` was not modified. No commit, push, or deployment has occurred. This documentation reconciliation did not rerun those tests.

---

## U. External Dependencies — Provider Selection and Authorization Required

**External dependency. Not part of the section T manual workflow. Not approved for implementation.**

Carrier API still requires a Project Owner decision on provider selection, API access method, authentication method, credential ownership and storage, commercial terms and costs, and rate limits and polling policy. That is OD-INT-1 and requirements open question 14. This repository contains no provider name, no credential schema, and no price.

Email Intelligence still requires a Project Owner decision on mailbox and provider selection, access method and permissions, authentication and credential handling, message ingestion and retention, and commercial terms and costs. That is OD-INT-2. This repository contains no mailbox and no mail provider.

Until those decisions are approved, the specification forbids carrier adapters, inbound mailbox integration, `carrier_poll` and `inbound_email` jobs, and provider-specific credential tables. It does not estimate a cost.

The manual boundary a future adapter would use is already the Received event: `source = external`, no current-data write, and the section T validator. `intake_channel` and `external_idempotency_key` stay proposed columns for that future adapter. They are not part of the section T migration. `carrier_sync_history` is not created by section T.5.

---

**TECHNICAL DESIGN FINAL**

Manual `POST /api/v1/tracking-events` is implemented. Phase 1A creates containers and empty tracking-state rows on a new Draft and releases those claims when that booking is cancelled. Package A Tracking Overview reads are implemented. Package B current tracking correction is implemented. Section T is implemented on `act_test` as recorded in T.13. It is not applied to production `act` and is not deployed. Section U remains an external dependency. Adding a container after creation, container editing, completion, tracking documents, and DOC assignment remain outside section T.
