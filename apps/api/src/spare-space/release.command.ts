import { Injectable, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  lockRows,
  withIdempotency,
} from "./idempotency";
import { releaseFingerprint } from "./reserve.fingerprint";

const MISSING = { statusCode: 404, message: "Allocation not found" };
const ALREADY = { statusCode: 409, message: "Allocation is already released" };
const UNSUPPORTED = { statusCode: 409, message: "Allocation cannot be released" };
const POOL_MISSING = { statusCode: 404, message: "Monthly Pool not found" };
const BOOKING_MISSING = { statusCode: 404, message: "Spare Booking not found" };
const CONTAINER_TYPES = ["20GP", "40DC", "40HC"] as const;

export type ReleaseQuantity = {
  containerType: (typeof CONTAINER_TYPES)[number];
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

export type ReleaseResult = {
  id: string;
  spareBookingId: string;
  monthlyPoolId: string;
  voyageId: string;
  voyageNumber: string;
  containerType: string;
  quantity: number;
  status: "released";
  releasedAt: string;
  quantities: ReleaseQuantity[];
};

@Injectable()
export class ReleaseService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async release(allocationId: string, userId: string, idempotencyKey: string): Promise<ReleaseResult> {
    try {
      return await withIdempotency(this.pool, {
        userId,
        operation: "release",
        key: idempotencyKey,
        fingerprint: releaseFingerprint({ userId, resourceId: allocationId }),
        resourceId: allocationId,
      }, (client) => executeRelease(client, allocationId, userId));
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      throw error;
    }
  }
}

async function executeRelease(client: pg.PoolClient, allocationId: string, userId: string): Promise<ReleaseResult> {
  const peeked = await client.query<{ id: string; monthly_pool_id: string; spare_booking_id: string }>(
    `SELECT id, monthly_pool_id, spare_booking_id FROM allocations WHERE id = $1::uuid`,
    [allocationId],
  );
  const peek = peeked.rows[0];
  if (!peek) {
    throw commandFailure(MISSING);
  }
  const pool = await client.query<{ id: string }>(
    `SELECT id FROM monthly_pools WHERE id = $1::uuid FOR UPDATE`,
    [peek.monthly_pool_id],
  );
  if (!pool.rows[0]) {
    throw commandFailure(POOL_MISSING);
  }
  await lockRows(
    client,
    `SELECT container_type
     FROM monthly_pool_quantities
     WHERE monthly_pool_id = $1::uuid
     ORDER BY CASE container_type WHEN '20GP' THEN 1 WHEN '40DC' THEN 2 WHEN '40HC' THEN 3 ELSE 4 END
     FOR UPDATE`,
    [peek.monthly_pool_id],
    "QUANTITY_LOCK_TIMEOUT",
    "Quantity lock timed out",
  );
  const booking = await client.query<{ id: string }>(
    `SELECT id FROM spare_bookings WHERE id = $1::uuid FOR UPDATE`,
    [peek.spare_booking_id],
  );
  if (!booking.rows[0]) {
    throw commandFailure(BOOKING_MISSING);
  }
  const locked = await lockRows<{
    id: string;
    spare_booking_id: string;
    monthly_pool_id: string;
    voyage_id: string;
    voyage_number: string;
    container_type: string;
    quantity: number;
    status: string;
    actual_booking_id: string | null;
  }>(
    client,
    `SELECT a.id, a.spare_booking_id, a.monthly_pool_id, a.voyage_id, v.voyage_number,
            a.container_type, a.quantity, a.status, a.actual_booking_id
     FROM allocations a
     JOIN voyages v ON v.id = a.voyage_id
     WHERE a.id = $1::uuid
     ORDER BY a.id
     FOR UPDATE OF a`,
    [allocationId],
    "ALLOCATION_LOCK_TIMEOUT",
    "Allocation lock timed out",
  );
  const row = locked.rows[0];
  if (!row) {
    throw commandFailure(MISSING);
  }
  if (row.status === "released") {
    throw commandFailure(ALREADY);
  }
  if (row.status !== "reserved" && row.status !== "confirmed") {
    throw commandFailure(UNSUPPORTED);
  }
  const updated = await client.query<{ released_at: Date }>(
    `UPDATE allocations
     SET status = 'released', released_at = CURRENT_TIMESTAMP
     WHERE id = $1::uuid AND status IN ('reserved', 'confirmed')
     RETURNING released_at`,
    [row.id],
  );
  const releasedAt = updated.rows[0]?.released_at;
  if (updated.rowCount !== 1 || !releasedAt) {
    throw commandFailure(UNSUPPORTED);
  }
  await client.query(
    `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id)
     VALUES ($1::uuid, 'released', $2, $3::uuid)`,
    [row.id, row.quantity, userId],
  );
  const agreed = await client.query<{ container_type: string; agreed_quantity: number }>(
    `SELECT container_type, agreed_quantity FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid`,
    [row.monthly_pool_id],
  );
  const active = await client.query<{ container_type: string; status: string; quantity: number }>(
    `SELECT container_type, status, SUM(quantity)::int AS quantity
     FROM allocations
     WHERE monthly_pool_id = $1::uuid AND status IN ('reserved', 'confirmed')
     GROUP BY container_type, status`,
    [row.monthly_pool_id],
  );
  const agreedByType = new Map(agreed.rows.map((item) => [item.container_type, Number(item.agreed_quantity)]));
  const reservedByType = new Map<string, number>();
  const confirmedByType = new Map<string, number>();
  for (const item of active.rows) {
    const target = item.status === "confirmed" ? confirmedByType : reservedByType;
    target.set(item.container_type, Number(item.quantity));
  }
  return {
    id: row.id,
    spareBookingId: row.spare_booking_id,
    monthlyPoolId: row.monthly_pool_id,
    voyageId: row.voyage_id,
    voyageNumber: row.voyage_number,
    containerType: row.container_type,
    quantity: Number(row.quantity),
    status: "released",
    releasedAt: releasedAt.toISOString(),
    quantities: CONTAINER_TYPES.map((containerType) => {
      const agreedQuantity = agreedByType.get(containerType) ?? 0;
      const reservedQuantity = reservedByType.get(containerType) ?? 0;
      const confirmedQuantity = confirmedByType.get(containerType) ?? 0;
      return {
        containerType,
        agreedQuantity,
        reservedQuantity,
        confirmedQuantity,
        availableQuantity: agreedQuantity - reservedQuantity - confirmedQuantity,
      };
    }),
  };
}
