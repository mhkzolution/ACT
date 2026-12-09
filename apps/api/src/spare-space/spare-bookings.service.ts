import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { SpareBookingListDto, SpareBookingRecordDto } from "./spare-bookings.dto";

const bookingInclude = {
  monthlyPool: {
    select: {
      destination: { select: { id: true, code: true, name: true } },
    },
  },
  allocations: {
    select: {
      id: true,
      voyageId: true,
      containerType: true,
      quantity: true,
      status: true,
      actualBookingId: true,
      voyage: { select: { voyageNumber: true, etd: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.SpareBookingInclude;

type BookingRow = Prisma.SpareBookingGetPayload<{ include: typeof bookingInclude }>;

@Injectable()
export class SpareBookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actorUserId: string): Promise<SpareBookingRecordDto> {
    const row = await this.prisma.spareBooking.create({
      data: { createdByUserId: actorUserId },
      include: bookingInclude,
    });
    return toRecord(row);
  }

  async list(query: { page: number; limit: number }): Promise<SpareBookingListDto> {
    const where = {};
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.spareBooking.count({ where }),
      this.prisma.spareBooking.findMany({
        where,
        include: bookingInclude,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items: rows.map(toRecord), page: query.page, limit: query.limit, total };
  }

  async get(id: string): Promise<SpareBookingRecordDto> {
    const row = await this.prisma.spareBooking.findUnique({ where: { id }, include: bookingInclude });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Spare Booking not found" });
    }
    return toRecord(row);
  }

  async history(id: string): Promise<{ items: AllocationHistoryItem[] }> {
    await this.get(id);
    const rows = await this.prisma.allocationEvent.findMany({
      where: { allocation: { spareBookingId: id } },
      include: { allocation: { select: { voyageId: true, containerType: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return { items: rows.map((row) => toHistory(row)) };
  }

  async allocationHistory(id: string): Promise<{ items: AllocationHistoryItem[] }> {
    const allocation = await this.prisma.allocation.findUnique({
      where: { id },
      select: { voyageId: true, containerType: true },
    });
    if (!allocation) {
      throw new NotFoundException({ statusCode: 404, message: "Allocation not found" });
    }
    const rows = await this.prisma.allocationEvent.findMany({
      where: { allocationId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return {
      items: rows.map((row) => toHistory({ ...row, allocation })),
    };
  }
}

function toRecord(row: BookingRow): SpareBookingRecordDto {
  const destination = row.monthlyPool?.destination ?? null;
  return {
    id: row.id,
    monthlyPoolId: row.monthlyPoolId,
    destinationId: destination?.id ?? null,
    destinationCode: destination?.code ?? null,
    destinationName: destination?.name ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdByUserId: row.createdByUserId,
    allocations: row.allocations.map((allocation) => ({
      id: allocation.id,
      voyageId: allocation.voyageId,
      voyageNumber: allocation.voyage.voyageNumber,
      etd: allocation.voyage.etd?.toISOString() ?? null,
      actualBookingId: allocation.actualBookingId,
      containerType: allocation.containerType,
      quantity: allocation.quantity,
      status: allocation.status,
    })),
  };
}

function toHistory(row: {
  id: string;
  allocationId: string;
  event: string;
  quantity: number;
  actorUserId: string;
  reason: string | null;
  createdAt: Date;
  allocation: { voyageId: string; containerType: string };
}): AllocationHistoryItem {
  return {
    id: row.id,
    allocationId: row.allocationId,
    event: row.event,
    quantity: row.quantity,
    voyageId: row.allocation.voyageId,
    containerType: row.allocation.containerType,
    actorUserId: row.actorUserId,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

export type AllocationHistoryItem = {
  id: string;
  allocationId: string;
  event: string;
  quantity: number;
  voyageId: string;
  containerType: string;
  actorUserId: string;
  reason: string | null;
  createdAt: string;
};
