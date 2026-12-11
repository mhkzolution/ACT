import type pg from "pg";
import { commandFailure } from "../spare-space/idempotency";
import {
  delayActive,
  nextDelaySince,
  notificationTransactionId,
  situationsForChanges,
  transactionNow,
  writeTrackingNotifications,
} from "./tracking-effects";

const INVALID = { statusCode: 400, message: "Invalid request" };
const PROPOSAL_NOT_FOUND = { statusCode: 404, message: "Proposal not found" };
const VERSION_NOT_FOUND = { statusCode: 404, message: "Proposal version not found" };
const VERSION_CONFLICT = { statusCode: 409, message: "Version conflict" };
const ROUND_CLOSED = { statusCode: 409, message: "Round is closed" };
const ROUND_AMBIGUOUS = { statusCode: 409, message: "Round is ambiguous" };
const EVENT_REPROCESS = { statusCode: 409, message: "Event cannot be reprocessed" };
const EVENT_CORRECT = { statusCode: 409, message: "Event cannot be corrected" };
const VALIDATION_QUEUED = { statusCode: 409, message: "Validation is already queued" };

const SNAPSHOT_STATUSES = new Set([
  "Pending",
  "Empty Picked Up",
  "Gate In",
  "Loaded",
  "In Transit",
  "Transshipment",
  "Arrived",
  "Discharged",
  "Gate Out",
  "Empty Returned",
]);

export type Snapshot = {
  eta: string | null;
  trackingStatus: string | null;
  locationText: string | null;
  vesselId: string | null;
  voyageId: string | null;
};

export type ApproveResult = {
  noOp: boolean;
  applied: boolean;
  historicalOnly: boolean;
  retroactive: boolean;
  blockedByCorrection: boolean;
  decisionId: string;
  proposalId: string;
  proposalVersionId: string;
  containerId: string;
  version: number;
  currentDecisionId: string | null;
};

export type RejectResult = {
  applied: false;
  decisionId: string;
  proposalId: string;
  proposalVersionId: string;
  containerId: string;
};

type ProposalContext = {
  proposalId: string;
  proposalStatus: string;
  eventId: string;
  occurredAt: Date;
  containerId: string;
  bookingId: string;
  bookingStatus: "draft" | "cancelled";
};

type StateRow = {
  eta: Date | null;
  trackingStatus: string | null;
  locationText: string | null;
  vesselId: string | null;
  voyageId: string | null;
  delaySince: Date | null;
  currentDecisionId: string | null;
  currentEventOccurredAt: Date | null;
  manualCorrectedAt: Date | null;
};

type VersionRow = Snapshot & { id: string; proposalId: string };

export async function approveProposal(
  client: pg.PoolClient,
  actorUserId: string,
  proposalId: string,
  input: { proposalVersionId: string; version: number; reason: string },
  options?: { bulk?: boolean },
): Promise<ApproveResult | { skipped: true }> {
  const context = await lockProposal(client, proposalId);
  if (options?.bulk && context.proposalStatus === "Approved") {
    return { skipped: true };
  }
  const version = await loadVersion(client, input.proposalVersionId);
  if (!version) {
    throw commandFailure(VERSION_NOT_FOUND);
  }
  if (version.proposalId !== context.proposalId) {
    throw commandFailure(INVALID);
  }
  const state = await readState(client, context.containerId);
  const containerVersion = await readContainerVersion(client, context.containerId);
  if (containerVersion !== input.version) {
    throw commandFailure(VERSION_CONFLICT);
  }
  if (clearsCompleted(state.trackingStatus, version.trackingStatus)) {
    throw commandFailure(INVALID);
  }
  const open = await openRounds(client, version.id);
  if (open.length > 1) {
    throw commandFailure(ROUND_AMBIGUOUS);
  }
  const closed = await closedRounds(client, version.id);
  if (open.length === 0 && closed.length > 0) {
    throw commandFailure(ROUND_CLOSED);
  }
  const roundId = open[0] ?? await insertRound(client, version.id, actorUserId);
  const stamp = await clock(client);
  const storedApprovalAt = await storedDecisionAt(client, state.currentDecisionId);
  const historical = context.bookingStatus === "cancelled";
  const precedence = approvalPrecedence({
    historical,
    stamp,
    manualCorrectedAt: state.manualCorrectedAt,
    storedApprovalAt,
  });
  const blockedByCorrection = precedence.blockedByCorrection;
  const allowed = precedence.allowed;
  const same = sameSnapshot(state, version);
  const noOp = allowed && same;
  const applied = allowed;
  const retroactive = applied && state.currentEventOccurredAt !== null
    && context.occurredAt.getTime() < state.currentEventOccurredAt.getTime();
  const decisionId = await insertDecision(client, {
    roundId,
    proposalVersionId: version.id,
    applied,
    historicalOnly: historical,
    retroactive,
    reason: input.reason.trim(),
    actorUserId,
    createdAt: stamp,
  });
  let nextVersion = containerVersion;
  let currentDecisionId = state.currentDecisionId;
  if (applied && noOp) {
    await client.query(
      `UPDATE container_tracking_states
       SET current_decision_id = $2::uuid,
           current_event_occurred_at = $3::timestamptz,
           updated_at = clock_timestamp()
       WHERE container_id = $1::uuid`,
      [context.containerId, decisionId, context.occurredAt],
    );
    currentDecisionId = decisionId;
  } else if (applied) {
    const now = await transactionNow(client);
    const nextEta = version.eta === null ? null : new Date(version.eta);
    const delay = nextDelaySince(state.delaySince, delayActive(nextEta, version.trackingStatus, now), now);
    const changes = fieldChanges(state, version);
    await client.query(
      `UPDATE container_tracking_states
       SET eta = $2::timestamptz,
           tracking_status = $3,
           location_text = $4,
           vessel_id = $5::uuid,
           voyage_id = $6::uuid,
           delay_since = $7::timestamptz,
           current_decision_id = $8::uuid,
           current_event_occurred_at = $9::timestamptz,
           updated_at = clock_timestamp()
       WHERE container_id = $1::uuid`,
      [
        context.containerId,
        version.eta,
        version.trackingStatus,
        version.locationText,
        version.vesselId,
        version.voyageId,
        delay.delaySince,
        decisionId,
        context.occurredAt,
      ],
    );
    const transactionId = notificationTransactionId();
    for (const change of changes) {
      await client.query(
        `INSERT INTO tracking_change_history (
           container_id, tracking_event_id, field_name, previous_value, new_value, reason, actor_user_id, transaction_id
         ) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, $8::uuid)`,
        [context.containerId, context.eventId, change.fieldName, change.previousValue, change.newValue, input.reason.trim(), actorUserId, transactionId],
      );
    }
    await writeTrackingNotifications(client, {
      transactionId,
      containerId: context.containerId,
      freightBookingId: context.bookingId,
      situations: situationsForChanges(changes, delay.alert),
      payload: { containerId: context.containerId, proposalId: context.proposalId, decisionId },
    });
    const updated = await client.query<{ version: number }>(
      `UPDATE containers SET version = version + 1, updated_at = clock_timestamp()
       WHERE id = $1::uuid AND version = $2 RETURNING version`,
      [context.containerId, containerVersion],
    );
    nextVersion = updated.rows[0]?.version ?? containerVersion;
    if (!updated.rows[0]) {
      throw commandFailure(VERSION_CONFLICT);
    }
    currentDecisionId = decisionId;
  }
  await client.query(
    `UPDATE tracking_proposals SET proposal_status = 'Approved' WHERE id = $1::uuid`,
    [context.proposalId],
  );
  await insertAudit(client, actorUserId, context.containerId);
  return {
    noOp,
    applied,
    historicalOnly: historical,
    retroactive,
    blockedByCorrection,
    decisionId,
    proposalId: context.proposalId,
    proposalVersionId: version.id,
    containerId: context.containerId,
    version: nextVersion,
    currentDecisionId,
  };
}

export async function rejectProposal(
  client: pg.PoolClient,
  actorUserId: string,
  proposalId: string,
  reason: string,
): Promise<RejectResult> {
  const context = await lockProposal(client, proposalId);
  const versions = await client.query<{ id: string }>(
    `SELECT id FROM proposal_versions WHERE tracking_proposal_id = $1::uuid ORDER BY created_at, id`,
    [context.proposalId],
  );
  if (versions.rows.length !== 1) {
    throw commandFailure(ROUND_AMBIGUOUS);
  }
  const versionId = versions.rows[0]?.id;
  if (!versionId) {
    throw commandFailure(ROUND_AMBIGUOUS);
  }
  const open = await openRounds(client, versionId);
  if (open.length > 1) {
    throw commandFailure(ROUND_AMBIGUOUS);
  }
  const closed = await closedRounds(client, versionId);
  if (open.length === 0 && closed.length > 0) {
    throw commandFailure(ROUND_CLOSED);
  }
  const roundId = open[0] ?? await insertRound(client, versionId, actorUserId);
  const decisionId = await insertDecision(client, {
    roundId,
    proposalVersionId: versionId,
    applied: false,
    historicalOnly: false,
    retroactive: false,
    reason: reason.trim(),
    actorUserId,
    createdAt: await clock(client),
  });
  await client.query(
    `UPDATE tracking_proposals SET proposal_status = 'Rejected' WHERE id = $1::uuid`,
    [context.proposalId],
  );
  await insertAudit(client, actorUserId, context.containerId);
  return {
    applied: false,
    decisionId,
    proposalId: context.proposalId,
    proposalVersionId: versionId,
    containerId: context.containerId,
  };
}

export async function proposalAlreadyApproved(client: pg.PoolClient, proposalId: string): Promise<boolean> {
  const rows = await client.query<{ proposalStatus: string }>(
    `SELECT proposal_status AS "proposalStatus" FROM tracking_proposals WHERE id = $1::uuid`,
    [proposalId],
  );
  return rows.rows[0]?.proposalStatus === "Approved";
}

export async function insertProposalVersion(
  client: pg.PoolClient,
  input: { proposalId: string; actorUserId: string; snapshot: Snapshot },
): Promise<string> {
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO proposal_versions (
       tracking_proposal_id, eta, tracking_status, location_text, vessel_id, voyage_id, actor_user_id
     ) VALUES ($1::uuid, $2::timestamptz, $3, $4, $5::uuid, $6::uuid, $7::uuid)
     RETURNING id`,
    [
      input.proposalId,
      input.snapshot.eta,
      input.snapshot.trackingStatus,
      input.snapshot.locationText,
      input.snapshot.vesselId,
      input.snapshot.voyageId,
      input.actorUserId,
    ],
  );
  const id = inserted.rows[0]?.id;
  if (!id) {
    throw commandFailure(INVALID);
  }
  return id;
}

export async function resolveSnapshot(
  client: pg.PoolClient,
  input: {
    eta?: string | null;
    trackingStatus?: string | null;
    locationText?: string | null;
    vesselId?: string | null;
    voyageId?: string | null;
  },
): Promise<Snapshot> {
  let vesselId = input.vesselId?.toLowerCase() ?? null;
  let voyageId = input.voyageId?.toLowerCase() ?? null;
  if (voyageId) {
    const voyage = await client.query<{ id: string; vesselId: string }>(
      `SELECT id, vessel_id AS "vesselId" FROM voyages WHERE id = $1::uuid`,
      [voyageId],
    );
    const row = voyage.rows[0];
    if (!row || (vesselId !== null && vesselId !== row.vesselId)) {
      throw commandFailure(INVALID);
    }
    vesselId = row.vesselId;
    voyageId = row.id;
  } else if (vesselId) {
    const vessel = await client.query(`SELECT id FROM vessels WHERE id = $1::uuid`, [vesselId]);
    if (!vessel.rows[0]) {
      throw commandFailure(INVALID);
    }
  }
  return {
    eta: input.eta ?? null,
    trackingStatus: input.trackingStatus ?? null,
    locationText: input.locationText ?? null,
    vesselId,
    voyageId,
  };
}

export function classifyPayload(payload: unknown): Snapshot | "completed" | "unmatched" {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return "unmatched";
  }
  const record = payload as Record<string, unknown>;
  const status = record.trackingStatus;
  if (status === "Completed") {
    return "completed";
  }
  if (status !== undefined && status !== null && (typeof status !== "string" || !SNAPSHOT_STATUSES.has(status))) {
    return "unmatched";
  }
  const eta = record.eta;
  if (eta !== undefined && eta !== null && (typeof eta !== "string" || !validInstant(eta))) {
    return "unmatched";
  }
  const vesselId = record.vesselId;
  const voyageId = record.voyageId;
  if (!validOptionalUuid(vesselId) || !validOptionalUuid(voyageId)) {
    return "unmatched";
  }
  const location = record.locationText;
  if (location !== undefined && location !== null && typeof location !== "string") {
    return "unmatched";
  }
  return {
    eta: typeof eta === "string" ? eta : null,
    trackingStatus: typeof status === "string" ? status : null,
    locationText: typeof location === "string" ? location : null,
    vesselId: typeof vesselId === "string" ? vesselId.toLowerCase() : null,
    voyageId: typeof voyageId === "string" ? voyageId.toLowerCase() : null,
  };
}

export async function correctedProposal(
  client: pg.PoolClient,
  actorUserId: string,
  eventId: string,
  snapshot: Snapshot,
): Promise<{ proposalId: string; proposalVersionId: string; processingStatus: "Processed" }> {
  const event = await client.query<{ id: string; processingStatus: string }>(
    `SELECT id, processing_status AS "processingStatus"
     FROM tracking_events WHERE id = $1::uuid FOR UPDATE`,
    [eventId],
  );
  const row = event.rows[0];
  if (!row) {
    throw commandFailure({ statusCode: 404, message: "Tracking event not found" });
  }
  if (row.processingStatus !== "Needs Review" && row.processingStatus !== "Unmatched") {
    throw commandFailure(EVENT_CORRECT);
  }
  const proposal = await client.query<{ id: string }>(
    `INSERT INTO tracking_proposals (original_event_id, proposal_status, actor_user_id)
     VALUES ($1::uuid, 'Pending', $2::uuid) RETURNING id`,
    [eventId, actorUserId],
  );
  const proposalId = proposal.rows[0]?.id;
  if (!proposalId) {
    throw commandFailure(INVALID);
  }
  const proposalVersionId = await insertProposalVersion(client, { proposalId, actorUserId, snapshot });
  await client.query(
    `UPDATE tracking_events SET processing_status = 'Processed' WHERE id = $1::uuid`,
    [eventId],
  );
  return { proposalId, proposalVersionId, processingStatus: "Processed" };
}

export async function reprocessEvent(
  client: pg.PoolClient,
  eventId: string,
): Promise<{ id: string; processingStatus: string }> {
  const event = await client.query<{ id: string; processingStatus: string }>(
    `SELECT id, processing_status AS "processingStatus"
     FROM tracking_events WHERE id = $1::uuid FOR UPDATE`,
    [eventId],
  );
  const row = event.rows[0];
  if (!row) {
    throw commandFailure({ statusCode: 404, message: "Tracking event not found" });
  }
  if (row.processingStatus !== "Received" && row.processingStatus !== "Validating") {
    throw commandFailure(EVENT_REPROCESS);
  }
  const job = await client.query<{ state: string; lockedUntil: Date | null }>(
    `SELECT state, locked_until AS "lockedUntil"
     FROM worker_jobs
     WHERE job_type = 'tracking_event_validate' AND idempotency_key = $1
     FOR UPDATE`,
    [eventId],
  );
  const existing = job.rows[0];
  const leased = existing?.state === "leased" && (existing.lockedUntil === null || existing.lockedUntil.getTime() >= Date.now());
  if (existing?.state === "pending" || leased) {
    throw commandFailure(VALIDATION_QUEUED);
  }
  if (existing) {
    await client.query(
      `UPDATE worker_jobs
       SET state = 'pending', lease_token = NULL, locked_until = NULL, next_attempt_at = clock_timestamp(), last_error = NULL
       WHERE job_type = 'tracking_event_validate' AND idempotency_key = $1`,
      [eventId],
    );
  } else {
    await enqueueValidation(client, eventId);
  }
  return { id: row.id, processingStatus: row.processingStatus };
}

export async function enqueueValidation(client: pg.PoolClient, eventId: string): Promise<void> {
  await client.query(
    `INSERT INTO worker_jobs (job_type, payload, idempotency_key, state)
     VALUES ('tracking_event_validate', $1::jsonb, $2, 'pending')
     ON CONFLICT (job_type, idempotency_key) DO NOTHING`,
    [JSON.stringify({ eventId }), eventId],
  );
}

export async function reconcileDelay(client: pg.PoolClient, containerId: string): Promise<void> {
  const located = await client.query<{ bookingId: string }>(
    `SELECT freight_booking_id AS "bookingId" FROM containers WHERE id = $1::uuid`,
    [containerId],
  );
  const bookingId = located.rows[0]?.bookingId;
  if (!bookingId) {
    return;
  }
  await lockBooking(client, bookingId);
  const booking = await client.query<{ status: string }>(
    `SELECT status FROM freight_bookings WHERE id = $1::uuid`,
    [bookingId],
  );
  if (booking.rows[0]?.status === "cancelled") {
    return;
  }
  const state = await readState(client, containerId);
  const now = await transactionNow(client);
  const active = delayActive(state.eta, state.trackingStatus, now);
  const delay = nextDelaySince(state.delaySince, active, now);
  if (!delay.changed) {
    return;
  }
  await client.query(
    `UPDATE container_tracking_states
     SET delay_since = $2::timestamptz, updated_at = clock_timestamp()
     WHERE container_id = $1::uuid`,
    [containerId, delay.delaySince],
  );
  if (!delay.alert) {
    return;
  }
  await writeTrackingNotifications(client, {
    transactionId: notificationTransactionId(),
    containerId,
    freightBookingId: bookingId,
    situations: ["delay_alert"],
    payload: { containerId, delaySince: delay.delaySince?.toISOString() ?? null },
  });
}

async function lockProposal(client: pg.PoolClient, proposalId: string): Promise<ProposalContext> {
  const found = await client.query<{
    proposalId: string;
    proposalStatus: string;
    eventId: string;
    occurredAt: Date;
    containerId: string;
    bookingId: string;
  }>(
    `SELECT proposal.id AS "proposalId",
            proposal.proposal_status AS "proposalStatus",
            event.id AS "eventId",
            event.occurred_at AS "occurredAt",
            event.container_id AS "containerId",
            container.freight_booking_id AS "bookingId"
     FROM tracking_proposals AS proposal
     JOIN tracking_events AS event ON event.id = proposal.original_event_id
     JOIN containers AS container ON container.id = event.container_id
     WHERE proposal.id = $1::uuid`,
    [proposalId],
  );
  const row = found.rows[0];
  if (!row) {
    throw commandFailure(PROPOSAL_NOT_FOUND);
  }
  await lockBooking(client, row.bookingId);
  const locked = await client.query<{ proposalStatus: string }>(
    `SELECT proposal_status AS "proposalStatus" FROM tracking_proposals WHERE id = $1::uuid FOR UPDATE`,
    [proposalId],
  );
  row.proposalStatus = locked.rows[0]?.proposalStatus ?? row.proposalStatus;
  const booking = await client.query<{ status: "draft" | "cancelled" }>(
    `SELECT status FROM freight_bookings WHERE id = $1::uuid`,
    [row.bookingId],
  );
  return { ...row, bookingStatus: booking.rows[0]?.status ?? "draft" };
}

async function lockBooking(client: pg.PoolClient, bookingId: string): Promise<void> {
  await client.query(`SELECT id FROM freight_bookings WHERE id = $1::uuid FOR UPDATE`, [bookingId]);
  await client.query(
    `SELECT id FROM containers WHERE freight_booking_id = $1::uuid ORDER BY id FOR UPDATE`,
    [bookingId],
  );
  await client.query(
    `SELECT container_id
     FROM container_tracking_states
     WHERE container_id IN (SELECT id FROM containers WHERE freight_booking_id = $1::uuid)
     ORDER BY container_id
     FOR UPDATE`,
    [bookingId],
  );
}

async function readState(client: pg.PoolClient, containerId: string): Promise<StateRow> {
  const rows = await client.query<StateRow>(
    `SELECT eta,
            tracking_status AS "trackingStatus",
            location_text AS "locationText",
            vessel_id AS "vesselId",
            voyage_id AS "voyageId",
            delay_since AS "delaySince",
            current_decision_id AS "currentDecisionId",
            current_event_occurred_at AS "currentEventOccurredAt",
            manual_corrected_at AS "manualCorrectedAt"
     FROM container_tracking_states
     WHERE container_id = $1::uuid`,
    [containerId],
  );
  const state = rows.rows[0];
  if (!state) {
    throw commandFailure({ statusCode: 409, message: "Tracking state is missing" });
  }
  return state;
}

async function readContainerVersion(client: pg.PoolClient, containerId: string): Promise<number> {
  const rows = await client.query<{ version: number }>(
    `SELECT version FROM containers WHERE id = $1::uuid`,
    [containerId],
  );
  return rows.rows[0]?.version ?? 0;
}

async function loadVersion(client: pg.PoolClient, versionId: string): Promise<VersionRow | undefined> {
  const rows = await client.query<VersionRow>(
    `SELECT id,
            tracking_proposal_id AS "proposalId",
            eta,
            tracking_status AS "trackingStatus",
            location_text AS "locationText",
            vessel_id AS "vesselId",
            voyage_id AS "voyageId"
     FROM proposal_versions
     WHERE id = $1::uuid`,
    [versionId],
  );
  const row = rows.rows[0];
  if (!row) {
    return undefined;
  }
  return { ...row, eta: row.eta === null ? null : new Date(row.eta).toISOString() };
}

async function openRounds(client: pg.PoolClient, versionId: string): Promise<string[]> {
  const rows = await client.query<{ id: string }>(
    `SELECT round.id
     FROM approval_rounds AS round
     WHERE round.proposal_version_id = $1::uuid
       AND NOT EXISTS (
         SELECT 1 FROM approval_decisions AS decision WHERE decision.approval_round_id = round.id
       )
     ORDER BY round.created_at, round.id`,
    [versionId],
  );
  return rows.rows.map((row) => row.id);
}

async function closedRounds(client: pg.PoolClient, versionId: string): Promise<string[]> {
  const rows = await client.query<{ id: string }>(
    `SELECT round.id
     FROM approval_rounds AS round
     WHERE round.proposal_version_id = $1::uuid
       AND EXISTS (
         SELECT 1 FROM approval_decisions AS decision WHERE decision.approval_round_id = round.id
       )`,
    [versionId],
  );
  return rows.rows.map((row) => row.id);
}

async function insertRound(client: pg.PoolClient, versionId: string, actorUserId: string): Promise<string> {
  const rows = await client.query<{ id: string }>(
    `INSERT INTO approval_rounds (proposal_version_id, actor_user_id)
     VALUES ($1::uuid, $2::uuid) RETURNING id`,
    [versionId, actorUserId],
  );
  const id = rows.rows[0]?.id;
  if (!id) {
    throw commandFailure(INVALID);
  }
  return id;
}

async function insertDecision(
  client: pg.PoolClient,
  input: {
    roundId: string;
    proposalVersionId: string;
    applied: boolean;
    historicalOnly: boolean;
    retroactive: boolean;
    reason: string;
    actorUserId: string;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await client.query<{ id: string }>(
    `INSERT INTO approval_decisions (
       approval_round_id, proposal_version_id, applied, historical_only, retroactive, reason, actor_user_id, created_at
     ) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, $8::timestamptz)
     RETURNING id`,
    [
      input.roundId,
      input.proposalVersionId,
      input.applied,
      input.historicalOnly,
      input.retroactive,
      input.reason,
      input.actorUserId,
      input.createdAt,
    ],
  );
  const id = rows.rows[0]?.id;
  if (!id) {
    throw commandFailure(INVALID);
  }
  return id;
}

async function storedDecisionAt(client: pg.PoolClient, decisionId: string | null): Promise<Date | null> {
  if (!decisionId) {
    return null;
  }
  const rows = await client.query<{ createdAt: Date }>(
    `SELECT created_at AS "createdAt" FROM approval_decisions WHERE id = $1::uuid`,
    [decisionId],
  );
  return rows.rows[0]?.createdAt ?? null;
}

async function insertAudit(client: pg.PoolClient, actorUserId: string, containerId: string): Promise<void> {
  await client.query(
    `INSERT INTO security_audit_events (id, actor_user_id, action, target_type, target_id, created_at)
     VALUES (gen_random_uuid(), $1::uuid, 'tracking.approval.manage', 'container', $2::uuid, CURRENT_TIMESTAMP)`,
    [actorUserId, containerId],
  );
}

async function clock(client: pg.PoolClient): Promise<Date> {
  const rows = await client.query<{ now: Date }>(`SELECT clock_timestamp() AS now`);
  const now = rows.rows[0]?.now;
  if (!now) {
    throw commandFailure(INVALID);
  }
  return now;
}

export function approvalPrecedence(input: {
  historical: boolean;
  stamp: Date;
  manualCorrectedAt: Date | null;
  storedApprovalAt: Date | null;
}): { allowed: boolean; blockedByCorrection: boolean } {
  const blockedByCorrection = input.manualCorrectedAt !== null
    && input.stamp.getTime() <= input.manualCorrectedAt.getTime();
  const newerThanApproval = input.storedApprovalAt === null
    || input.stamp.getTime() > input.storedApprovalAt.getTime();
  return {
    blockedByCorrection,
    allowed: !input.historical && !blockedByCorrection && newerThanApproval,
  };
}

function clearsCompleted(current: string | null, snapshot: string | null): boolean {
  return (current === "Completed" && snapshot !== "Completed") || (snapshot === "Completed" && current !== "Completed");
}

function sameSnapshot(state: StateRow, version: Snapshot): boolean {
  return iso(state.eta) === (version.eta === null ? null : new Date(version.eta).toISOString())
    && state.trackingStatus === version.trackingStatus
    && state.locationText === version.locationText
    && state.vesselId === version.vesselId
    && state.voyageId === version.voyageId;
}

function fieldChanges(state: StateRow, version: Snapshot): Array<{ fieldName: string; previousValue: string | null; newValue: string | null }> {
  const nextEta = version.eta === null ? null : new Date(version.eta).toISOString();
  const changes: Array<{ fieldName: string; previousValue: string | null; newValue: string | null }> = [];
  if (iso(state.eta) !== nextEta) {
    changes.push({ fieldName: "eta", previousValue: iso(state.eta), newValue: nextEta });
  }
  if (state.trackingStatus !== version.trackingStatus) {
    changes.push({ fieldName: "tracking_status", previousValue: state.trackingStatus, newValue: version.trackingStatus });
  }
  if (state.locationText !== version.locationText) {
    changes.push({ fieldName: "location_text", previousValue: state.locationText, newValue: version.locationText });
  }
  if (state.vesselId !== version.vesselId) {
    changes.push({ fieldName: "vessel_id", previousValue: state.vesselId, newValue: version.vesselId });
  }
  if (state.voyageId !== version.voyageId) {
    changes.push({ fieldName: "voyage_id", previousValue: state.voyageId, newValue: version.voyageId });
  }
  return changes;
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function validInstant(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && !Number.isNaN(new Date(value).getTime());
}

function validOptionalUuid(value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }
  return typeof value === "string" && zUuid(value);
}

function zUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
