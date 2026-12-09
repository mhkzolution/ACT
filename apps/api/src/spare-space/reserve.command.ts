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
} from "./idempotency";
import { duplicateReserveLine, reserveFingerprint, type ReserveLine } from "./reserve.fingerprint";

const ALREADY_RESERVED = { statusCode: 409, message: "Spare Booking already has allocations" };
const POOL_LINKED = { statusCode: 409, message: "Monthly Pool is linked to another Spare Booking" };
const BOOKING_LINKED = { statusCode: 409, message: "Spare Booking is linked to another Monthly Pool" };
const INSUFFICIENT = { statusCode: 409, message: "Insufficient available quantity" };
const ALLOCATION_EXISTS = { statusCode: 409, message: "Allocation already exists" };
const CANCELLED = { statusCode: 409, message: "Spare Booking is cancelled" };
const BOOKING_MISSING = { statusCode: 404, message: "Spare Booking not found" };
const POOL_MISSING = { statusCode: 404, message: "Monthly Pool not found" };
const VOYAGE_MISSING = { statusCode: 404, message: "Voyage not found" };
const CARRIER_MISMATCH = { statusCode: 409, message: "Voyage carrier does not match the Monthly Pool carrier" };

export type ReserveResult = {
  spareBookingId: string;
  monthlyPoolId: string;
  destinationId: string;
  allocations: Array<{
    id: string;
    voyageId: string;
    voyageNumber: string;
    containerType: string;
    quantity: number;
    status: "reserved";
  }>;
};

@Injectable()
export class ReserveService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async reserve(
    bookingId: string,
    userId: string,
    idempotencyKey: string,
    input: { monthlyPoolId: string; lines: ReserveLine[] },
  ): Promise<ReserveResult> {
    if (duplicateReserveLine(input.lines)) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    const fingerprint = reserveFingerprint({
      userId,
      resourceId: bookingId,
      monthlyPoolId: input.monthlyPoolId,
      lines: input.lines,
    });
    try {
      return await withIdempotency(this.pool, {
        userId,
        operation: "reserve",
        key: idempotencyKey,
        fingerprint,
        resourceId: bookingId,
      }, (client) => executeReserve(client, bookingId, userId, input));
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      throw error;
    }
  }
}

async function executeReserve(
  client: pg.PoolClient,
  bookingId: string,
  userId: string,
  input: { monthlyPoolId: string; lines: ReserveLine[] },
): Promise<ReserveResult> {
  const lines = [...input.lines].sort((left, right) => {
    const voyage = left.voyageId.toLowerCase().localeCompare(right.voyageId.toLowerCase());
    return voyage === 0 ? left.containerType.localeCompare(right.containerType) : voyage;
  });
  const pool = await client.query<{ id: string; destination_id: string }>(
    `SELECT id, destination_id FROM monthly_pools WHERE id = $1::uuid FOR UPDATE`,
    [input.monthlyPoolId],
  );
  const poolRow = pool.rows[0];
  if (!poolRow) {
    throw commandFailure(POOL_MISSING);
  }
  const types = [...new Set(lines.map((line) => line.containerType))].sort(byContainerType);
  await lockRows(
    client,
    `SELECT container_type
     FROM monthly_pool_quantities
     WHERE monthly_pool_id = $1::uuid
       AND container_type = ANY($2::text[])
     ORDER BY CASE container_type WHEN '20GP' THEN 1 WHEN '40DC' THEN 2 WHEN '40HC' THEN 3 ELSE 4 END
     FOR UPDATE`,
    [input.monthlyPoolId, types],
    "QUANTITY_LOCK_TIMEOUT",
    "Quantity lock timed out",
  );
  const booking = await client.query<{ id: string; monthly_pool_id: string | null; cancelled_at: Date | null }>(
    `SELECT id, monthly_pool_id, cancelled_at FROM spare_bookings WHERE id = $1::uuid FOR UPDATE`,
    [bookingId],
  );
  const bookingRow = booking.rows[0];
  if (!bookingRow) {
    throw commandFailure(BOOKING_MISSING);
  }
  if (bookingRow.cancelled_at) {
    throw commandFailure(CANCELLED);
  }
  if (bookingRow.monthly_pool_id && bookingRow.monthly_pool_id !== poolRow.id) {
    throw commandFailure(BOOKING_LINKED);
  }
  const allocations = await lockRows<{
    id: string;
    spare_booking_id: string;
    voyage_id: string;
    container_type: string;
    quantity: number;
    status: string;
  }>(
    client,
    `SELECT id, spare_booking_id, voyage_id, container_type, quantity, status
     FROM allocations
     WHERE monthly_pool_id = $1::uuid
     ORDER BY id
     FOR UPDATE`,
    [input.monthlyPoolId],
    "ALLOCATION_LOCK_TIMEOUT",
    "Allocation lock timed out",
  );
  if (allocations.rows.some((row) => row.spare_booking_id === bookingRow.id)) {
    throw commandFailure(ALREADY_RESERVED);
  }
  const otherBooking = await client.query(
    `SELECT id FROM spare_bookings WHERE monthly_pool_id = $1::uuid AND id <> $2::uuid`,
    [input.monthlyPoolId, bookingId],
  );
  if (otherBooking.rows.length > 0) {
    throw commandFailure(POOL_LINKED);
  }
  const voyages = await client.query<{ id: string; voyage_number: string }>(
    `SELECT id, voyage_number FROM voyages WHERE id = ANY($1::uuid[])`,
    [lines.map((line) => line.voyageId)],
  );
  const voyageNumbers = new Map(voyages.rows.map((row) => [row.id, row.voyage_number]));
  if (voyages.rows.length !== new Set(lines.map((line) => line.voyageId.toLowerCase())).size) {
    throw commandFailure(VOYAGE_MISSING);
  }
  const carrierMismatch = await client.query(
    `SELECT v.id
     FROM voyages v
     JOIN vessels s ON s.id = v.vessel_id
     JOIN monthly_pools p ON p.id = $2::uuid
     WHERE v.id = ANY($1::uuid[])
       AND s.carrier_id <> p.carrier_id`,
    [lines.map((line) => line.voyageId), input.monthlyPoolId],
  );
  if (carrierMismatch.rows.length > 0) {
    throw commandFailure(CARRIER_MISMATCH);
  }
  const agreed = await client.query<{ container_type: string; agreed_quantity: number }>(
    `SELECT container_type, agreed_quantity
     FROM monthly_pool_quantities
     WHERE monthly_pool_id = $1::uuid`,
    [input.monthlyPoolId],
  );
  const agreedByType = new Map(agreed.rows.map((row) => [row.container_type, Number(row.agreed_quantity)]));
  const active = new Map<string, number>();
  for (const row of allocations.rows) {
    if (row.status === "reserved" || row.status === "confirmed") {
      active.set(row.container_type, (active.get(row.container_type) ?? 0) + Number(row.quantity));
    }
  }
  const requested = new Map<string, number>();
  for (const line of lines) {
    const identity = `${line.voyageId.toLowerCase()}|${line.containerType}`;
    if (allocations.rows.some((row) => `${row.voyage_id}|${row.container_type}` === identity)) {
      throw commandFailure(ALLOCATION_EXISTS);
    }
    requested.set(line.containerType, (requested.get(line.containerType) ?? 0) + line.quantity);
  }
  for (const [containerType, quantity] of requested) {
    const available = (agreedByType.get(containerType) ?? 0) - (active.get(containerType) ?? 0);
    if (quantity > available) {
      throw commandFailure(INSUFFICIENT);
    }
  }
  if (!bookingRow.monthly_pool_id) {
    try {
      await client.query(
        `UPDATE spare_bookings
         SET monthly_pool_id = $1::uuid, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2::uuid AND monthly_pool_id IS NULL`,
        [input.monthlyPoolId, bookingId],
      );
    } catch (error) {
      if (isPgError(error, "23505")) {
        throw commandFailure(POOL_LINKED);
      }
      throw error;
    }
  }
  const created: ReserveResult["allocations"] = [];
  for (const line of lines) {
    let inserted: { rows: Array<{ id: string }> };
    try {
      inserted = await client.query<{ id: string }>(
        `INSERT INTO allocations (spare_booking_id, monthly_pool_id, voyage_id, container_type, quantity, status)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'reserved')
         RETURNING id`,
        [bookingId, input.monthlyPoolId, line.voyageId, line.containerType, line.quantity],
      );
    } catch (error) {
      if (isPgError(error, "23505")) {
        throw commandFailure(ALLOCATION_EXISTS);
      }
      throw error;
    }
    const allocationId = inserted.rows[0]?.id;
    if (!allocationId) {
      throw new Error("allocation insert did not return an id");
    }
    await client.query(
      `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id)
       VALUES ($1::uuid, 'reserved', $2, $3::uuid)`,
      [allocationId, line.quantity, userId],
    );
    created.push({
      id: allocationId,
      voyageId: line.voyageId.toLowerCase(),
      voyageNumber: voyageNumbers.get(line.voyageId.toLowerCase()) ?? "",
      containerType: line.containerType,
      quantity: line.quantity,
      status: "reserved",
    });
  }
  return {
    spareBookingId: bookingRow.id,
    monthlyPoolId: poolRow.id,
    destinationId: poolRow.destination_id,
    allocations: created,
  };
}

function byContainerType(left: string, right: string): number {
  return containerOrder(left) - containerOrder(right);
}

function containerOrder(value: string): number {
  if (value === "20GP") return 1;
  if (value === "40DC") return 2;
  if (value === "40HC") return 3;
  return 4;
}
