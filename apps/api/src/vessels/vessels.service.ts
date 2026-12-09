import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type VesselCarrier = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
};

export type VesselRecord = {
  id: string;
  code: string;
  name: string;
  carrier: VesselCarrier;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type VesselListQuery = {
  q?: string;
  status?: "active" | "inactive";
  carrierId?: string;
  page: number;
  limit: number;
};

type Change = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

type LockedVessel = {
  id: string;
  code: string;
  name: string;
  carrierId: string;
  status: "active" | "inactive";
  version: number;
};

const vesselInclude = { carrier: true } as const;

@Injectable()
export class VesselsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: VesselListQuery): Promise<{
    items: VesselRecord[];
    page: number;
    limit: number;
    total: number;
  }> {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.carrierId ? { carrierId: query.carrierId } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: "insensitive" as const } },
              { name: { contains: query.q, mode: "insensitive" as const } },
              { carrier: { code: { contains: query.q, mode: "insensitive" as const } } },
              { carrier: { name: { contains: query.q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.vessel.count({ where }),
      this.prisma.vessel.findMany({
        where,
        include: vesselInclude,
        orderBy: [{ code: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      items: rows.map(toRecord),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async get(id: string): Promise<VesselRecord> {
    const row = await this.prisma.vessel.findUnique({ where: { id }, include: vesselInclude });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Vessel not found" });
    }
    return toRecord(row);
  }

  async create(
    actorUserId: string,
    input: { code: string; name: string; carrierId: string },
  ): Promise<VesselRecord> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const carrier = await lockCarrier(tx, input.carrierId);
        if (carrier.status !== "active") {
          throw new ConflictException({ statusCode: 409, message: "Carrier is inactive" });
        }
        return tx.vessel.create({
          data: {
            code: input.code,
            name: input.name,
            carrierId: input.carrierId,
            status: "active",
            createdByUserId: actorUserId,
          },
          include: vesselInclude,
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
      name: string;
      code: string | null;
      suppliedCode: boolean;
      reason: string;
      version: number;
    },
  ): Promise<VesselRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockVessel(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const nextCode = input.suppliedCode ? input.code ?? current.code : current.code;
        if (nextCode === current.code && input.name === current.name) {
          const unchanged = await tx.vessel.findUniqueOrThrow({
            where: { id },
            include: vesselInclude,
          });
          return toRecord(unchanged);
        }
        const row = await tx.vessel.update({
          where: { id },
          data: {
            code: nextCode,
            name: input.name,
            version: { increment: 1 },
          },
          include: vesselInclude,
        });
        const changes: Change[] = [];
        if (current.code !== nextCode) {
          changes.push({ fieldName: "code", previousValue: current.code, newValue: nextCode });
        }
        if (current.name !== input.name) {
          changes.push({ fieldName: "name", previousValue: current.name, newValue: input.name });
        }
        await writeChanges(tx, id, actorUserId, input.reason, changes);
        return toRecord(row);
      });
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async inactivationPreview(id: string): Promise<{ voyageCount: number }> {
    await this.get(id);
    return { voyageCount: await this.prisma.voyage.count({ where: { vesselId: id } }) };
  }

  async inactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<VesselRecord & { voyageCount: number }> {
    const record = await this.changeStatus(actorUserId, id, "inactive", input, true);
    return record as VesselRecord & { voyageCount: number };
  }

  async reactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<VesselRecord> {
    return this.changeStatus(actorUserId, id, "active", input, false);
  }

  async history(id: string): Promise<{
    items: Array<{
      id: string;
      vesselId: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
  }> {
    await this.get(id);
    const rows = await this.prisma.vesselFieldChange.findMany({
      where: { vesselId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        vesselId: row.vesselId,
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
    countVoyages: boolean,
  ): Promise<VesselRecord & { voyageCount?: number }> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockVessel(tx, id);
      if (current.version !== input.version) {
        throw new ConflictException({ statusCode: 409, message: "Version conflict" });
      }
      if (current.status === status) {
        throw new ConflictException({
          statusCode: 409,
          message: status === "active" ? "Vessel is already active" : "Vessel is already inactive",
        });
      }
      const voyageCount = countVoyages
        ? await tx.voyage.count({ where: { vesselId: id } })
        : undefined;
      const row = await tx.vessel.update({
        where: { id },
        data: { status, version: { increment: 1 } },
        include: vesselInclude,
      });
      await writeChanges(tx, id, actorUserId, input.reason, [
        { fieldName: "status", previousValue: current.status, newValue: status },
      ]);
      const record = toRecord(row);
      return voyageCount === undefined ? record : { ...record, voyageCount };
    });
  }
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

async function lockVessel(tx: Prisma.TransactionClient, id: string): Promise<LockedVessel> {
  const rows = await tx.$queryRaw<LockedVessel[]>`
    SELECT
      id,
      code,
      name,
      carrier_id AS "carrierId",
      status::text AS status,
      version
    FROM vessels
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Vessel not found" });
  }
  return { ...row, version: Number(row.version) };
}

async function writeChanges(
  tx: Prisma.TransactionClient,
  vesselId: string,
  actorUserId: string,
  reason: string,
  changes: Change[],
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  await tx.vesselFieldChange.createMany({
    data: changes.map((change) => ({
      vesselId,
      fieldName: change.fieldName,
      previousValue: change.previousValue,
      newValue: change.newValue,
      actorUserId,
      reason,
    })),
  });
}

function toRecord(row: {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  carrier: {
    id: string;
    code: string;
    name: string;
    status: "active" | "inactive";
  };
}): VesselRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    carrier: {
      id: row.carrier.id,
      code: row.carrier.code,
      name: row.carrier.name,
      status: row.carrier.status,
    },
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
    return new ConflictException({ statusCode: 409, message: "Vessel code already exists" });
  }
  return error;
}
