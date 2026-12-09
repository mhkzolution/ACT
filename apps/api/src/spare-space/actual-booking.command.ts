import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import { PrismaService } from "../prisma/prisma.service";
import {
  commandFailure,
  commandHttpException,
  isPgError,
  lockRows,
  withIdempotency,
} from "./idempotency";
import { quantitiesMatch } from "./actual-booking.rules";
import {
  actualBookingCancelFingerprint,
  actualBookingLinkFingerprint,
  actualBookingReduceFingerprint,
  actualBookingUpdateFingerprint,
} from "./reserve.fingerprint";

const MISSING = { statusCode: 404, message: "Actual Booking not found" };
const ALLOCATION_MISSING = { statusCode: 404, message: "Allocation not found" };
const POOL_MISSING = { statusCode: 404, message: "Monthly Pool not found" };
const NOT_ELIGIBLE = { statusCode: 409, message: "Allocation cannot be linked" };
const MISMATCH = { statusCode: 409, message: "Container type and quantity must match the Allocation" };
const ALREADY_CANCELLED = { statusCode: 409, message: "Actual Booking is already cancelled" };
const SPARE_CANCELLED = { statusCode: 409, message: "Spare Booking is already cancelled" };
const CHANGED = { statusCode: 409, message: "Actual Booking changed before the command completed" };
const NOT_LINKED = { statusCode: 409, message: "Actual Booking has no linked Allocation" };
const ALLOCATION_RELEASED = { statusCode: 409, message: "Allocation is already released" };
const CANNOT_REDUCE = { statusCode: 409, message: "Allocation cannot be reduced" };
const QUANTITY_MISMATCH = { statusCode: 409, message: "Actual Booking quantity and Allocation quantity must match before reduction" };
const NOT_LOWER = { statusCode: 409, message: "New quantity must be lower than the current quantity" };
const CONFIRM_ZERO = { statusCode: 400, message: "Invalid request" };
const TYPE_ORDER = `ORDER BY CASE container_type WHEN '20GP' THEN 1 WHEN '40DC' THEN 2 WHEN '40HC' THEN 3 ELSE 4 END`;

type BookingRow = {
  id: string;
  container_type: string;
  quantity: number;
  status: string;
  version: number;
  cancelled_at: Date | null;
};

class RestartLockOrder extends Error {}

@Injectable()
export class ActualBookingService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  constructor(private readonly prisma: PrismaService) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async create(actorUserId: string, input: { containerType: string; quantity: number }) {
    const row = await this.prisma.actualBooking.create({
      data: {
        containerType: input.containerType,
        quantity: input.quantity,
        createdByUserId: actorUserId,
        events: {
          create: {
            event: "created",
            containerType: input.containerType,
            quantity: input.quantity,
            actorUserId,
          },
        },
      },
      include: { allocation: { select: { id: true } } },
    });
    return toBooking(row);
  }

  async get(id: string) {
    const row = await this.prisma.actualBooking.findUnique({
      where: { id },
      include: {
        allocation: { select: { id: true, spareBookingId: true, status: true } },
        reductions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
    });
    if (!row) {
      throw new NotFoundException(MISSING);
    }
    return toBooking(row);
  }

  async eligibleAllocations(id: string) {
    const booking = await this.prisma.actualBooking.findUnique({ where: { id } });
    if (!booking) {
      throw new NotFoundException(MISSING);
    }
    if (booking.status !== "active") {
      return { items: [] };
    }
    const rows = await this.prisma.allocation.findMany({
      where: {
        status: "confirmed",
        actualBookingId: null,
        containerType: booking.containerType,
        quantity: booking.quantity,
      },
      include: { voyage: { select: { voyageNumber: true, etd: true } } },
      orderBy: { id: "asc" },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        spareBookingId: row.spareBookingId,
        voyageId: row.voyageId,
        voyageNumber: row.voyage.voyageNumber,
        etd: row.voyage.etd?.toISOString() ?? null,
        containerType: row.containerType,
        quantity: row.quantity,
        status: row.status,
      })),
    };
  }

  async update(id: string, actorUserId: string, key: string, input: { containerType: string; quantity: number }) {
    try {
      return await this.withRestart(() => withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "actual_booking_update",
        key,
        resourceId: id,
        fingerprint: actualBookingUpdateFingerprint({
          userId: actorUserId,
          resourceId: id,
          containerType: input.containerType,
          quantity: input.quantity,
        }),
      }, async (held) => this.executeUpdate(held, id, actorUserId, input)));
    } catch (error) {
      if (error instanceof RestartLockOrder) {
        throw commandHttpException(commandFailure(CHANGED));
      }
      throw error instanceof Error && "statusCode" in error ? commandHttpException(error as never) : error;
    }
  }

  async link(allocationId: string, actorUserId: string, key: string, actualBookingId: string) {
    try {
      return await withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "actual_booking_link",
        key,
        resourceId: allocationId,
        fingerprint: actualBookingLinkFingerprint({ userId: actorUserId, resourceId: allocationId, actualBookingId }),
      }, (client) => this.executeLink(client, allocationId, actualBookingId));
    } catch (error) {
      throw error instanceof Error && "statusCode" in error ? commandHttpException(error as never) : error;
    }
  }

  async reduce(
    id: string,
    actorUserId: string,
    key: string,
    input: { newQuantity: number; reason: string; version: number; confirmZero: boolean },
  ) {
    try {
      return await this.withRestart(() => withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "actual_booking_reduce",
        key,
        resourceId: id,
        fingerprint: actualBookingReduceFingerprint({
          userId: actorUserId,
          resourceId: id,
          newQuantity: input.newQuantity,
          reason: input.reason,
          version: input.version,
          confirmZero: input.confirmZero,
        }),
      }, (client) => this.executeReduce(client, id, actorUserId, input)));
    } catch (error) {
      if (error instanceof RestartLockOrder) {
        throw commandHttpException(commandFailure(CHANGED));
      }
      throw error instanceof Error && "statusCode" in error ? commandHttpException(error as never) : error;
    }
  }

  async cancel(id: string, actorUserId: string, key: string, reason: string) {
    try {
      return await this.withRestart(() => withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "actual_booking_cancel",
        key,
        resourceId: id,
        fingerprint: actualBookingCancelFingerprint({ userId: actorUserId, resourceId: id, reason }),
      }, (client) => this.executeCancel(client, id, actorUserId, reason)));
    } catch (error) {
      if (error instanceof RestartLockOrder) {
        throw commandHttpException(commandFailure(CHANGED));
      }
      throw error instanceof Error && "statusCode" in error ? commandHttpException(error as never) : error;
    }
  }

  private async withRestart(work: () => Promise<unknown>): Promise<unknown> {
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

  private async executeUpdate(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: { containerType: string; quantity: number },
  ) {
    const peek = await client.query<{ monthly_pool_id: string; spare_booking_id: string }>(
      `SELECT monthly_pool_id, spare_booking_id FROM allocations WHERE actual_booking_id = $1::uuid`,
      [id],
    );
    if (peek.rows[0]) {
      await this.lockPool(client, peek.rows[0].monthly_pool_id);
      await this.lockBooking(client, peek.rows[0].spare_booking_id);
      await lockRows(client, `SELECT id FROM allocations WHERE actual_booking_id = $1::uuid ORDER BY id FOR UPDATE`, [id], "ALLOCATION_LOCK_TIMEOUT", "Allocation lock timed out");
    }
    const booking = await this.lockActualBooking(client, id);
    const linked = await client.query<{ container_type: string; quantity: number; monthly_pool_id: string }>(
      `SELECT container_type, quantity, monthly_pool_id FROM allocations WHERE actual_booking_id = $1::uuid`,
      [id],
    );
    if (!peek.rows[0] && linked.rows[0]) {
      throw new RestartLockOrder();
    }
    const allocation = linked.rows[0];
    if (allocation && !quantitiesMatch(
      { containerType: allocation.container_type, quantity: Number(allocation.quantity) },
      input,
    )) {
      throw commandFailure(MISMATCH);
    }
    if (booking.container_type === input.containerType && Number(booking.quantity) === input.quantity) {
      return this.readBooking(client, id);
    }
    await client.query(
      `UPDATE actual_bookings
       SET container_type = $2, quantity = $3, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid`,
      [id, input.containerType, input.quantity],
    );
    await client.query(
      `INSERT INTO actual_booking_events (actual_booking_id, event, container_type, quantity, actor_user_id)
       VALUES ($1::uuid, 'updated', $2, $3, $4::uuid)`,
      [id, input.containerType, input.quantity, actorUserId],
    );
    return this.readBooking(client, id);
  }

  private async executeLink(client: pg.PoolClient, allocationId: string, actualBookingId: string) {
    const peek = await client.query<{ monthly_pool_id: string; spare_booking_id: string }>(
      `SELECT monthly_pool_id, spare_booking_id FROM allocations WHERE id = $1::uuid`,
      [allocationId],
    );
    const found = peek.rows[0];
    if (!found) {
      throw commandFailure(ALLOCATION_MISSING);
    }
    await this.lockPool(client, found.monthly_pool_id);
    await this.lockBooking(client, found.spare_booking_id);
    const allocation = await lockRows<{
      id: string;
      status: string;
      container_type: string;
      quantity: number;
      actual_booking_id: string | null;
      spare_booking_id: string;
    }>(
      client,
      `SELECT id, status, container_type, quantity, actual_booking_id, spare_booking_id
       FROM allocations WHERE id = $1::uuid FOR UPDATE`,
      [allocationId],
      "ALLOCATION_LOCK_TIMEOUT",
      "Allocation lock timed out",
    );
    const row = allocation.rows[0];
    if (!row) {
      throw commandFailure(ALLOCATION_MISSING);
    }
    await this.lockActualBooking(client, actualBookingId);
    const booking = (await client.query<BookingRow>(
      `SELECT id, container_type, quantity, status, version, cancelled_at FROM actual_bookings WHERE id = $1::uuid`,
      [actualBookingId],
    )).rows[0];
    if (!booking) {
      throw commandFailure(MISSING);
    }
    if (row.status !== "confirmed" || row.actual_booking_id) {
      throw commandFailure(NOT_ELIGIBLE);
    }
    if (booking.status !== "active") {
      throw commandFailure(ALREADY_CANCELLED);
    }
    const taken = await client.query(
      `SELECT id FROM allocations WHERE actual_booking_id = $1::uuid AND id <> $2::uuid`,
      [actualBookingId, allocationId],
    );
    if (taken.rows.length > 0) {
      throw commandFailure(NOT_ELIGIBLE);
    }
    if (!quantitiesMatch(
      { containerType: row.container_type, quantity: Number(row.quantity) },
      { containerType: booking.container_type, quantity: Number(booking.quantity) },
    )) {
      throw commandFailure(MISMATCH);
    }
    try {
      await client.query(
        `UPDATE allocations SET actual_booking_id = $2::uuid WHERE id = $1::uuid AND actual_booking_id IS NULL`,
        [allocationId, actualBookingId],
      );
    } catch (error) {
      if (isPgError(error, "23505") || isPgError(error, "23514")) {
        throw commandFailure(NOT_ELIGIBLE);
      }
      throw error;
    }
    return {
      allocationId: row.id,
      actualBookingId: booking.id,
      spareBookingId: row.spare_booking_id,
      containerType: row.container_type,
      quantity: Number(row.quantity),
      status: "confirmed" as const,
    };
  }

  private async executeCancel(client: pg.PoolClient, id: string, actorUserId: string, reason: string) {
    const peek = await client.query<{ monthly_pool_id: string; spare_booking_id: string }>(
      `SELECT monthly_pool_id, spare_booking_id FROM allocations WHERE actual_booking_id = $1::uuid`,
      [id],
    );
    const link = peek.rows[0];
    if (!link) {
      const booking = await this.lockActualBooking(client, id);
      const linkedNow = await client.query(
        `SELECT id FROM allocations WHERE actual_booking_id = $1::uuid`,
        [id],
      );
      if (linkedNow.rows.length > 0) {
        throw new RestartLockOrder();
      }
      if (booking.status !== "active") {
        throw commandFailure(ALREADY_CANCELLED);
      }
      await this.cancelOne(client, booking.id, actorUserId, reason, "user", null);
      return { actualBookingId: booking.id, spareBookingId: null, cancellationKind: "user" as const, reason, allocations: [] };
    }
    await this.lockPool(client, link.monthly_pool_id);
    await this.lockBooking(client, link.spare_booking_id);
    const allocations = await lockRows<{
      id: string;
      status: string;
      quantity: number;
      actual_booking_id: string | null;
      container_type: string;
      voyage_id: string;
    }>(
      client,
      `SELECT id, status, quantity, actual_booking_id, container_type, voyage_id
       FROM allocations
       WHERE spare_booking_id = $1::uuid
       ORDER BY id
       FOR UPDATE`,
      [link.spare_booking_id],
      "ALLOCATION_LOCK_TIMEOUT",
      "Allocation lock timed out",
    );
    const bookingIds = [...new Set(allocations.rows.flatMap((row) => row.actual_booking_id ? [row.actual_booking_id] : []))].sort();
    if (bookingIds.length > 0) {
      await client.query(
        `SELECT id FROM actual_bookings WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [bookingIds],
      );
    }
    const spare = await client.query<{ cancelled_at: Date | null }>(
      `SELECT cancelled_at FROM spare_bookings WHERE id = $1::uuid`,
      [link.spare_booking_id],
    );
    if (spare.rows[0]?.cancelled_at) {
      throw commandFailure(SPARE_CANCELLED);
    }
    const initiator = (await client.query<BookingRow>(
      `SELECT id, container_type, quantity, status, version, cancelled_at FROM actual_bookings WHERE id = $1::uuid`,
      [id],
    )).rows[0];
    if (!initiator) {
      throw commandFailure(MISSING);
    }
    if (initiator.status !== "active") {
      throw commandFailure(ALREADY_CANCELLED);
    }
    await this.cancelOne(client, initiator.id, actorUserId, reason, "user", null);
    for (const bookingId of bookingIds) {
      if (bookingId === initiator.id) {
        continue;
      }
      const other = (await client.query<BookingRow>(
        `SELECT id, container_type, quantity, status, version, cancelled_at FROM actual_bookings WHERE id = $1::uuid`,
        [bookingId],
      )).rows[0];
      if (other?.status === "active") {
        await this.cancelOne(client, other.id, actorUserId, reason, "system_cascade", initiator.id);
      }
    }
    const released = [];
    for (const allocation of allocations.rows) {
      if (allocation.status !== "reserved" && allocation.status !== "confirmed") {
        released.push({ id: allocation.id, status: allocation.status, quantity: Number(allocation.quantity) });
        continue;
      }
      const updated = await client.query(
        `UPDATE allocations
         SET status = 'released', released_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid AND status IN ('reserved', 'confirmed')`,
        [allocation.id],
      );
      if (updated.rowCount !== 1) {
        throw commandFailure(CHANGED);
      }
      await client.query(
        `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id, reason)
         VALUES ($1::uuid, 'released', $2, $3::uuid, $4)`,
        [allocation.id, allocation.quantity, actorUserId, reason],
      );
      released.push({ id: allocation.id, status: "released", quantity: Number(allocation.quantity) });
    }
    await client.query(
      `UPDATE spare_bookings
       SET cancelled_at = CURRENT_TIMESTAMP, cancel_reason = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid AND cancelled_at IS NULL`,
      [link.spare_booking_id, reason],
    );
    return {
      actualBookingId: initiator.id,
      spareBookingId: link.spare_booking_id,
      cancellationKind: "user" as const,
      reason,
      allocations: released,
    };
  }

  private async executeReduce(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: { newQuantity: number; reason: string; version: number; confirmZero: boolean },
  ) {
    if (input.confirmZero !== (input.newQuantity === 0)) {
      throw commandFailure(CONFIRM_ZERO);
    }
    const peek = await client.query<{ id: string; monthly_pool_id: string; spare_booking_id: string }>(
      `SELECT id, monthly_pool_id, spare_booking_id FROM allocations WHERE actual_booking_id = $1::uuid`,
      [id],
    );
    const link = peek.rows[0];
    if (!link) {
      const booking = await this.lockActualBooking(client, id);
      const linkedNow = await client.query(`SELECT id FROM allocations WHERE actual_booking_id = $1::uuid`, [id]);
      if (linkedNow.rows.length > 0) {
        throw new RestartLockOrder();
      }
      if (booking.status !== "active") {
        throw commandFailure(ALREADY_CANCELLED);
      }
      throw commandFailure(NOT_LINKED);
    }
    await this.lockPool(client, link.monthly_pool_id);
    await this.lockBooking(client, link.spare_booking_id);
    const locked = await lockRows<{
      id: string;
      status: string;
      container_type: string;
      quantity: number;
      actual_booking_id: string | null;
    }>(
      client,
      `SELECT id, status, container_type, quantity, actual_booking_id
       FROM allocations WHERE id = $1::uuid FOR UPDATE`,
      [link.id],
      "ALLOCATION_LOCK_TIMEOUT",
      "Allocation lock timed out",
    );
    const allocation = locked.rows[0];
    if (!allocation || allocation.actual_booking_id !== id) {
      throw commandFailure(CHANGED);
    }
    const booking = await this.lockActualBooking(client, id);
    if (Number(booking.version) !== input.version) {
      throw commandFailure(CHANGED);
    }
    if (booking.status !== "active") {
      throw commandFailure(ALREADY_CANCELLED);
    }
    if (allocation.status === "released") {
      throw commandFailure(ALLOCATION_RELEASED);
    }
    if (allocation.status !== "confirmed") {
      throw commandFailure(CANNOT_REDUCE);
    }
    const previous = Number(booking.quantity);
    if (
      allocation.container_type !== booking.container_type
      || Number(allocation.quantity) !== previous
    ) {
      throw commandFailure(QUANTITY_MISMATCH);
    }
    if (!Number.isInteger(input.newQuantity) || input.newQuantity < 0 || input.newQuantity >= previous) {
      throw commandFailure(NOT_LOWER);
    }
    const returned = previous - input.newQuantity;
    const reasonKind = input.newQuantity === 0 ? "cancellation" : "reduction";
    if (input.newQuantity === 0) {
      const cancelled = await client.query(
        `UPDATE actual_bookings
         SET status = 'cancelled',
             quantity = 0,
             cancel_reason = $2,
             cancelled_at = CURRENT_TIMESTAMP,
             cancellation_kind = 'reduction',
             initiated_by_actual_booking_id = NULL,
             cancelled_by_user_id = $3::uuid,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid
           AND status = 'active'
           AND quantity = $4
           AND version = $5
           AND container_type = $6`,
        [id, input.reason, actorUserId, previous, input.version, booking.container_type],
      );
      if (cancelled.rowCount !== 1) {
        throw commandFailure(CHANGED);
      }
      const released = await client.query(
        `UPDATE allocations
         SET status = 'released', released_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid
           AND status = 'confirmed'
           AND quantity = $2
           AND container_type = $3
           AND actual_booking_id = $4::uuid`,
        [allocation.id, previous, booking.container_type, id],
      );
      if (released.rowCount !== 1) {
        throw commandFailure(CHANGED);
      }
    } else {
      const updatedBooking = await client.query(
        `UPDATE actual_bookings
         SET quantity = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid
           AND status = 'active'
           AND quantity = $3
           AND version = $4
           AND container_type = $5`,
        [id, input.newQuantity, previous, input.version, booking.container_type],
      );
      if (updatedBooking.rowCount !== 1) {
        throw commandFailure(CHANGED);
      }
      const updatedAllocation = await client.query(
        `UPDATE allocations
         SET quantity = $2
         WHERE id = $1::uuid
           AND status = 'confirmed'
           AND quantity = $3
           AND container_type = $4
           AND actual_booking_id = $5::uuid`,
        [allocation.id, input.newQuantity, previous, booking.container_type, id],
      );
      if (updatedAllocation.rowCount !== 1) {
        throw commandFailure(CHANGED);
      }
    }
    const history = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO actual_booking_reductions
        (actual_booking_id, allocation_id, container_type, previous_quantity, new_quantity, returned_quantity, reason, reason_kind, actor_user_id)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid)
       RETURNING id, created_at`,
      [id, allocation.id, booking.container_type, previous, input.newQuantity, returned, input.reason, reasonKind, actorUserId],
    );
    const row = history.rows[0];
    if (!row) {
      throw commandFailure(CHANGED);
    }
    await client.query(
      `INSERT INTO actual_booking_events
        (actual_booking_id, event, container_type, quantity, reason, cancellation_kind, actor_user_id)
       VALUES ($1::uuid, 'quantity_reduced', $2, $3, $4, $5, $6::uuid)`,
      [id, booking.container_type, returned, input.reason, input.newQuantity === 0 ? "reduction" : null, actorUserId],
    );
    if (input.newQuantity === 0) {
      await client.query(
        `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id, reason)
         VALUES ($1::uuid, 'released', $2, $3::uuid, $4)`,
        [allocation.id, previous, actorUserId, input.reason],
      );
    } else {
      await client.query(
        `INSERT INTO allocation_events (allocation_id, event, quantity, actor_user_id, reason)
         VALUES ($1::uuid, 'quantity_reduced', $2, $3::uuid, $4)`,
        [allocation.id, returned, actorUserId, input.reason],
      );
    }
    return {
      actualBookingId: id,
      previousQuantity: previous,
      newQuantity: input.newQuantity,
      returnedQuantity: returned,
      reason: input.reason,
      reasonKind,
      actorUserId,
      reducedAt: row.created_at.toISOString(),
      allocationId: allocation.id,
      allocationStatus: input.newQuantity === 0 ? "released" as const : "confirmed" as const,
      containerType: booking.container_type,
      actualBookingStatus: input.newQuantity === 0 ? "cancelled" as const : "active" as const,
      version: input.version + 1,
    };
  }

  private async cancelOne(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    reason: string,
    kind: "user" | "system_cascade",
    initiatedBy: string | null,
  ): Promise<void> {
    const current = (await client.query<BookingRow>(
      `SELECT id, container_type, quantity, status, version, cancelled_at FROM actual_bookings WHERE id = $1::uuid`,
      [id],
    )).rows[0];
    if (!current || current.status !== "active") {
      throw commandFailure(ALREADY_CANCELLED);
    }
    await client.query(
      `UPDATE actual_bookings
       SET status = 'cancelled',
           cancel_reason = $2,
           cancelled_at = CURRENT_TIMESTAMP,
           cancellation_kind = $3,
           initiated_by_actual_booking_id = $4::uuid,
           cancelled_by_user_id = $5::uuid,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid AND status = 'active'`,
      [id, reason, kind, initiatedBy, actorUserId],
    );
    await client.query(
      `INSERT INTO actual_booking_events
        (actual_booking_id, event, container_type, quantity, reason, cancellation_kind, initiated_by_actual_booking_id, actor_user_id)
       VALUES ($1::uuid, 'cancelled', $2, $3, $4, $5, $6::uuid, $7::uuid)`,
      [id, current.container_type, current.quantity, reason, kind, initiatedBy, actorUserId],
    );
  }

  private async lockPool(client: pg.PoolClient, poolId: string): Promise<void> {
    const pool = await client.query(`SELECT id FROM monthly_pools WHERE id = $1::uuid FOR UPDATE`, [poolId]);
    if (!pool.rows[0]) {
      throw commandFailure(POOL_MISSING);
    }
    await lockRows(
      client,
      `SELECT container_type FROM monthly_pool_quantities WHERE monthly_pool_id = $1::uuid ${TYPE_ORDER} FOR UPDATE`,
      [poolId],
      "QUANTITY_LOCK_TIMEOUT",
      "Quantity lock timed out",
    );
  }

  private async lockBooking(client: pg.PoolClient, bookingId: string): Promise<void> {
    await client.query(`SELECT id FROM spare_bookings WHERE id = $1::uuid FOR UPDATE`, [bookingId]);
  }

  private async lockActualBooking(client: pg.PoolClient, id: string): Promise<BookingRow> {
    const result = await client.query<BookingRow>(
      `SELECT id, container_type, quantity, status, version, cancelled_at
       FROM actual_bookings WHERE id = $1::uuid FOR UPDATE`,
      [id],
    );
    const row = result.rows[0];
    if (!row) {
      throw commandFailure(MISSING);
    }
    return row;
  }

  private async readBooking(client: pg.PoolClient, id: string) {
    const row = (await client.query<BookingRow & { allocation_id: string | null }>(
      `SELECT b.id, b.container_type, b.quantity, b.status, b.version, b.cancelled_at, a.id AS allocation_id
       FROM actual_bookings b
       LEFT JOIN allocations a ON a.actual_booking_id = b.id
       WHERE b.id = $1::uuid`,
      [id],
    )).rows[0];
    if (!row) {
      throw commandFailure(MISSING);
    }
    return {
      id: row.id,
      containerType: row.container_type,
      quantity: Number(row.quantity),
      status: row.status,
      version: Number(row.version),
      allocationId: row.allocation_id,
      cancelledAt: row.cancelled_at?.toISOString() ?? null,
    };
  }
}

function toBooking(row: {
  id: string;
  containerType: string;
  quantity: number;
  status: string;
  version: number;
  cancelReason: string | null;
  cancelledAt: Date | null;
  cancellationKind: string | null;
  initiatedByActualBookingId: string | null;
  allocation: { id: string } | null;
  reductions?: Array<{
    id: string;
    previousQuantity: number;
    newQuantity: number;
    returnedQuantity: number;
    reason: string;
    reasonKind: string;
    actorUserId: string;
    createdAt: Date;
  }>;
}) {
  return {
    id: row.id,
    containerType: row.containerType,
    quantity: row.quantity,
    status: row.status,
    version: row.version,
    cancelReason: row.cancelReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancellationKind: row.cancellationKind,
    initiatedByActualBookingId: row.initiatedByActualBookingId,
    allocationId: row.allocation?.id ?? null,
    reductions: (row.reductions ?? []).map((reduction) => ({
      id: reduction.id,
      previousQuantity: reduction.previousQuantity,
      newQuantity: reduction.newQuantity,
      returnedQuantity: reduction.returnedQuantity,
      reason: reduction.reason,
      reasonKind: reduction.reasonKind,
      actorUserId: reduction.actorUserId,
      reducedAt: reduction.createdAt.toISOString(),
    })),
  };
}

export function invalidActualBookingBody(): BadRequestException {
  return new BadRequestException({ statusCode: 400, message: "Invalid request" });
}

export function actualBookingConflict(message: string): ConflictException {
  return new ConflictException({ statusCode: 409, message });
}
