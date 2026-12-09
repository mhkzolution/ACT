import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  type ContainerType,
  agreedByType,
  agreedChangeAllowed,
  availableQuantity,
  formatMonth,
  sortByContainerType,
} from "./monthly-pool.rules";

export type MonthlyPoolQuantityRecord = {
  containerType: ContainerType;
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

export type MonthlyPoolRecord = {
  id: string;
  carrierId: string;
  carrierCode: string;
  carrierName: string;
  destinationId: string;
  destinationCode: string;
  destinationName: string;
  month: string;
  version: number;
  quantities: MonthlyPoolQuantityRecord[];
  createdAt: string;
  updatedAt: string;
};

export type MonthlyPoolHistoryItem = {
  id: string;
  containerType: ContainerType;
  previousAgreed: number | null;
  newAgreed: number;
  actorUserId: string;
  reason: string | null;
  createdAt: string;
};

export type MonthlyPoolQuantityInput = {
  containerType: ContainerType;
  agreedQuantity: number;
};

type PoolRow = {
  id: string;
  carrierId: string;
  carrier: { code: string; name: string };
  destinationId: string;
  destination: { code: string; name: string };
  monthStart: Date;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  quantities: Array<{ containerType: string; agreedQuantity: number }>;
};

const BELOW_ACTIVE = { statusCode: 409, message: "Agreed quantity is below active allocations" };
const VERSION_CONFLICT = { statusCode: 409, message: "Version conflict" };

@Injectable()
export class MonthlyPoolsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: {
      carrierId: string;
      destinationId: string;
      monthStart: Date;
      quantities: MonthlyPoolQuantityInput[];
    },
    actorUserId: string,
  ): Promise<MonthlyPoolRecord> {
    await this.requireCarrier(input.carrierId);
    await this.requireDestination(input.destinationId);
    const poolId = await this.prisma.$transaction(async (tx) => {
      const pool = await tx.monthlyPool.create({
        data: {
          carrierId: input.carrierId,
          destinationId: input.destinationId,
          monthStart: input.monthStart,
          createdByUserId: actorUserId,
        },
      });
      for (const quantity of sortByContainerType(input.quantities)) {
        if (quantity.agreedQuantity > 0) {
          await tx.monthlyPoolQuantity.create({
            data: {
              monthlyPoolId: pool.id,
              containerType: quantity.containerType,
              agreedQuantity: quantity.agreedQuantity,
            },
          });
        }
      }
      return pool.id;
    });
    return this.get(poolId);
  }

  async list(query: { page: number; limit: number }): Promise<{
    items: MonthlyPoolRecord[];
    page: number;
    limit: number;
    total: number;
  }> {
    const where = {};
    const [rows, total] = await Promise.all([
      this.prisma.monthlyPool.findMany({
        where,
        include: poolInclude,
        orderBy: [{ monthStart: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.monthlyPool.count({ where }),
    ]);
    const active = await this.activeQuantities(rows.map((row) => row.id));
    return {
      items: rows.map((row) => toRecord(row, active.get(row.id))),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async get(id: string): Promise<MonthlyPoolRecord> {
    const row = await this.prisma.monthlyPool.findUnique({ where: { id }, include: poolInclude });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Monthly Pool not found" });
    }
    const active = await this.activeQuantities([id]);
    return toRecord(row, active.get(id));
  }

  async history(id: string): Promise<{ items: MonthlyPoolHistoryItem[] }> {
    await this.get(id);
    const rows = await this.prisma.monthlyPoolQuantityChange.findMany({
      where: { monthlyPoolId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        containerType: row.containerType as ContainerType,
        previousAgreed: row.previousAgreed,
        newAgreed: row.newAgreed,
        actorUserId: row.actorUserId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async changeAgreed(
    id: string,
    input: { version: number; reason: string; quantities: MonthlyPoolQuantityInput[] },
    actorUserId: string,
  ): Promise<MonthlyPoolRecord> {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; version: number }>>`
        SELECT id, version
        FROM monthly_pools
        WHERE id = ${id}::uuid
        FOR UPDATE
      `;
      const pool = locked[0];
      if (!pool) {
        throw new NotFoundException({ statusCode: 404, message: "Monthly Pool not found" });
      }
      if (Number(pool.version) !== input.version) {
        throw new ConflictException(VERSION_CONFLICT);
      }
      const stored = await tx.$queryRaw<Array<{ containerType: string; agreedQuantity: number }>>`
        SELECT container_type AS "containerType", agreed_quantity AS "agreedQuantity"
        FROM monthly_pool_quantities
        WHERE monthly_pool_id = ${id}::uuid
        ORDER BY CASE container_type
          WHEN '20GP' THEN 1
          WHEN '40DC' THEN 2
          WHEN '40HC' THEN 3
          ELSE 4
        END
        FOR UPDATE
      `;
      const activeRows = await tx.$queryRaw<Array<{ containerType: string; quantity: number }>>`
        SELECT container_type AS "containerType", SUM(quantity)::int AS quantity
        FROM allocations
        WHERE monthly_pool_id = ${id}::uuid
          AND status IN ('reserved', 'confirmed')
        GROUP BY container_type
      `;
      const activeByType = new Map(activeRows.map((row) => [row.containerType, Number(row.quantity)]));
      const current = new Map(stored.map((row) => [row.containerType, Number(row.agreedQuantity)]));
      for (const quantity of sortByContainerType(input.quantities)) {
        const active = activeByType.get(quantity.containerType) ?? 0;
        if (!agreedChangeAllowed(quantity.agreedQuantity, active)) {
          throw new ConflictException(BELOW_ACTIVE);
        }
        const previous = current.get(quantity.containerType) ?? 0;
        if (quantity.agreedQuantity > 0 || current.has(quantity.containerType)) {
          await tx.monthlyPoolQuantity.upsert({
            where: {
              monthlyPoolId_containerType: {
                monthlyPoolId: id,
                containerType: quantity.containerType,
              },
            },
            create: {
              monthlyPoolId: id,
              containerType: quantity.containerType,
              agreedQuantity: quantity.agreedQuantity,
            },
            update: { agreedQuantity: quantity.agreedQuantity },
          });
        }
        await tx.monthlyPoolQuantityChange.create({
          data: {
            monthlyPoolId: id,
            containerType: quantity.containerType,
            previousAgreed: previous,
            newAgreed: quantity.agreedQuantity,
            actorUserId,
            reason: input.reason,
          },
        });
      }
      await tx.monthlyPool.update({
        where: { id },
        data: { version: { increment: 1 } },
      });
    });
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM monthly_pools WHERE id = ${id}::uuid FOR UPDATE
        `;
        if (!locked[0]) {
          throw new NotFoundException({ statusCode: 404, message: "Monthly Pool not found" });
        }
        await tx.$executeRaw`SELECT public.delete_monthly_pool_if_eligible(${id}::uuid)`;
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) {
        throw error;
      }
      const text = errorText(error);
      if (text.includes("Monthly Pool not found")) {
        throw new NotFoundException({ statusCode: 404, message: "Monthly Pool not found" });
      }
      for (const message of [
        "Monthly Pool has allocations",
        "Monthly Pool is linked to a Spare Booking",
        "Monthly Pool quantity history must be retained",
      ]) {
        if (text.includes(message)) {
          throw new ConflictException({ statusCode: 409, message });
        }
      }
      throw error;
    }
  }

  private async requireCarrier(id: string): Promise<void> {
    const carrier = await this.prisma.carrier.findUnique({ where: { id }, select: { id: true } });
    if (!carrier) {
      throw new NotFoundException({ statusCode: 404, message: "Carrier not found" });
    }
  }

  private async requireDestination(id: string): Promise<void> {
    const destination = await this.prisma.destination.findUnique({ where: { id }, select: { id: true } });
    if (!destination) {
      throw new NotFoundException({ statusCode: 404, message: "Destination not found" });
    }
  }

  private async activeQuantities(poolIds: string[]): Promise<Map<string, ActiveTotals>> {
    const result = new Map<string, ActiveTotals>();
    if (poolIds.length === 0) {
      return result;
    }
    const rows = await this.prisma.$queryRaw<Array<{
      monthlyPoolId: string;
      containerType: string;
      status: string;
      quantity: number;
    }>>`
      SELECT monthly_pool_id AS "monthlyPoolId",
             container_type AS "containerType",
             status,
             SUM(quantity)::int AS quantity
      FROM allocations
      WHERE monthly_pool_id IN (${Prisma.join(poolIds.map((poolId) => Prisma.sql`${poolId}::uuid`))})
        AND status IN ('reserved', 'confirmed')
      GROUP BY monthly_pool_id, container_type, status
    `;
    for (const row of rows) {
      const totals = result.get(row.monthlyPoolId) ?? new Map();
      const current = totals.get(row.containerType) ?? { reserved: 0, confirmed: 0 };
      if (row.status === "reserved") {
        current.reserved = Number(row.quantity);
      }
      if (row.status === "confirmed") {
        current.confirmed = Number(row.quantity);
      }
      totals.set(row.containerType, current);
      result.set(row.monthlyPoolId, totals);
    }
    return result;
  }
}

const poolInclude = {
  carrier: { select: { code: true, name: true } },
  destination: { select: { code: true, name: true } },
  quantities: { orderBy: { containerType: "asc" } },
} satisfies Prisma.MonthlyPoolInclude;

type ActiveTotals = Map<string, { reserved: number; confirmed: number }>;

function toRecord(row: PoolRow, active?: ActiveTotals): MonthlyPoolRecord {
  const agreed = agreedByType(row.quantities);
  return {
    id: row.id,
    carrierId: row.carrierId,
    carrierCode: row.carrier.code,
    carrierName: row.carrier.name,
    destinationId: row.destinationId,
    destinationCode: row.destination.code,
    destinationName: row.destination.name,
    month: formatMonth(row.monthStart),
    version: row.version,
    quantities: (["20GP", "40DC", "40HC"] as const).map((containerType) => {
      const agreedQuantity = agreed[containerType];
      const reservedQuantity = active?.get(containerType)?.reserved ?? 0;
      const confirmedQuantity = active?.get(containerType)?.confirmed ?? 0;
      return {
        containerType,
        agreedQuantity,
        reservedQuantity,
        confirmedQuantity,
        availableQuantity: availableQuantity(agreedQuantity, reservedQuantity, confirmedQuantity),
      };
    }),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function errorText(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "";
  }
  const record = error as { message?: unknown; meta?: { message?: unknown }; cause?: unknown };
  return [
    typeof record.message === "string" ? record.message : "",
    typeof record.meta?.message === "string" ? record.meta.message : "",
    errorText(record.cause),
  ].join(" ");
}
