import { Injectable, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  isPgError,
  withIdempotency,
} from "../spare-space/idempotency";
import { delayActive, nextDelaySince, notificationTransactionId, situationsForChanges, transactionNow, writeTrackingNotifications } from "./tracking-effects";
import { correctionFingerprint, type CorrectionInput } from "./tracking-correction.rules";

const INVALID = { statusCode: 400, message: "Invalid request" };
const NOT_FOUND = { statusCode: 404, message: "Container not found" };
const CANCELLED = { statusCode: 409, message: "Booking is cancelled" };
const MISSING_STATE = { statusCode: 409, message: "Tracking state is missing" };
const VERSION = { statusCode: 409, message: "Version conflict" };

type LockedContainer = {
  id: string;
  version: number;
};

type StateRow = {
  eta: Date | null;
  trackingStatus: string | null;
  locationText: string | null;
  vesselId: string | null;
  voyageId: string | null;
  delaySince: Date | null;
};

type VoyageRow = {
  id: string;
  vesselId: string;
};

type Change = {
  fieldName: "eta" | "tracking_status" | "location_text" | "vessel_id" | "voyage_id";
  previousValue: string | null;
  newValue: string | null;
};

export type CorrectionResponse = {
  noOp: boolean;
  id: string;
  version: number;
  eta: string | null;
  trackingStatus: string | null;
  vesselId: string | null;
  voyageId: string | null;
  locationText: string | null;
};

@Injectable()
export class TrackingCorrectionService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 4 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  correct(actorUserId: string, containerId: string, key: string, input: CorrectionInput): Promise<CorrectionResponse> {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "tracking_manual_update",
        key,
        resourceId: containerId,
        fingerprint: correctionFingerprint({ userId: actorUserId, containerId, body: input }),
      }, (client) => this.apply(client, actorUserId, containerId, input)),
    );
  }

  private async apply(
    client: pg.PoolClient,
    actorUserId: string,
    containerId: string,
    input: CorrectionInput,
  ): Promise<CorrectionResponse> {
    const id = containerId.toLowerCase();
    const located = await client.query<{ freightBookingId: string }>(
      `SELECT freight_booking_id AS "freightBookingId" FROM containers WHERE id = $1::uuid`,
      [id],
    );
    const bookingId = located.rows[0]?.freightBookingId;
    if (!bookingId) {
      throw commandFailure(NOT_FOUND);
    }
    const booking = await client.query<{ status: "draft" | "cancelled" }>(
      `SELECT status FROM freight_bookings WHERE id = $1::uuid FOR UPDATE`,
      [bookingId],
    );
    if (!booking.rows[0]) {
      throw commandFailure(NOT_FOUND);
    }
    const containers = await client.query<LockedContainer>(
      `SELECT id, version
       FROM containers
       WHERE freight_booking_id = $1::uuid
       ORDER BY id
       FOR UPDATE`,
      [bookingId],
    );
    const container = containers.rows.find((row) => row.id === id);
    if (!container) {
      throw commandFailure(NOT_FOUND);
    }
    if (booking.rows[0].status === "cancelled") {
      throw commandFailure(CANCELLED);
    }
    if (container.version !== input.version) {
      throw commandFailure(VERSION);
    }
    const states = await client.query<StateRow & { containerId: string }>(
      `SELECT container_id AS "containerId",
              eta,
              tracking_status AS "trackingStatus",
              location_text AS "locationText",
              vessel_id AS "vesselId",
              voyage_id AS "voyageId",
              delay_since AS "delaySince"
       FROM container_tracking_states
       WHERE container_id IN (SELECT id FROM containers WHERE freight_booking_id = $1::uuid)
       ORDER BY container_id
       FOR UPDATE`,
      [bookingId],
    );
    const state = states.rows.find((row) => row.containerId === id);
    if (!state) {
      throw commandFailure(MISSING_STATE);
    }
    const nextStatus = input.trackingStatus !== undefined ? input.trackingStatus : state.trackingStatus;
    if (nextStatus === "Completed" && state.trackingStatus !== "Completed") {
      throw commandFailure(INVALID);
    }
    if (state.trackingStatus === "Completed" && input.trackingStatus !== undefined && input.trackingStatus !== "Completed") {
      throw commandFailure(INVALID);
    }
    const pair = await resolveVesselVoyage(client, input, state);
    const nextEta = input.eta !== undefined ? input.eta : iso(state.eta);
    const nextLocation = input.locationText !== undefined ? input.locationText : state.locationText;
    const changes = differences(state, {
      eta: nextEta,
      trackingStatus: nextStatus,
      locationText: nextLocation,
      vesselId: pair.vesselId,
      voyageId: pair.voyageId,
    });
    if (changes.length === 0) {
      return present(id, container.version, true, state, nextEta, nextStatus, nextLocation, pair);
    }
    const now = await transactionNow(client);
    const delay = nextDelaySince(
      state.delaySince,
      delayActive(nextEta === null ? null : new Date(nextEta), nextStatus, now),
      now,
    );
    await client.query(
      `UPDATE container_tracking_states
       SET eta = $2::timestamptz,
           tracking_status = $3,
           location_text = $4,
           vessel_id = $5::uuid,
           voyage_id = $6::uuid,
           delay_since = $7::timestamptz,
           manual_corrected_at = clock_timestamp(),
           updated_at = clock_timestamp()
       WHERE container_id = $1::uuid`,
      [id, nextEta, nextStatus, nextLocation, pair.vesselId, pair.voyageId, delay.delaySince],
    );
    const updated = await client.query<{ version: number }>(
      `UPDATE containers
       SET version = version + 1, updated_at = clock_timestamp()
       WHERE id = $1::uuid AND version = $2
       RETURNING version`,
      [id, input.version],
    );
    const version = updated.rows[0]?.version;
    if (!version) {
      throw commandFailure(VERSION);
    }
    const transactionId = notificationTransactionId();
    const reason = input.reason.trim();
    for (const change of changes) {
      await client.query(
        `INSERT INTO tracking_change_history (
           container_id, tracking_event_id, field_name, previous_value, new_value, reason, actor_user_id, transaction_id
         ) VALUES ($1::uuid, NULL, $2, $3, $4, $5, $6::uuid, $7::uuid)`,
        [id, change.fieldName, change.previousValue, change.newValue, reason, actorUserId, transactionId],
      );
    }
    await writeTrackingNotifications(client, {
      transactionId,
      containerId: id,
      freightBookingId: bookingId,
      situations: situationsForChanges(changes, delay.alert),
      payload: { containerId: id },
    });
    await client.query(
      `INSERT INTO security_audit_events (id, actor_user_id, action, target_type, target_id, created_at)
       VALUES (gen_random_uuid(), $1::uuid, 'tracking.current.update', 'container', $2::uuid, CURRENT_TIMESTAMP)`,
      [actorUserId, id],
    );
    return present(id, version, false, state, nextEta, nextStatus, nextLocation, pair);
  }

  private async command<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      if (isPgError(error, "23503") || isPgError(error, "23514")) {
        throw commandHttpException(commandFailure(INVALID));
      }
      throw error;
    }
  }
}

function present(
  id: string,
  version: number,
  noOp: boolean,
  state: StateRow,
  eta: string | null,
  trackingStatus: string | null,
  locationText: string | null,
  pair: { vesselId: string | null; voyageId: string | null },
): CorrectionResponse {
  return {
    noOp,
    id,
    version,
    eta: noOp ? iso(state.eta) : eta === null ? null : new Date(eta).toISOString(),
    trackingStatus,
    vesselId: pair.vesselId,
    voyageId: pair.voyageId,
    locationText,
  };
}

function differences(
  state: StateRow,
  next: {
    eta: string | null;
    trackingStatus: string | null;
    locationText: string | null;
    vesselId: string | null;
    voyageId: string | null;
  },
): Change[] {
  const changes: Change[] = [];
  const previousEta = iso(state.eta);
  const nextEta = next.eta === null ? null : new Date(next.eta).toISOString();
  if (previousEta !== nextEta) {
    changes.push({ fieldName: "eta", previousValue: previousEta, newValue: nextEta });
  }
  if (state.trackingStatus !== next.trackingStatus) {
    changes.push({
      fieldName: "tracking_status",
      previousValue: state.trackingStatus,
      newValue: next.trackingStatus,
    });
  }
  if (state.locationText !== next.locationText) {
    changes.push({
      fieldName: "location_text",
      previousValue: state.locationText,
      newValue: next.locationText,
    });
  }
  if (state.vesselId !== next.vesselId) {
    changes.push({ fieldName: "vessel_id", previousValue: state.vesselId, newValue: next.vesselId });
  }
  if (state.voyageId !== next.voyageId) {
    changes.push({ fieldName: "voyage_id", previousValue: state.voyageId, newValue: next.voyageId });
  }
  return changes;
}

async function resolveVesselVoyage(
  client: pg.PoolClient,
  input: CorrectionInput,
  current: { vesselId: string | null; voyageId: string | null },
): Promise<{ vesselId: string | null; voyageId: string | null }> {
  if (input.voyageId === undefined && input.vesselId === undefined) {
    return { vesselId: current.vesselId, voyageId: current.voyageId };
  }
  let voyageId = input.voyageId !== undefined ? normalizeId(input.voyageId) : current.voyageId;
  let vesselId = input.vesselId !== undefined ? normalizeId(input.vesselId) : current.vesselId;
  if (input.voyageId) {
    const voyage = await loadVoyage(client, input.voyageId);
    if (!voyage) {
      throw commandFailure(INVALID);
    }
    voyageId = voyage.id;
    if (input.vesselId === undefined) {
      vesselId = voyage.vesselId;
    } else if (normalizeId(input.vesselId) !== voyage.vesselId) {
      throw commandFailure(INVALID);
    } else {
      vesselId = voyage.vesselId;
    }
  } else if (input.vesselId) {
    if (!(await vesselExists(client, input.vesselId))) {
      throw commandFailure(INVALID);
    }
    vesselId = normalizeId(input.vesselId);
  }
  if (voyageId) {
    const voyage = await loadVoyage(client, voyageId);
    if (!voyage || voyage.vesselId !== vesselId) {
      throw commandFailure(INVALID);
    }
  } else if (vesselId && !(await vesselExists(client, vesselId))) {
    throw commandFailure(INVALID);
  }
  return { vesselId, voyageId };
}

async function loadVoyage(client: pg.PoolClient, voyageId: string): Promise<VoyageRow | undefined> {
  const rows = await client.query<VoyageRow>(
    `SELECT id, vessel_id AS "vesselId" FROM voyages WHERE id = $1::uuid`,
    [voyageId],
  );
  return rows.rows[0];
}

async function vesselExists(client: pg.PoolClient, vesselId: string): Promise<boolean> {
  const rows = await client.query<{ id: string }>(`SELECT id FROM vessels WHERE id = $1::uuid`, [vesselId]);
  return Boolean(rows.rows[0]);
}

function normalizeId(value: string | null): string | null {
  return value ? value.toLowerCase() : null;
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}
