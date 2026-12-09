import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  DESTINATION_CODE_MAX,
  DESTINATION_CODE_WARNING_BELOW,
  formatDestinationCode,
  portMatchesCountry,
} from "./destination.rules";

export type DestinationRecord = {
  id: string;
  code: string;
  name: string;
  country: string;
  portCode: string | null;
  portName: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type DestinationWrite = {
  name: string;
  country: string;
  portCode: string | null;
  portName: string | null;
};

export type DestinationListQuery = {
  q?: string;
  status?: "active" | "inactive";
  page: number;
  limit: number;
};

export type CodeCapacityWarning = {
  remaining: number;
};

type LockedDestination = DestinationWrite & {
  id: string;
  code: string;
  numericCode: number;
  status: "active" | "inactive";
  version: number;
};

type Change = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

@Injectable()
export class DestinationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: DestinationListQuery,
    options: { includeCodeWarning: boolean },
  ): Promise<{
    items: DestinationRecord[];
    page: number;
    limit: number;
    total: number;
    codeCapacityWarning?: CodeCapacityWarning;
  }> {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: "insensitive" as const } },
              { name: { contains: query.q, mode: "insensitive" as const } },
              { portCode: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.destination.count({ where }),
      this.prisma.destination.findMany({
        where,
        orderBy: [{ code: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const warning = options.includeCodeWarning ? await this.codeCapacityWarning() : undefined;
    return {
      items: rows.map(toRecord),
      page: query.page,
      limit: query.limit,
      total,
      ...(warning ? { codeCapacityWarning: warning } : {}),
    };
  }

  async get(id: string): Promise<DestinationRecord> {
    const row = await this.prisma.destination.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Destination not found" });
    }
    return toRecord(row);
  }

  async create(
    actorUserId: string,
    input: DestinationWrite,
    options: { includeCodeWarning: boolean },
  ): Promise<DestinationRecord & { codeCapacityWarning?: CodeCapacityWarning }> {
    assertPortCountry(input.portCode, input.country);
    const numericCode = await this.reserveGenerated();
    try {
      const row = await this.prisma.destination.create({
        data: {
          code: formatDestinationCode(numericCode),
          numericCode,
          name: input.name,
          country: input.country,
          portCode: input.portCode,
          portName: input.portName,
          status: "active",
          createdByUserId: actorUserId,
        },
      });
      const warning = options.includeCodeWarning ? await this.codeCapacityWarning() : undefined;
      return {
        ...toRecord(row),
        ...(warning ? { codeCapacityWarning: warning } : {}),
      };
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async update(
    actorUserId: string,
    id: string,
    input: {
      name: string;
      country: string;
      portCode?: string | null;
      portName?: string | null;
      reason: string;
      version: number;
    },
  ): Promise<DestinationRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockDestination(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const next: DestinationWrite = {
          name: input.name,
          country: input.country,
          portCode: input.portCode === undefined ? current.portCode : input.portCode,
          portName: input.portName === undefined ? current.portName : input.portName,
        };
        assertPortCountry(next.portCode, next.country);
        const changes = fieldChanges(current, next);
        if (changes.length === 0) {
          return toRecord(await tx.destination.findUniqueOrThrow({ where: { id } }));
        }
        const row = await tx.destination.update({
          where: { id },
          data: {
            name: next.name,
            country: next.country,
            portCode: next.portCode,
            portName: next.portName,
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

  async editCode(
    actorUserId: string,
    id: string,
    input: { numericCode: number; reason: string; version: number },
  ): Promise<DestinationRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockDestination(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        if (current.numericCode === input.numericCode) {
          throw new ConflictException({
            statusCode: 409,
            message: "Destination code already exists",
          });
        }
        await tx.destinationCodeReservation.create({
          data: { numericValue: input.numericCode, source: "manual" },
        });
        const code = formatDestinationCode(input.numericCode);
        const row = await tx.destination.update({
          where: { id },
          data: {
            code,
            numericCode: input.numericCode,
            version: { increment: 1 },
          },
        });
        await writeChanges(tx, id, actorUserId, input.reason, [
          { fieldName: "code", previousValue: current.code, newValue: code },
        ]);
        return toRecord(row);
      });
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async inactivationPreview(id: string): Promise<{ monthlyPoolCount: number }> {
    await this.get(id);
    return { monthlyPoolCount: await this.poolCount(id) };
  }

  async inactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<DestinationRecord & { monthlyPoolCount: number }> {
    const result = await this.changeStatus(actorUserId, id, "inactive", input);
    return { ...result.record, monthlyPoolCount: result.monthlyPoolCount };
  }

  async reactivate(
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<DestinationRecord> {
    const result = await this.changeStatus(actorUserId, id, "active", input);
    return result.record;
  }

  async history(id: string): Promise<{
    items: Array<{
      id: string;
      destinationId: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
  }> {
    await this.get(id);
    const rows = await this.prisma.destinationFieldChange.findMany({
      where: { destinationId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        destinationId: row.destinationId,
        fieldName: row.fieldName,
        previousValue: row.previousValue,
        newValue: row.newValue,
        actorUserId: row.actorUserId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async createPoolReference(
    destinationId: string,
    status: "active" | "inactive",
  ): Promise<{
    id: string;
    destinationId: string;
    status: "active" | "inactive";
    destinationCode: string;
    destinationName: string;
    country: string;
    portCode: string | null;
    portName: string | null;
    destinationStatus: "active" | "inactive";
  }> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockDestination(tx, destinationId);
      if (current.status !== "active") {
        throw new ConflictException({ statusCode: 409, message: "Destination is inactive" });
      }
      const row = await tx.monthlyPoolReference.create({
        data: { destinationId, status },
      });
      const destination = await tx.destination.findUniqueOrThrow({ where: { id: destinationId } });
      return poolRecord(row.id, row.status, toRecord(destination));
    });
  }

  async listPoolReferences(destinationId: string): Promise<{
    items: Array<{
      id: string;
      destinationId: string;
      status: "active" | "inactive";
      destinationCode: string;
      destinationName: string;
      country: string;
      portCode: string | null;
      portName: string | null;
      destinationStatus: "active" | "inactive";
    }>;
  }> {
    const destination = await this.get(destinationId);
    const rows = await this.prisma.monthlyPoolReference.findMany({
      where: { destinationId },
      orderBy: { createdAt: "asc" },
    });
    return { items: rows.map((row) => poolRecord(row.id, row.status, destination)) };
  }

  private async codeCapacityWarning(): Promise<CodeCapacityWarning | undefined> {
    const remaining = await this.availableDestinationCodes();
    if (remaining >= DESTINATION_CODE_WARNING_BELOW) {
      return undefined;
    }
    return { remaining };
  }

  private async availableDestinationCodes(): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ available: number }>>`
      WITH seq AS (
        SELECT CASE
          WHEN is_called THEN last_value
          ELSE last_value - 1
        END::int AS issued_through
        FROM destination_code_seq
      )
      SELECT GREATEST(
        0,
        ${DESTINATION_CODE_MAX}::int - seq.issued_through - (
          SELECT COUNT(*)::int
          FROM destination_code_reservations reserved
          WHERE reserved.numeric_value > seq.issued_through
            AND reserved.numeric_value <= ${DESTINATION_CODE_MAX}::int
        )
      )::int AS available
      FROM seq
    `;
    return Number(rows[0]?.available ?? 0);
  }

  private async poolCount(destinationId: string): Promise<number> {
    return this.prisma.monthlyPoolReference.count({ where: { destinationId } });
  }

  private async changeStatus(
    actorUserId: string,
    id: string,
    status: "active" | "inactive",
    input: { reason: string; version: number },
  ): Promise<{ record: DestinationRecord; monthlyPoolCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockDestination(tx, id);
      if (current.version !== input.version) {
        throw new ConflictException({ statusCode: 409, message: "Version conflict" });
      }
      if (current.status === status) {
        throw new ConflictException({
          statusCode: 409,
          message: status === "active" ? "Destination is already active" : "Destination is already inactive",
        });
      }
      const monthlyPoolCount = await tx.monthlyPoolReference.count({ where: { destinationId: id } });
      const row = await tx.destination.update({
        where: { id },
        data: { status, version: { increment: 1 } },
      });
      await writeChanges(tx, id, actorUserId, input.reason, [
        { fieldName: "status", previousValue: current.status, newValue: status },
      ]);
      return { record: toRecord(row), monthlyPoolCount };
    });
  }

  private async reserveGenerated(): Promise<number> {
    for (let attempt = 0; attempt < 10000; attempt += 1) {
      let numeric: number;
      try {
        const rows = await this.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT nextval('destination_code_seq')::int AS n
        `;
        numeric = Number(rows[0]?.n);
      } catch (error) {
        if (sequenceExhausted(error)) {
          throw new ConflictException({ statusCode: 409, message: "Destination codes are exhausted" });
        }
        throw error;
      }
      if (!Number.isInteger(numeric) || numeric < 1 || numeric > DESTINATION_CODE_MAX) {
        throw new ConflictException({ statusCode: 409, message: "Destination codes are exhausted" });
      }
      try {
        await this.prisma.destinationCodeReservation.create({
          data: { numericValue: numeric, source: "generated" },
        });
        return numeric;
      } catch (error) {
        if (isUniqueConflict(error)) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictException({ statusCode: 409, message: "Destination codes are exhausted" });
  }
}

function assertPortCountry(portCode: string | null, country: string): void {
  if (!portMatchesCountry(portCode, country)) {
    throw new ConflictException({ statusCode: 409, message: "Port code does not match country" });
  }
}

function fieldChanges(current: DestinationWrite, next: DestinationWrite): Change[] {
  const changes: Change[] = [];
  if (current.name !== next.name) {
    changes.push({ fieldName: "name", previousValue: current.name, newValue: next.name });
  }
  if (current.country !== next.country) {
    changes.push({ fieldName: "country", previousValue: current.country, newValue: next.country });
  }
  if (current.portCode !== next.portCode) {
    changes.push({
      fieldName: "portCode",
      previousValue: current.portCode,
      newValue: next.portCode,
    });
  }
  if (current.portName !== next.portName) {
    changes.push({
      fieldName: "portName",
      previousValue: current.portName,
      newValue: next.portName,
    });
  }
  return changes;
}

async function lockDestination(
  tx: PrismaService | Parameters<Parameters<PrismaService["$transaction"]>[0]>[0],
  id: string,
): Promise<LockedDestination> {
  const rows = await tx.$queryRaw<LockedDestination[]>`
    SELECT
      id,
      code,
      numeric_code AS "numericCode",
      name,
      country,
      port_code AS "portCode",
      port_name AS "portName",
      status::text AS status,
      version
    FROM destinations
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Destination not found" });
  }
  return {
    ...row,
    numericCode: Number(row.numericCode),
    version: Number(row.version),
    portCode: row.portCode,
    portName: row.portName,
  };
}

async function writeChanges(
  tx: Pick<PrismaService, "destinationFieldChange">,
  destinationId: string,
  actorUserId: string,
  reason: string,
  changes: Change[],
): Promise<void> {
  await tx.destinationFieldChange.createMany({
    data: changes.map((change) => ({
      destinationId,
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
  country: string;
  portCode: string | null;
  portName: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
}): DestinationRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    country: row.country,
    portCode: row.portCode,
    portName: row.portName,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function poolRecord(
  id: string,
  status: "active" | "inactive",
  destination: DestinationRecord,
) {
  return {
    id,
    destinationId: destination.id,
    status,
    destinationCode: destination.code,
    destinationName: destination.name,
    country: destination.country,
    portCode: destination.portCode,
    portName: destination.portName,
    destinationStatus: destination.status,
  };
}

function isUniqueConflict(error: unknown): error is { code: string; meta?: unknown } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function mapWriteError(error: unknown): unknown {
  if (!isUniqueConflict(error)) {
    return error;
  }
  const target = JSON.stringify(error.meta ?? "");
  if (target.includes("port")) {
    return new ConflictException({ statusCode: 409, message: "Port code already exists" });
  }
  return new ConflictException({ statusCode: 409, message: "Destination code already exists" });
}

function sequenceExhausted(error: unknown): boolean {
  return errorText(error).includes("reached maximum value");
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const cause = "cause" in error ? errorText(error.cause) : "";
    return `${error.message} ${cause}`;
  }
  return "";
}
