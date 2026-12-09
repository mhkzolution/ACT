import { BadRequestException, Injectable, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  isPgError,
  lockRows,
  withIdempotency,
} from "../spare-space/idempotency";
import { voyageReplacementFingerprint } from "../spare-space/reserve.fingerprint";

const TYPE_ORDER = `ORDER BY monthly_pool_id, CASE container_type WHEN '20GP' THEN 1 WHEN '40DC' THEN 2 WHEN '40HC' THEN 3 ELSE 4 END`;
const EMPTY = { statusCode: 409, message: "Voyage has no allocations" };
const VERSION = { statusCode: 409, message: "Version conflict" };
const MISSING = { statusCode: 404, message: "Voyage not found" };
const CARRIER = { statusCode: 409, message: "Voyage carrier does not match the Monthly Pool carrier" };
const COLLISION = { statusCode: 409, message: "Allocation already exists for the target voyage" };
const CHANGED = { statusCode: 409, message: "Allocations changed before the replacement completed", code: "CHANGED" };

class RestartLockOrder extends Error {}

type AllocationRow = {
  id: string;
  spare_booking_id: string;
  monthly_pool_id: string;
  container_type: string;
  quantity: number;
  status: string;
  actual_booking_id: string | null;
  released_at: Date | null;
};

export type VoyageReplacementResult = {
  sourceVoyageId: string;
  targetVoyageId: string;
  allocations: Array<{
    id: string;
    voyageId: string;
    monthlyPoolId: string;
    spareBookingId: string;
    containerType: string;
    quantity: number;
    status: string;
    actualBookingId: string | null;
    releasedAt: string | null;
  }>;
};

@Injectable()
export class VoyageReplacementService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async replace(
    sourceVoyageId: string,
    userId: string,
    idempotencyKey: string,
    input: { targetVoyageId: string; reason: string; version: number },
  ): Promise<VoyageReplacementResult> {
    if (sourceVoyageId.toLowerCase() === input.targetVoyageId.toLowerCase()) {
      throw new BadRequestException({ statusCode: 400, message: "Source and target voyage must differ" });
    }
    try {
      return await this.withRestart(() => withIdempotency(this.pool, {
        userId,
        operation: "voyage_replacement",
        key: idempotencyKey,
        resourceId: sourceVoyageId,
        fingerprint: voyageReplacementFingerprint({
          userId,
          resourceId: sourceVoyageId,
          targetVoyageId: input.targetVoyageId,
          reason: input.reason,
          version: input.version,
        }),
      }, (client) => executeReplacement(client, sourceVoyageId, userId, idempotencyKey, input)));
    } catch (error) {
      if (error instanceof RestartLockOrder) {
        throw commandHttpException(commandFailure(CHANGED));
      }
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      throw error;
    }
  }

  private async withRestart(work: () => Promise<VoyageReplacementResult>): Promise<VoyageReplacementResult> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof RestartLockOrder)) {
          throw error;
        }
      }
    }
    throw new RestartLockOrder();
  }
}

async function executeReplacement(
  client: pg.PoolClient,
  sourceVoyageId: string,
  userId: string,
  idempotencyKey: string,
  input: { targetVoyageId: string; reason: string; version: number },
): Promise<VoyageReplacementResult> {
  const pools = await client.query<{ id: string }>(
    `SELECT DISTINCT monthly_pool_id AS id FROM allocations WHERE voyage_id = $1::uuid ORDER BY 1`,
    [sourceVoyageId],
  );
  const poolIds = pools.rows.map((row) => row.id);
  if (poolIds.length > 0) {
    await lockRows(client, `SELECT id FROM monthly_pools WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [poolIds], "QUANTITY_LOCK_TIMEOUT", "Monthly Pool lock timed out");
    await lockRows(
      client,
      `SELECT monthly_pool_id, container_type FROM monthly_pool_quantities WHERE monthly_pool_id = ANY($1::uuid[]) ${TYPE_ORDER} FOR UPDATE`,
      [poolIds],
      "QUANTITY_LOCK_TIMEOUT",
      "Monthly Pool quantity lock timed out",
    );
    const again = await client.query<{ id: string }>(
      `SELECT DISTINCT monthly_pool_id AS id FROM allocations WHERE voyage_id = $1::uuid ORDER BY 1`,
      [sourceVoyageId],
    );
    if (again.rows.some((row) => !poolIds.includes(row.id))) {
      throw new RestartLockOrder();
    }
    const spareIds = await client.query<{ id: string }>(
      `SELECT DISTINCT spare_booking_id AS id FROM allocations WHERE voyage_id = $1::uuid ORDER BY 1`,
      [sourceVoyageId],
    );
    await lockRows(
      client,
      `SELECT id FROM spare_bookings WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
      [spareIds.rows.map((row) => row.id)],
      "ALLOCATION_LOCK_TIMEOUT",
      "Spare Booking lock timed out",
    );
  }
  const locked = await lockRows<AllocationRow>(
    client,
    `SELECT id, spare_booking_id, monthly_pool_id, container_type, quantity, status, actual_booking_id, released_at
     FROM allocations WHERE voyage_id = $1::uuid ORDER BY id FOR UPDATE`,
    [sourceVoyageId],
    "ALLOCATION_LOCK_TIMEOUT",
    "Allocation lock timed out",
  );
  if (locked.rows.some((row) => !poolIds.includes(row.monthly_pool_id))) {
    throw new RestartLockOrder();
  }
  const voyages = await lockRows<{ id: string; version: number; carrier_id: string }>(
    client,
    `SELECT v.id, v.version, s.carrier_id
     FROM voyages v
     JOIN vessels s ON s.id = v.vessel_id
     WHERE v.id = ANY($1::uuid[])
     ORDER BY v.id
     FOR UPDATE OF v`,
    [[sourceVoyageId, input.targetVoyageId]],
    "ALLOCATION_LOCK_TIMEOUT",
    "Voyage lock timed out",
  );
  const source = voyages.rows.find((row) => row.id === sourceVoyageId);
  const target = voyages.rows.find((row) => row.id === input.targetVoyageId);
  if (!source || !target) {
    throw commandFailure(MISSING);
  }
  if (Number(source.version) !== input.version) {
    throw commandFailure(VERSION);
  }
  if (locked.rows.length === 0) {
    throw commandFailure(EMPTY);
  }
  const mismatch = await client.query(
    `SELECT id FROM monthly_pools WHERE id = ANY($1::uuid[]) AND carrier_id <> $2::uuid`,
    [poolIds, target.carrier_id],
  );
  if (mismatch.rows.length > 0) {
    throw commandFailure(CARRIER);
  }
  const collision = await client.query(
    `SELECT a.id
     FROM allocations a
     JOIN allocations other
       ON other.monthly_pool_id = a.monthly_pool_id
      AND other.container_type = a.container_type
      AND other.voyage_id = $2::uuid
      AND other.id <> a.id
     WHERE a.id = ANY($1::uuid[])
     LIMIT 1`,
    [locked.rows.map((row) => row.id), input.targetVoyageId],
  );
  if (collision.rows.length > 0) {
    throw commandFailure(COLLISION);
  }
  const ids = locked.rows.map((row) => row.id);
  let updated: pg.QueryResult;
  try {
    updated = await client.query(
      `UPDATE allocations SET voyage_id = $2::uuid WHERE id = ANY($1::uuid[]) AND voyage_id = $3::uuid`,
      [ids, input.targetVoyageId, sourceVoyageId],
    );
  } catch (error) {
    if (isPgError(error, "23505")) {
      throw commandFailure(COLLISION);
    }
    throw error;
  }
  if (updated.rowCount !== ids.length) {
    throw new RestartLockOrder();
  }
  await client.query(
    `INSERT INTO allocation_voyage_replacements
      (allocation_id, previous_voyage_id, new_voyage_id, reason, actor_user_id, idempotency_key)
     SELECT moved.allocation_id, $2::uuid, $3::uuid, $4, $5::uuid, $6
     FROM unnest($1::uuid[]) AS moved(allocation_id)`,
    [ids, sourceVoyageId, input.targetVoyageId, input.reason, userId, idempotencyKey],
  );
  return {
    sourceVoyageId,
    targetVoyageId: input.targetVoyageId,
    allocations: locked.rows.map((row) => ({
      id: row.id,
      voyageId: input.targetVoyageId,
      monthlyPoolId: row.monthly_pool_id,
      spareBookingId: row.spare_booking_id,
      containerType: row.container_type,
      quantity: Number(row.quantity),
      status: row.status,
      actualBookingId: row.actual_booking_id,
      releasedAt: row.released_at ? row.released_at.toISOString() : null,
    })),
  };
}
