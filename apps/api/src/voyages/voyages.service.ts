import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SpaceAllocationLookup } from "./space-allocation-lookup";
import { etdClearRejection } from "./voyage.rules";

export type VoyageCarrier = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
};

export type VoyageVessel = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
  carrier: VoyageCarrier;
};

export type VoyageRecord = {
  id: string;
  voyageNumber: string;
  vessel: VoyageVessel;
  etd: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type VoyageListQuery = {
  q?: string;
  status?: "active" | "inactive";
  vesselId?: string;
  page: number;
  limit: number;
};

type Change = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

type LockedVoyage = {
  id: string;
  voyageNumber: string;
  vesselId: string;
  etd: Date | null;
  status: "active" | "inactive";
  version: number;
};

const voyageInclude = { vessel: { include: { carrier: true } } } as const;

@Injectable()
export class VoyagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly allocations: SpaceAllocationLookup,
  ) {}

  async list(query: VoyageListQuery): Promise<{
    items: VoyageRecord[];
    page: number;
    limit: number;
    total: number;
  }> {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.vesselId ? { vesselId: query.vesselId } : {}),
      ...(query.q
        ? {
            OR: [
              { voyageNumber: { contains: query.q, mode: "insensitive" as const } },
              { vessel: { code: { contains: query.q, mode: "insensitive" as const } } },
              { vessel: { name: { contains: query.q, mode: "insensitive" as const } } },
              { vessel: { carrier: { code: { contains: query.q, mode: "insensitive" as const } } } },
              { vessel: { carrier: { name: { contains: query.q, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.voyage.count({ where }),
      this.prisma.voyage.findMany({
        where,
        include: voyageInclude,
        orderBy: [{ voyageNumber: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items: rows.map(toRecord), page: query.page, limit: query.limit, total };
  }

  async get(id: string): Promise<VoyageRecord> {
    const row = await this.prisma.voyage.findUnique({ where: { id }, include: voyageInclude });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Voyage not found" });
    }
    return toRecord(row);
  }

  async create(
    actorUserId: string,
    input: { voyageNumber: string; vesselId: string; etd: Date | null },
  ): Promise<VoyageRecord> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const vessel = await lockVessel(tx, input.vesselId);
        if (vessel.status !== "active") {
          throw new ConflictException({ statusCode: 409, message: "Vessel is inactive" });
        }
        const carrier = await lockCarrier(tx, vessel.carrierId);
        if (carrier.status !== "active") {
          throw new ConflictException({ statusCode: 409, message: "Carrier is inactive" });
        }
        return tx.voyage.create({
          data: {
            voyageNumber: input.voyageNumber,
            vesselId: input.vesselId,
            etd: input.etd,
            status: "active",
            createdByUserId: actorUserId,
          },
          include: voyageInclude,
        });
      });
      return toRecord(row);
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async update(
    actorUserId: string,
    id: string,
    input: {
      voyageNumber: string | null;
      suppliedNumber: boolean;
      etd: Date | null;
      suppliedEtd: boolean;
      reason: string;
      version: number;
    },
  ): Promise<VoyageRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockVoyage(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const nextNumber = input.suppliedNumber ? input.voyageNumber ?? current.voyageNumber : current.voyageNumber;
        const nextEtd = input.suppliedEtd ? input.etd : current.etd;
        const clearingEtd = input.suppliedEtd && input.etd === null && current.etd !== null;
        if (clearingEtd) {
          const rejection = etdClearRejection(await this.allocations.hasSpaceAllocation(id));
          if (rejection) {
            throw new ConflictException({ statusCode: 409, message: rejection });
          }
        }
        if (nextNumber === current.voyageNumber && sameInstant(nextEtd, current.etd)) {
          const unchanged = await tx.voyage.findUniqueOrThrow({ where: { id }, include: voyageInclude });
          return toRecord(unchanged);
        }
        const row = await tx.voyage.update({
          where: { id },
          data: {
            voyageNumber: nextNumber,
            etd: nextEtd,
            version: { increment: 1 },
          },
          include: voyageInclude,
        });
        const changes: Change[] = [];
        if (current.voyageNumber !== nextNumber) {
          changes.push({
            fieldName: "voyageNumber",
            previousValue: current.voyageNumber,
            newValue: nextNumber,
          });
        }
        if (!sameInstant(current.etd, nextEtd)) {
          changes.push({
            fieldName: "etd",
            previousValue: instantText(current.etd),
            newValue: instantText(nextEtd),
          });
        }
        await writeChanges(tx, id, actorUserId, input.reason, changes);
        return toRecord(row);
      });
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async inactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<VoyageRecord> {
    return this.changeStatus(actorUserId, id, "inactive", input);
  }

  async reactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<VoyageRecord> {
    return this.changeStatus(actorUserId, id, "active", input);
  }

  async history(id: string): Promise<{
    items: Array<{
      id: string;
      voyageId: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
  }> {
    await this.get(id);
    const rows = await this.prisma.voyageFieldChange.findMany({
      where: { voyageId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        voyageId: row.voyageId,
        fieldName: row.fieldName,
        previousValue: row.previousValue,
        newValue: row.newValue,
        actorUserId: row.actorUserId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private async changeStatus(
    actorUserId: string,
    id: string,
    status: "active" | "inactive",
    input: { reason: string; version: number },
  ): Promise<VoyageRecord> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockVoyage(tx, id);
      if (current.version !== input.version) {
        throw new ConflictException({ statusCode: 409, message: "Version conflict" });
      }
      if (current.status === status) {
        throw new ConflictException({
          statusCode: 409,
          message: status === "active" ? "Voyage is already active" : "Voyage is already inactive",
        });
      }
      const row = await tx.voyage.update({
        where: { id },
        data: { status, version: { increment: 1 } },
        include: voyageInclude,
      });
      await writeChanges(tx, id, actorUserId, input.reason, [
        { fieldName: "status", previousValue: current.status, newValue: status },
      ]);
      return toRecord(row);
    });
  }
}

async function lockVessel(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<{ id: string; carrierId: string; status: "active" | "inactive" }> {
  const rows = await tx.$queryRaw<Array<{ id: string; carrierId: string; status: "active" | "inactive" }>>`
    SELECT id, carrier_id AS "carrierId", status::text AS status
    FROM vessels
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Vessel not found" });
  }
  return row;
}

async function lockCarrier(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<{ id: string; status: "active" | "inactive" }> {
  const rows = await tx.$queryRaw<Array<{ id: string; status: "active" | "inactive" }>>`
    SELECT id, status::text AS status
    FROM carriers
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Carrier not found" });
  }
  return row;
}

async function lockVoyage(tx: Prisma.TransactionClient, id: string): Promise<LockedVoyage> {
  const rows = await tx.$queryRaw<LockedVoyage[]>`
    SELECT
      id,
      voyage_number AS "voyageNumber",
      vessel_id AS "vesselId",
      etd,
      status::text AS status,
      version
    FROM voyages
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Voyage not found" });
  }
  return { ...row, version: Number(row.version), etd: row.etd ? new Date(row.etd) : null };
}

async function writeChanges(
  tx: Prisma.TransactionClient,
  voyageId: string,
  actorUserId: string,
  reason: string,
  changes: Change[],
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  await tx.voyageFieldChange.createMany({
    data: changes.map((change) => ({
      voyageId,
      fieldName: change.fieldName,
      previousValue: change.previousValue,
      newValue: change.newValue,
      actorUserId,
      reason,
    })),
  });
}

function instantText(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function sameInstant(left: Date | null, right: Date | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return left.getTime() === right.getTime();
}

function toRecord(row: {
  id: string;
  voyageNumber: string;
  etd: Date | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  vessel: {
    id: string;
    code: string;
    name: string;
    status: "active" | "inactive";
    carrier: {
      id: string;
      code: string;
      name: string;
      status: "active" | "inactive";
    };
  };
}): VoyageRecord {
  return {
    id: row.id,
    voyageNumber: row.voyageNumber,
    vessel: {
      id: row.vessel.id,
      code: row.vessel.code,
      name: row.vessel.name,
      status: row.vessel.status,
      carrier: {
        id: row.vessel.carrier.id,
        code: row.vessel.carrier.code,
        name: row.vessel.carrier.name,
        status: row.vessel.carrier.status,
      },
    },
    etd: row.etd ? row.etd.toISOString() : null,
    status: row.status,
    version: Number(row.version),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueConflict(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function mapWriteError(error: unknown): unknown {
  if (isUniqueConflict(error)) {
    return new ConflictException({ statusCode: 409, message: "Voyage number already exists" });
  }
  return error;
}
