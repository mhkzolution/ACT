import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type CarrierRecord = {
  id: string;
  code: string;
  name: string;
  scac: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type CarrierWrite = {
  name: string;
  scac: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
};

export type CarrierListQuery = {
  q?: string;
  status?: "active" | "inactive";
  page: number;
  limit: number;
};

type Change = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

type LockedCarrier = CarrierWrite & {
  id: string;
  code: string;
  status: "active" | "inactive";
  version: number;
};

@Injectable()
export class CarriersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: CarrierListQuery): Promise<{
    items: CarrierRecord[];
    page: number;
    limit: number;
    total: number;
  }> {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: "insensitive" as const } },
              { name: { contains: query.q, mode: "insensitive" as const } },
              { scac: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.carrier.count({ where }),
      this.prisma.carrier.findMany({
        where,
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

  async get(id: string): Promise<CarrierRecord> {
    const row = await this.prisma.carrier.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Carrier not found" });
    }
    return toRecord(row);
  }

  async create(
    actorUserId: string,
    code: string,
    input: CarrierWrite,
  ): Promise<CarrierRecord> {
    try {
      const row = await this.prisma.carrier.create({
        data: {
          code,
          name: input.name,
          scac: input.scac,
          contactName: input.contactName,
          email: input.email,
          phone: input.phone,
          address: input.address,
          status: "active",
          createdByUserId: actorUserId,
        },
      });
      return toRecord(row);
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async update(
    actorUserId: string,
    id: string,
    input: CarrierWrite & { reason: string; version: number; supplied: Partial<Record<keyof CarrierWrite, true>> },
  ): Promise<CarrierRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockCarrier(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const next: CarrierWrite = {
          name: input.name,
          scac: input.supplied.scac ? input.scac : current.scac,
          contactName: input.supplied.contactName ? input.contactName : current.contactName,
          email: input.supplied.email ? input.email : current.email,
          phone: input.supplied.phone ? input.phone : current.phone,
          address: input.supplied.address ? input.address : current.address,
        };
        const changes = fieldChanges(current, next);
        if (changes.length === 0) {
          return toRecord(await tx.carrier.findUniqueOrThrow({ where: { id } }));
        }
        const row = await tx.carrier.update({
          where: { id },
          data: {
            name: next.name,
            scac: next.scac,
            contactName: next.contactName,
            email: next.email,
            phone: next.phone,
            address: next.address,
            version: { increment: 1 },
          },
        });
        await writeChanges(tx, id, actorUserId, input.reason, changes);
        return toRecord(row);
      });
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async inactivationPreview(id: string): Promise<{ vesselCount: number }> {
    await this.get(id);
    return { vesselCount: await this.prisma.vessel.count({ where: { carrierId: id } }) };
  }

  async inactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<CarrierRecord & { vesselCount: number }> {
    const record = await this.changeStatus(actorUserId, id, "inactive", input, true);
    return record as CarrierRecord & { vesselCount: number };
  }

  async reactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<CarrierRecord> {
    return this.changeStatus(actorUserId, id, "active", input, false);
  }

  async history(id: string): Promise<{
    items: Array<{
      id: string;
      carrierId: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
  }> {
    await this.get(id);
    const rows = await this.prisma.carrierFieldChange.findMany({
      where: { carrierId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        carrierId: row.carrierId,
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
    countVessels: boolean,
  ): Promise<CarrierRecord & { vesselCount?: number }> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockCarrier(tx, id);
      if (current.version !== input.version) {
        throw new ConflictException({ statusCode: 409, message: "Version conflict" });
      }
      if (current.status === status) {
        throw new ConflictException({
          statusCode: 409,
          message: status === "active" ? "Carrier is already active" : "Carrier is already inactive",
        });
      }
      const vesselCount = countVessels
        ? await tx.vessel.count({ where: { carrierId: id } })
        : undefined;
      const row = await tx.carrier.update({
        where: { id },
        data: { status, version: { increment: 1 } },
      });
      await writeChanges(tx, id, actorUserId, input.reason, [
        { fieldName: "status", previousValue: current.status, newValue: status },
      ]);
      const record = toRecord(row);
      return vesselCount === undefined ? record : { ...record, vesselCount };
    });
  }
}

const OPTIONAL_FIELDS = ["scac", "contactName", "email", "phone", "address"] as const;

function fieldChanges(current: CarrierWrite, next: CarrierWrite): Change[] {
  const changes: Change[] = [];
  if (current.name !== next.name) {
    changes.push({ fieldName: "name", previousValue: current.name, newValue: next.name });
  }
  for (const fieldName of OPTIONAL_FIELDS) {
    if (current[fieldName] !== next[fieldName]) {
      changes.push({
        fieldName,
        previousValue: current[fieldName],
        newValue: next[fieldName],
      });
    }
  }
  return changes;
}

async function lockCarrier(tx: Prisma.TransactionClient, id: string): Promise<LockedCarrier> {
  const rows = await tx.$queryRaw<LockedCarrier[]>`
    SELECT
      id,
      code,
      name,
      scac,
      contact_name AS "contactName",
      email,
      phone,
      address,
      status::text AS status,
      version
    FROM carriers
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Carrier not found" });
  }
  return {
    ...row,
    version: Number(row.version),
  };
}

async function writeChanges(
  tx: Prisma.TransactionClient,
  carrierId: string,
  actorUserId: string,
  reason: string,
  changes: Change[],
): Promise<void> {
  await tx.carrierFieldChange.createMany({
    data: changes.map((change) => ({
      carrierId,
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
  scac: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
}): CarrierRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    scac: row.scac,
    contactName: row.contactName,
    email: row.email,
    phone: row.phone,
    address: row.address,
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
    return new ConflictException({ statusCode: 409, message: "Carrier code already exists" });
  }
  return error;
}
