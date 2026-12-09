import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  PARTY_CODE_MAX,
  PARTY_CODE_WARNING_BELOW,
  type PartyKind,
  companyNamesMatch,
  formatPartyCode,
} from "./party.rules";

const BLOCKED = "Customer already exists for this Tax ID and Company Name";
const NAME_WARNING = "Company Name matches an existing Customer";
const TAX_WARNING = "Tax ID matches a Customer with a different Company Name";

export type PartyWrite = {
  companyName: string;
  taxId: string | null;
  afdsCustomerCode: string | null;
  address: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
  country: string;
  phone: string | null;
  email: string | null;
};

export type PartyRecord = PartyWrite & {
  id: string;
  code: string;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type CodeCapacityWarning = { remaining: number };

type Change = { fieldName: string; previousValue: string | null; newValue: string | null };

type LockedParty = PartyWrite & {
  id: string;
  code: string;
  numericCode: number;
  status: "active" | "inactive";
  version: number;
};

type Tx = Parameters<Parameters<PrismaService["$transaction"]>[0]>[0];

const KIND_LABEL: Record<PartyKind, string> = {
  customer: "Customer",
  shipper: "Shipper",
  consignee: "Consignee",
};

@Injectable()
export class PartiesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    kind: PartyKind,
    query: { q?: string; status?: "active" | "inactive"; page: number; limit: number },
    options: { includeCodeWarning: boolean },
  ): Promise<{
    items: PartyRecord[];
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
              { companyName: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const delegate = this.rows(this.prisma, kind);
    const [total, found] = await Promise.all([
      delegate.count({ where }),
      delegate.findMany({
        where,
        orderBy: [{ code: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const warning = options.includeCodeWarning ? await this.codeCapacityWarning(kind) : undefined;
    return {
      items: found.map((row) => toRecord(kind, row)),
      page: query.page,
      limit: query.limit,
      total,
      ...(warning ? { codeCapacityWarning: warning } : {}),
    };
  }

  async get(kind: PartyKind, id: string): Promise<PartyRecord> {
    const row = await this.rows(this.prisma, kind).findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: `${KIND_LABEL[kind]} not found` });
    }
    return toRecord(kind, row);
  }

  async create(
    kind: PartyKind,
    actorUserId: string,
    input: PartyWrite,
    acknowledgements: { acknowledgeNameMatch?: boolean; acknowledgeTaxReview?: boolean },
    options: { includeCodeWarning: boolean },
  ): Promise<PartyRecord & { codeCapacityWarning?: CodeCapacityWarning; duplicateWarnings?: string[] }> {
    const duplicateWarnings = await this.assertCustomerDuplicates(kind, input, acknowledgements);
    const numericCode = await this.reserveGenerated(kind);
    try {
      const row = await this.rows(this.prisma, kind).create({
        data: {
          code: formatPartyCode(kind, numericCode),
          numericCode,
          ...stored(kind, input),
          status: "active",
          createdByUserId: actorUserId,
        },
      });
      const warning = options.includeCodeWarning ? await this.codeCapacityWarning(kind) : undefined;
      return {
        ...toRecord(kind, row),
        ...(warning ? { codeCapacityWarning: warning } : {}),
        ...(duplicateWarnings.length > 0 ? { duplicateWarnings } : {}),
      };
    } catch (error) {
      throw mapWriteError(kind, error);
    }
  }

  async update(
    kind: PartyKind,
    actorUserId: string,
    id: string,
    input: PartyWrite & { reason: string; version: number },
    acknowledgements: { acknowledgeNameMatch?: boolean; acknowledgeTaxReview?: boolean },
  ): Promise<PartyRecord & { duplicateWarnings?: string[] }> {
    const duplicateWarnings = await this.assertCustomerDuplicates(kind, input, acknowledgements, id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockParty(tx, kind, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const next = stored(kind, input);
        const changes = fieldChanges(current, next, kind);
        if (changes.length === 0) {
          const unchanged = toRecord(kind, await this.rows(tx, kind).findUniqueOrThrow({ where: { id } }));
          return duplicateWarnings.length > 0 ? { ...unchanged, duplicateWarnings } : unchanged;
        }
        const row = await this.rows(tx, kind).update({
          where: { id },
          data: { ...next, version: { increment: 1 } },
        });
        await writeChanges(tx, kind, id, actorUserId, input.reason, changes);
        const record = toRecord(kind, row);
        return duplicateWarnings.length > 0 ? { ...record, duplicateWarnings } : record;
      });
    } catch (error) {
      throw mapWriteError(kind, error);
    }
  }

  async editCode(
    kind: PartyKind,
    actorUserId: string,
    id: string,
    input: { numericCode: number; reason: string; version: number },
  ): Promise<PartyRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockParty(tx, kind, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        if (current.numericCode === input.numericCode) {
          throw new ConflictException({ statusCode: 409, message: `${KIND_LABEL[kind]} code already exists` });
        }
        await this.reservations(tx, kind).create({
          data: { numericValue: input.numericCode, source: "manual" },
        });
        const code = formatPartyCode(kind, input.numericCode);
        const row = await this.rows(tx, kind).update({
          where: { id },
          data: { code, numericCode: input.numericCode, version: { increment: 1 } },
        });
        await writeChanges(tx, kind, id, actorUserId, input.reason, [
          { fieldName: "code", previousValue: current.code, newValue: code },
        ]);
        return toRecord(kind, row);
      });
    } catch (error) {
      throw mapWriteError(kind, error);
    }
  }

  inactivationPreview(kind: PartyKind, id: string): Promise<{ categoriesDecided: false; categories: [] }> {
    return this.get(kind, id).then(() => ({ categoriesDecided: false, categories: [] }));
  }

  async inactivate(
    kind: PartyKind,
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<PartyRecord> {
    return this.changeStatus(kind, actorUserId, id, "inactive", input);
  }

  async reactivate(
    kind: PartyKind,
    actorUserId: string,
    id: string,
    input: { reason: string; version: number },
  ): Promise<PartyRecord> {
    return this.changeStatus(kind, actorUserId, id, "active", input);
  }

  async history(kind: PartyKind, id: string): Promise<{
    items: Array<{
      id: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      actorUserId: string;
      reason: string;
      createdAt: string;
    }>;
  }> {
    await this.get(kind, id);
    const rows = await this.changes(this.prisma, kind).findMany({
      where: parentWhere(kind, id),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        fieldName: row.fieldName,
        previousValue: row.previousValue,
        newValue: row.newValue,
        actorUserId: row.actorUserId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private async assertCustomerDuplicates(
    kind: PartyKind,
    input: PartyWrite,
    acknowledgements: { acknowledgeNameMatch?: boolean; acknowledgeTaxReview?: boolean },
    excludeId?: string,
  ): Promise<string[]> {
    if (kind !== "customer") {
      return [];
    }
    const exclude = excludeId ? { id: { not: excludeId } } : {};
    const [nameRows, taxRows] = await Promise.all([
      this.prisma.customer.findMany({
        where: { ...exclude, companyName: { equals: input.companyName, mode: "insensitive" } },
        select: { companyName: true, taxId: true },
      }),
      input.taxId
        ? this.prisma.customer.findMany({
            where: { ...exclude, taxId: input.taxId },
            select: { companyName: true, taxId: true },
          })
        : Promise.resolve([]),
    ]);
    const both = taxRows.filter((row) => companyNamesMatch(row.companyName, input.companyName));
    if (both.length > 0) {
      throw new ConflictException({ statusCode: 409, message: BLOCKED });
    }
    const warnings: string[] = [];
    if (!input.taxId && nameRows.length > 0) {
      if (!acknowledgements.acknowledgeNameMatch) {
        throw new ConflictException({ statusCode: 409, message: NAME_WARNING });
      }
      warnings.push(NAME_WARNING);
    }
    if (input.taxId && taxRows.length > 0) {
      if (!acknowledgements.acknowledgeTaxReview) {
        throw new ConflictException({ statusCode: 409, message: TAX_WARNING });
      }
      warnings.push(TAX_WARNING);
    }
    return warnings;
  }

  private async changeStatus(
    kind: PartyKind,
    actorUserId: string,
    id: string,
    status: "active" | "inactive",
    input: { reason: string; version: number },
  ): Promise<PartyRecord> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockParty(tx, kind, id);
      if (current.version !== input.version) {
        throw new ConflictException({ statusCode: 409, message: "Version conflict" });
      }
      if (current.status === status) {
        throw new ConflictException({
          statusCode: 409,
          message:
            status === "active"
              ? `${KIND_LABEL[kind]} is already active`
              : `${KIND_LABEL[kind]} is already inactive`,
        });
      }
      const row = await this.rows(tx, kind).update({
        where: { id },
        data: { status, version: { increment: 1 } },
      });
      await writeChanges(tx, kind, id, actorUserId, input.reason, [
        { fieldName: "status", previousValue: current.status, newValue: status },
      ]);
      return toRecord(kind, row);
    });
  }

  private async codeCapacityWarning(kind: PartyKind): Promise<CodeCapacityWarning | undefined> {
    const remaining = await this.availableCodes(kind);
    if (remaining >= PARTY_CODE_WARNING_BELOW) {
      return undefined;
    }
    return { remaining };
  }

  private async availableCodes(kind: PartyKind): Promise<number> {
    const sequence = sequenceName(kind);
    const reservations = reservationTable(kind);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ available: number }>>(
      `WITH seq AS (
        SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END::int AS issued_through
        FROM ${sequence}
      )
      SELECT GREATEST(
        0,
        $1::int - seq.issued_through - (
          SELECT COUNT(*)::int FROM ${reservations} reserved
          WHERE reserved.numeric_value > seq.issued_through
            AND reserved.numeric_value <= $1::int
        )
      )::int AS available
      FROM seq`,
      PARTY_CODE_MAX,
    );
    return Number(rows[0]?.available ?? 0);
  }

  private async reserveGenerated(kind: PartyKind): Promise<number> {
    const sequence = sequenceName(kind);
    for (let attempt = 0; attempt < 10000; attempt += 1) {
      let numeric: number;
      try {
        const rows = await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
          `SELECT nextval('${sequence}')::int AS n`,
        );
        numeric = Number(rows[0]?.n);
      } catch (error) {
        if (sequenceExhausted(error)) {
          throw new ConflictException({ statusCode: 409, message: `${KIND_LABEL[kind]} codes are exhausted` });
        }
        throw error;
      }
      if (!Number.isInteger(numeric) || numeric < 1 || numeric > PARTY_CODE_MAX) {
        throw new ConflictException({ statusCode: 409, message: `${KIND_LABEL[kind]} codes are exhausted` });
      }
      try {
        await this.reservations(this.prisma, kind).create({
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
    throw new ConflictException({ statusCode: 409, message: `${KIND_LABEL[kind]} codes are exhausted` });
  }

  private rows(db: PrismaService | Tx, kind: PartyKind): PartyDelegate {
    if (kind === "customer") return db.customer as unknown as PartyDelegate;
    if (kind === "shipper") return db.shipper as unknown as PartyDelegate;
    return db.consignee as unknown as PartyDelegate;
  }

  private reservations(db: PrismaService | Tx, kind: PartyKind): ReservationDelegate {
    if (kind === "customer") return db.customerCodeReservation as unknown as ReservationDelegate;
    if (kind === "shipper") return db.shipperCodeReservation as unknown as ReservationDelegate;
    return db.consigneeCodeReservation as unknown as ReservationDelegate;
  }

  private changes(db: PrismaService | Tx, kind: PartyKind): ChangeDelegate {
    if (kind === "customer") return db.customerFieldChange as unknown as ChangeDelegate;
    if (kind === "shipper") return db.shipperFieldChange as unknown as ChangeDelegate;
    return db.consigneeFieldChange as unknown as ChangeDelegate;
  }
}

type PartyRow = {
  id: string;
  code: string;
  companyName: string;
  taxId: string | null;
  afdsCustomerCode?: string | null;
  address: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
  country: string;
  phone: string | null;
  email: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

type PartyDelegate = {
  count(args: { where: object }): Promise<number>;
  findMany(args: object): Promise<PartyRow[]>;
  findUnique(args: { where: { id: string } }): Promise<PartyRow | null>;
  findUniqueOrThrow(args: { where: { id: string } }): Promise<PartyRow>;
  create(args: { data: object }): Promise<PartyRow>;
  update(args: { where: { id: string }; data: object }): Promise<PartyRow>;
};

type ReservationDelegate = {
  create(args: { data: { numericValue: number; source: "generated" | "manual" } }): Promise<unknown>;
};

type ChangeDelegate = {
  findMany(args: object): Promise<Array<{
    id: string;
    fieldName: string;
    previousValue: string | null;
    newValue: string | null;
    actorUserId: string;
    reason: string;
    createdAt: Date;
  }>>;
};

function stored(kind: PartyKind, input: PartyWrite) {
  return {
    companyName: input.companyName,
    taxId: input.taxId,
    ...(kind === "customer" ? { afdsCustomerCode: input.afdsCustomerCode } : {}),
    address: input.address,
    subDistrict: input.subDistrict,
    district: input.district,
    province: input.province,
    postalCode: input.postalCode,
    country: input.country,
    phone: input.phone,
    email: input.email,
  };
}

function toRecord(kind: PartyKind, row: {
  id: string;
  code: string;
  companyName: string;
  taxId: string | null;
  address: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
  country: string;
  phone: string | null;
  email: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  afdsCustomerCode?: string | null;
}): PartyRecord {
  return {
    id: row.id,
    code: row.code,
    companyName: row.companyName,
    taxId: row.taxId,
    afdsCustomerCode: kind === "customer" ? row.afdsCustomerCode ?? null : null,
    address: row.address,
    subDistrict: row.subDistrict,
    district: row.district,
    province: row.province,
    postalCode: row.postalCode,
    country: row.country,
    phone: row.phone,
    email: row.email,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function fieldChanges(current: PartyWrite, next: ReturnType<typeof stored>, kind: PartyKind): Change[] {
  const pairs: Array<[string, string | null, string | null]> = [
    ["companyName", current.companyName, next.companyName],
    ["taxId", current.taxId, next.taxId ?? null],
    ["address", current.address, next.address],
    ["subDistrict", current.subDistrict, next.subDistrict],
    ["district", current.district, next.district],
    ["province", current.province, next.province],
    ["postalCode", current.postalCode, next.postalCode],
    ["country", current.country, next.country],
    ["phone", current.phone, next.phone ?? null],
    ["email", current.email, next.email ?? null],
  ];
  if (kind === "customer") {
    pairs.push(["afdsCustomerCode", current.afdsCustomerCode, next.afdsCustomerCode ?? null]);
  }
  return pairs
    .filter(([, previous, value]) => previous !== value)
    .map(([fieldName, previousValue, newValue]) => ({ fieldName, previousValue, newValue }));
}

async function lockParty(tx: Tx, kind: PartyKind, id: string): Promise<LockedParty> {
  const table = tableName(kind);
  const rows = await tx.$queryRawUnsafe<LockedParty[]>(
    `SELECT id, code, numeric_code AS "numericCode", company_name AS "companyName", tax_id AS "taxId",
      ${kind === "customer" ? "afds_customer_code" : "NULL::text"} AS "afdsCustomerCode",
      address, sub_district AS "subDistrict", district, province, postal_code AS "postalCode",
      country, phone, email, status::text AS status, version
     FROM ${table} WHERE id = $1::uuid FOR UPDATE`,
    id,
  );
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: `${KIND_LABEL[kind]} not found` });
  }
  return {
    ...row,
    numericCode: Number(row.numericCode),
    version: Number(row.version),
    afdsCustomerCode: row.afdsCustomerCode ?? null,
  };
}

async function writeChanges(
  tx: Tx,
  kind: PartyKind,
  id: string,
  actorUserId: string,
  reason: string,
  changes: Change[],
): Promise<void> {
  const data = changes.map((change) => ({
    ...parentId(kind, id),
    fieldName: change.fieldName,
    previousValue: change.previousValue,
    newValue: change.newValue,
    actorUserId,
    reason,
  }));
  if (kind === "customer") {
    await tx.customerFieldChange.createMany({ data: data as never });
    return;
  }
  if (kind === "shipper") {
    await tx.shipperFieldChange.createMany({ data: data as never });
    return;
  }
  await tx.consigneeFieldChange.createMany({ data: data as never });
}

function parentId(kind: PartyKind, id: string): Record<string, string> {
  if (kind === "customer") return { customerId: id };
  if (kind === "shipper") return { shipperId: id };
  return { consigneeId: id };
}

function parentWhere(kind: PartyKind, id: string): Record<string, string> {
  return parentId(kind, id);
}

function tableName(kind: PartyKind): string {
  if (kind === "customer") return "customers";
  if (kind === "shipper") return "shippers";
  return "consignees";
}

function sequenceName(kind: PartyKind): string {
  if (kind === "customer") return "customer_code_seq";
  if (kind === "shipper") return "shipper_code_seq";
  return "consignee_code_seq";
}

function reservationTable(kind: PartyKind): string {
  if (kind === "customer") return "customer_code_reservations";
  if (kind === "shipper") return "shipper_code_reservations";
  return "consignee_code_reservations";
}

function isUniqueConflict(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function mapWriteError(kind: PartyKind, error: unknown): unknown {
  if (!isUniqueConflict(error)) {
    return error;
  }
  return new ConflictException({ statusCode: 409, message: `${KIND_LABEL[kind]} code already exists` });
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
