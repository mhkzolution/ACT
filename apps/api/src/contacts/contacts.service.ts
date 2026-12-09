import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { ContactParentType } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { contactEmailKey, normalizeOptionalText } from "../parties/party.rules";

const EMAIL_EXISTS = "Contact email already exists";
const PARENT_INACTIVE = "Contact parent is inactive";
const REACTIVATED_REASON = "Inactive duplicate reactivated";

export type ContactWrite = {
  parentType: ContactParentType;
  parentId: string;
  contactName: string;
  position: string | null;
  department: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  notes: string | null;
};

export type ContactRecord = ContactWrite & {
  id: string;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
  reactivated?: boolean;
};

type Tx = Parameters<Parameters<PrismaService["$transaction"]>[0]>[0];

@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: {
    q?: string;
    parentType?: ContactParentType;
    parentId?: string;
    status?: "active" | "inactive";
    includeInactive?: boolean;
    page: number;
    limit: number;
  }): Promise<{ items: ContactRecord[]; page: number; limit: number; total: number }> {
    const status = query.status ?? (query.includeInactive ? undefined : "active");
    const where = {
      ...(status ? { status } : {}),
      ...(query.parentType ? { parentType: query.parentType } : {}),
      ...(query.parentId ? { parentId: query.parentId } : {}),
      ...(query.q
        ? {
            OR: [
              { contactName: { contains: query.q, mode: "insensitive" as const } },
              { email: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.contact.count({ where }),
      this.prisma.contact.findMany({
        where,
        orderBy: [{ contactName: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items: rows.map((row) => toRecord(row)), page: query.page, limit: query.limit, total };
  }

  async get(id: string): Promise<ContactRecord> {
    const row = await this.prisma.contact.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException({ statusCode: 404, message: "Contact not found" });
    }
    return toRecord(row);
  }

  async create(actorUserId: string, input: ContactWrite): Promise<ContactRecord> {
    const emailKey = contactEmailKey(input.email);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await requireActiveParent(tx, input.parentType, input.parentId);
        if (emailKey) {
          const existing = await tx.contact.findFirst({
            where: { parentType: input.parentType, emailKey },
          });
          if (existing?.status === "active") {
            throw new ConflictException({ statusCode: 409, message: EMAIL_EXISTS });
          }
          if (existing) {
            if (existing.parentId !== input.parentId) {
              throw new ConflictException({ statusCode: 409, message: EMAIL_EXISTS });
            }
            return this.reactivateDuplicate(tx, actorUserId, existing.id, input);
          }
        }
        const row = await tx.contact.create({
          data: {
            ...stored(input),
            emailKey,
            status: "active",
            createdByUserId: actorUserId,
          },
        });
        return toRecord(row);
      });
    } catch (error) {
      throw mapContactError(error);
    }
  }

  async update(
    actorUserId: string,
    id: string,
    input: Omit<ContactWrite, "parentType" | "parentId"> & { reason: string; version: number },
  ): Promise<ContactRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockContact(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const next = {
          contactName: input.contactName,
          position: input.position,
          department: input.department,
          phone: input.phone,
          mobile: input.mobile,
          email: input.email,
          notes: input.notes,
        };
        const emailKey = contactEmailKey(next.email);
        if (emailKey) {
          const existing = await tx.contact.findFirst({
            where: { parentType: current.parentType, emailKey, id: { not: id } },
          });
          if (existing) {
            throw new ConflictException({ statusCode: 409, message: EMAIL_EXISTS });
          }
        }
        const changes = contactChanges(current, next);
        if (changes.length === 0) {
          return toRecord(await tx.contact.findUniqueOrThrow({ where: { id } }));
        }
        const row = await tx.contact.update({
          where: { id },
          data: { ...next, emailKey, version: { increment: 1 } },
        });
        await tx.contactFieldChange.createMany({
          data: changes.map((change) => ({ contactId: id, actorUserId, reason: input.reason, ...change })),
        });
        return toRecord(row);
      });
    } catch (error) {
      throw mapContactError(error);
    }
  }

  inactivationPreview(id: string): Promise<{ categoriesDecided: false; categories: [] }> {
    return this.get(id).then(() => ({ categoriesDecided: false, categories: [] }));
  }

  async inactivate(actorUserId: string, id: string, input: { reason: string; version: number }): Promise<ContactRecord> {
    return this.changeStatus(actorUserId, id, "inactive", input);
  }

  async reactivate(actorUserId: string, id: string, input: { reason: string; version: number }): Promise<ContactRecord> {
    return this.changeStatus(actorUserId, id, "active", input);
  }

  async history(id: string): Promise<{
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
    await this.get(id);
    const rows = await this.prisma.contactFieldChange.findMany({
      where: { contactId: id },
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

  private async reactivateDuplicate(
    tx: Tx,
    actorUserId: string,
    id: string,
    input: ContactWrite,
  ): Promise<ContactRecord> {
    const current = await lockContact(tx, id);
    const next = stored(input);
    const changes = contactChanges(current, next);
    changes.push({ fieldName: "status", previousValue: current.status, newValue: "active" });
    const row = await tx.contact.update({
      where: { id },
      data: { ...next, emailKey: contactEmailKey(input.email), status: "active", version: { increment: 1 } },
    });
    await tx.contactFieldChange.createMany({
      data: changes.map((change) => ({
        contactId: id,
        actorUserId,
        reason: REACTIVATED_REASON,
        ...change,
      })),
    });
    return { ...toRecord(row), reactivated: true };
  }

  private async changeStatus(
    actorUserId: string,
    id: string,
    status: "active" | "inactive",
    input: { reason: string; version: number },
  ): Promise<ContactRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await lockContact(tx, id);
        if (current.version !== input.version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        if (current.status === status) {
          throw new ConflictException({
            statusCode: 409,
            message: status === "active" ? "Contact is already active" : "Contact is already inactive",
          });
        }
        if (status === "active") {
          await requireActiveParent(tx, current.parentType, current.parentId);
        }
        const row = await tx.contact.update({
          where: { id },
          data: { status, version: { increment: 1 } },
        });
        await tx.contactFieldChange.create({
          data: {
            contactId: id,
            fieldName: "status",
            previousValue: current.status,
            newValue: status,
            actorUserId,
            reason: input.reason,
          },
        });
        return toRecord(row);
      });
    } catch (error) {
      throw mapContactError(error);
    }
  }
}

function stored(input: ContactWrite) {
  return {
    parentType: input.parentType,
    parentId: input.parentId,
    contactName: input.contactName,
    position: input.position,
    department: input.department,
    phone: input.phone,
    mobile: input.mobile,
    email: input.email,
    notes: input.notes,
  };
}

function toRecord(row: {
  id: string;
  parentType: ContactParentType;
  parentId: string;
  contactName: string;
  position: string | null;
  department: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  notes: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
}): ContactRecord {
  return {
    id: row.id,
    parentType: row.parentType,
    parentId: row.parentId,
    contactName: row.contactName,
    position: row.position,
    department: row.department,
    phone: row.phone,
    mobile: row.mobile,
    email: row.email,
    notes: row.notes,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function contactChanges(
  current: {
    contactName: string;
    position: string | null;
    department: string | null;
    phone: string | null;
    mobile: string | null;
    email: string | null;
    notes: string | null;
  },
  next: {
    contactName: string;
    position: string | null;
    department: string | null;
    phone: string | null;
    mobile: string | null;
    email: string | null;
    notes: string | null;
  },
): Array<{ fieldName: string; previousValue: string | null; newValue: string | null }> {
  const pairs: Array<[string, string | null, string | null]> = [
    ["contactName", current.contactName, next.contactName],
    ["position", current.position, next.position],
    ["department", current.department, next.department],
    ["phone", current.phone, next.phone],
    ["mobile", current.mobile, next.mobile],
    ["email", current.email, next.email],
    ["notes", current.notes, next.notes],
  ];
  return pairs
    .filter(([, previous, value]) => previous !== value)
    .map(([fieldName, previousValue, newValue]) => ({ fieldName, previousValue, newValue }));
}

async function requireActiveParent(tx: Tx, parentType: ContactParentType, parentId: string): Promise<void> {
  const table = parentType === "customer" ? "customers" : parentType === "shipper" ? "shippers" : "consignees";
  const rows = await tx.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status::text AS status FROM ${table} WHERE id = $1::uuid`,
    parentId,
  );
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Contact parent not found" });
  }
  if (row.status !== "active") {
    throw new ConflictException({ statusCode: 409, message: PARENT_INACTIVE });
  }
}

async function lockContact(tx: Tx, id: string) {
  const rows = await tx.$queryRawUnsafe<Array<{
    id: string;
    parentType: ContactParentType;
    parentId: string;
    contactName: string;
    position: string | null;
    department: string | null;
    phone: string | null;
    mobile: string | null;
    email: string | null;
    notes: string | null;
    status: "active" | "inactive";
    version: number;
  }>>(
    `SELECT id, parent_type AS "parentType", parent_id AS "parentId", contact_name AS "contactName",
      position, department, phone, mobile, email, notes, status::text AS status, version
     FROM contacts WHERE id = $1::uuid FOR UPDATE`,
    id,
  );
  const row = rows[0];
  if (!row) {
    throw new NotFoundException({ statusCode: 404, message: "Contact not found" });
  }
  return { ...row, version: Number(row.version) };
}

function mapContactError(error: unknown): unknown {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    return new ConflictException({ statusCode: 409, message: EMAIL_EXISTS });
  }
  const text = error instanceof Error ? error.message : "";
  if (text.includes("contact parent is inactive")) {
    return new ConflictException({ statusCode: 409, message: PARENT_INACTIVE });
  }
  if (text.includes("contact parent not found")) {
    return new NotFoundException({ statusCode: 404, message: "Contact parent not found" });
  }
  return error;
}

export function blankToNull(value: string | null | undefined): string | null {
  return normalizeOptionalText(value);
}
