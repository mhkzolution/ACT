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
import { cancelFingerprint } from "./reserve.fingerprint";

const ALREADY = { statusCode: 409, message: "Spare Booking is already cancelled" };
const NOT_RESERVED = { statusCode: 409, message: "Spare Booking has allocations that are not reserved" };
const BOOKING_MISSING = { statusCode: 404, message: "Spare Booking not found" };
const POOL_MISSING = { statusCode: 404, message: "Monthly Pool not found" };
const CHANGED = { statusCode: 409, message: "Spare Booking changed before cancellation" };
const CONTAINER_TYPES = ["20GP", "40DC", "40HC"] as const;

export type CancelQuantity = {
  containerType: (typeof CONTAINER_TYPES)[number];
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

export type CancelResult = {
  spareBookingId: string;
  monthlyPoolId: string | null;
  cancelledAt: string;
  cancelReason: string;
  allocations: Array<{
    id: string;
    voyageId: string;
    voyageNumber: string;
    containerType: string;
    quantity: number;
    status: "released";
  }>;
  quantities: CancelQuantity[];
};

class RestartLockOrder extends Error {}

@Injectable()
export class CancelService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async cancel(bookingId: string, userId: string, idempotencyKey: string, reason: string): Promise<CancelResult> {
    const fingerprint = cancelFingerprint({ userId, resourceId: bookingId, reason });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        return await withIdempotency(this.pool, {
          userId,
          operation: "spare_booking_cancel",
          key: idempotencyKey,
          fingerprint,
          resourceId: bookingId,
        }, (client) => executeCancel(client, bookingId, userId, reason));
      } catch (error) {
        if (error instanceof RestartLockOrder && attempt < 3) {
          continue;
        }
        if (error instanceof RestartLockOrder) {
          throw commandHttpException(commandFailure(CHANGED));
        }
        if (error instanceof CommandFailure) {
          throw commandHttpException(error);
        }
        throw error;
      }
    }
    throw commandHttpException(commandFailure(CHANGED));
  }
}

async function executeCancel(
  client: pg.PoolClient,
  bookingId: string,
  userId: string,
  reason: string,
): Promise<CancelResult> {
  const peeked = await client.query<{ id: string; monthly_pool_id: string | null }>(
    `SELECT id, monthly_pool_id FROM spare_bookings WHERE id = $1::uuid`,
    [bookingId],
  );
  if (!peeked.rows[0]) {
    throw commandFailure(BOOKING_MISSING);
  }
  const peekedPoolId = peeked.rows[0].monthly_pool_id;
  if (peekedPoolId) {
    const pool = await client.query<{ id: string }>(
      `SELECT id FROM monthly_pools WHERE id = $1::uuid FOR UPDATE`,
      [peekedPoolId],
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
      [peekedPoolId],
      "QUANTITY_LOCK_TIMEOUT",
      "Quantity lock timed out",
    );
  }
  const booking = await client.query<{ id: string; monthly_pool_id: string | null; cancelled_at: Date | null }>(
    `SELECT id, monthly_pool_id, cancelled_at FROM spare_bookings WHERE id = $1::uuid FOR UPDATE`,
    [bookingId],
  );
  const bookingRow = booking.rows[0];
  if (!bookingRow) {
    throw commandFailure(BOOKING_MISSING);
  }
  if (!peekedPoolId && bookingRow.monthly_pool_id) {
    throw new RestartLockOrder("Monthly Pool was linked before its row was locked");
  }
  if (bookingRow.cancelled_at) {
    throw commandFailure(ALREADY);
  }
  const allocations = await lockRows<{
    id: string;
    voyage_id: string;
    voyage_number: string;
    container_type: string;
    quantity: number;
    status: string;
    actual_booking_id: string | null;
  }>(
    client,
    `SELECT a.id, a.voyage_id, v.voyage_number, a.container_type, a.quantity, a.status, a.actual_booking_id
     FROM allocations a
     JOIN voyages v ON v.id = a.voyage_id
     WHERE a.spare_booking_id = $1::uuid
     ORDER BY a.id
     FOR UPDATE OF a`,
    [bookingId],
    "ALLOCATION_LOCK_TIMEOUT",
    "Allocation lock timed out",
  );
  if (allocations.rows.some((row) => row.status !== "reserved")) {
    throw commandFailure(NOT_RESERVED);
  }
  const cancelled = await client.query<{ cancelled_at: Date }>(
    `UPDATE spare_bookings
     SET cancelled_at = CURRENT_TIMESTAMP, cancel_reason = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1::uuid AND cancelled_at IS NULL
     RETURNING cancelled_at`,
    [bookingId, reason],
  );
  const cancelledAt = cancelled.rows[0]?.cancelled_at;
  if (cancelled.rowCount !== 1 || !cancelledAt) {
    throw commandFailure(ALREADY);
  }
  const released = [];
  for (const row of allocations.rows) {
    const updated = await client.query(
      `UPDATE allocations
       SET status = 'released', released_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid AND status = 'reserved'`,
      [row.id],
    );
    if (updated.rowCount !== 1) {
      throw commandFailure(NOT_RESERVED);
    }
    await client.query(
      `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id, reason)
       VALUES ($1::uuid, 'released', $2, $3::uuid, $4)`,
      [row.id, row.quantity, userId, reason],
    );
    released.push({
      id: row.id,
      voyageId: row.voyage_id,
      voyageNumber: row.voyage_number,
      containerType: row.container_type,
      quantity: Number(row.quantity),
      status: "released" as const,
    });
  }
  return {
    spareBookingId: bookingRow.id,
    monthlyPoolId: bookingRow.monthly_pool_id,
    cancelledAt: cancelledAt.toISOString(),
    cancelReason: reason,
    allocations: released,
    quantities: await quantities(client, bookingRow.monthly_pool_id),
  };
}

async function quantities(client: pg.PoolClient, poolId: string | null): Promise<CancelQuantity[]> {
  if (!poolId) {
    return CONTAINER_TYPES.map((containerType) => ({
      containerType,
      agreedQuantity: 0,
      reservedQuantity: 0,
      confirmedQuantity: 0,
      availableQuantity: 0,
    }));
  }
  const agreed = await client.query<{ container_type: string; agreed_quantity: number }>(
    `SELECT container_type, agreed_quantity FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid`,
    [poolId],
  );
  const active = await client.query<{ container_type: string; status: string; quantity: number }>(
    `SELECT container_type, status, SUM(quantity)::int AS quantity
     FROM allocations
     WHERE monthly_pool_id = $1::uuid AND status IN ('reserved', 'confirmed')
     GROUP BY container_type, status`,
    [poolId],
  );
  const agreedByType = new Map(agreed.rows.map((row) => [row.container_type, Number(row.agreed_quantity)]));
  const reservedByType = new Map<string, number>();
  const confirmedByType = new Map<string, number>();
  for (const row of active.rows) {
    const target = row.status === "confirmed" ? confirmedByType : reservedByType;
    target.set(row.container_type, Number(row.quantity));
  }
  return CONTAINER_TYPES.map((containerType) => {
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
  });
}
