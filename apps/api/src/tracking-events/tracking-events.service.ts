import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  isPgError,
  withIdempotency,
} from "../spare-space/idempotency";
import { enqueueValidation } from "../tracking/tracking-approval";
import { trackingEventFingerprint, type CreateTrackingEventInput } from "./tracking-event.rules";

const NOT_FOUND = { statusCode: 404, message: "Container not found" };

type EventRow = {
  id: string;
  containerId: string;
  source: string;
  occurredAt: Date | string;
  receivedAt: Date | string;
  payload: unknown;
  processingStatus: string;
  createdAt: Date | string;
  actorUserId: string;
};

export type TrackingEventResponse = {
  id: string;
  containerId: string;
  source: "manual";
  occurredAt: string;
  receivedAt: string;
  payload: unknown;
  processingStatus: "Received";
  createdAt: string;
  actorUserId: string;
};

@Injectable()
export class TrackingEventsService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  create(actorUserId: string, key: string, input: CreateTrackingEventInput): Promise<TrackingEventResponse> {
    const id = randomUUID();
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "tracking_event_create",
        key,
        resourceId: id,
        fingerprint: trackingEventFingerprint({
          userId: actorUserId,
          containerId: input.containerId,
          occurredAt: input.occurredAt,
          payload: input.payload,
        }),
      }, (client) => this.insertEvent(client, id, actorUserId, input)),
    );
  }

  private async insertEvent(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: CreateTrackingEventInput,
  ): Promise<TrackingEventResponse> {
    const container = await client.query<{ id: string }>(
      `SELECT id FROM containers WHERE id = $1::uuid`,
      [input.containerId],
    );
    if (!container.rows[0]) {
      throw commandFailure(NOT_FOUND);
    }
    try {
      const inserted = await client.query<EventRow>(
        `INSERT INTO tracking_events (
           id, container_id, source, occurred_at, received_at, payload, processing_status, actor_user_id
         ) VALUES (
           $1::uuid, $2::uuid, 'manual', $3::timestamptz, clock_timestamp(), $4::jsonb, 'Received', $5::uuid
         )
         RETURNING id,
                   container_id AS "containerId",
                   source,
                   occurred_at AS "occurredAt",
                   received_at AS "receivedAt",
                   payload,
                   processing_status AS "processingStatus",
                   created_at AS "createdAt",
                   actor_user_id AS "actorUserId"`,
        [id, input.containerId, input.occurredAt, JSON.stringify(input.payload), actorUserId],
      );
      const row = inserted.rows[0];
      if (!row) {
        throw commandFailure(NOT_FOUND);
      }
      await enqueueValidation(client, row.id);
      return present(row);
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw error;
      }
      if (isPgError(error, "23503")) {
        throw commandFailure(NOT_FOUND);
      }
      throw error;
    }
  }

  private async command<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      throw error;
    }
  }
}

function present(row: EventRow): TrackingEventResponse {
  return {
    id: row.id,
    containerId: row.containerId,
    source: "manual",
    occurredAt: instant(row.occurredAt),
    receivedAt: instant(row.receivedAt),
    payload: row.payload,
    processingStatus: "Received",
    createdAt: instant(row.createdAt),
    actorUserId: row.actorUserId,
  };
}

function instant(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
