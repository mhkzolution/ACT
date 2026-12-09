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
import { confirmFingerprint } from "./reserve.fingerprint";

const NONE = { statusCode: 409, message: "Spare Booking has no reserved allocations" };
const NOT_RESERVED = { statusCode: 409, message: "Spare Booking has allocations that are not reserved" };
const CANCELLED = { statusCode: 409, message: "Spare Booking is cancelled" };
const BOOKING_MISSING = { statusCode: 404, message: "Spare Booking not found" };
const POOL_MISSING = { statusCode: 404, message: "Monthly Pool not found" };
const CONTAINER_TYPES = ["20GP", "40DC", "40HC"] as const;

export type ConfirmQuantity = {
  containerType: (typeof CONTAINER_TYPES)[number];
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

export type ConfirmResult = {
  spareBookingId: string;
  monthlyPoolId: string;
  allocations: Array<{
    id: string;
    voyageId: string;
    voyageNumber: string;
    containerType: string;
    quantity: number;
    status: "confirmed";
  }>;
  quantities: ConfirmQuantity[];
};

class RestartLockOrder extends Error {}

@Injectable()
export class ConfirmService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async confirm(bookingId: string, userId: string, idempotencyKey: string): Promise<ConfirmResult> {
    const fingerprint = confirmFingerprint({ userId, resourceId: bookingId });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        return await withIdempotency(this.pool, {
          userId,
          operation: "confirm",
          key: idempotencyKey,
          fingerprint,
          resourceId: bookingId,
        }, (client) => executeConfirm(client, bookingId, userId));
      } catch (error) {
        if (error instanceof RestartLockOrder && attempt < 3) {
          continue;
        }
        if (error instanceof CommandFailure) {
          throw commandHttpException(error);
        }
        throw error;
      }
    }
    throw commandHttpException(commandFailure(NONE));
  }
}

async function executeConfirm(client: pg.PoolClient, bookingId: string, userId: string): Promise<ConfirmResult> {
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
    throw commandFailure(CANCELLED);
  }
  if (!bookingRow.monthly_pool_id) {
    throw commandFailure(NONE);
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
  if (allocations.rows.length === 0) {
    throw commandFailure(NONE);
  }
  if (allocations.rows.some((row) => row.status !== "reserved")) {
    throw commandFailure(NOT_RESERVED);
  }
  const confirmed = [];
  for (const row of allocations.rows) {
    const updated = await client.query(
      `UPDATE allocations SET status = 'confirmed' WHERE id = $1::uuid AND status = 'reserved'`,
      [row.id],
    );
    if (updated.rowCount !== 1) {
      throw commandFailure(NOT_RESERVED);
    }
    await client.query(
      `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id)
       VALUES ($1::uuid, 'confirmed', $2, $3::uuid)`,
      [row.id, row.quantity, userId],
    );
    confirmed.push({
      id: row.id,
      voyageId: row.voyage_id,
      voyageNumber: row.voyage_number,
      containerType: row.container_type,
      quantity: Number(row.quantity),
      status: "confirmed" as const,
    });
  }
  const agreed = await client.query<{ container_type: string; agreed_quantity: number }>(
    `SELECT container_type, agreed_quantity FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid`,
    [bookingRow.monthly_pool_id],
  );
  const agreedByType = new Map(agreed.rows.map((row) => [row.container_type, Number(row.agreed_quantity)]));
  const reservedByType = new Map<string, number>();
  const confirmedByType = new Map<string, number>();
  for (const row of confirmed) {
    confirmedByType.set(row.containerType, (confirmedByType.get(row.containerType) ?? 0) + row.quantity);
  }
  return {
    spareBookingId: bookingRow.id,
    monthlyPoolId: bookingRow.monthly_pool_id,
    allocations: confirmed,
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
