import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { hashPassword } from "../auth/password-hasher";
import { PrismaService } from "../prisma/prisma.service";

export type UserRecord = {
  id: string;
  email: string;
  role: string;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type UserListQuery = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: UserListQuery): Promise<{ items: UserRecord[]; page: number; limit: number; total: number }> {
    const [total, rows] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.findMany({
        include: { role: true },
        orderBy: [{ email: query.order }, { id: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      items: rows.map((row) => toUserRecord(row)),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async roles(): Promise<Array<{ code: string; name: string }>> {
    const roles = await this.prisma.role.findMany({ orderBy: { code: "asc" } });
    return roles.map((role) => ({ code: role.code, name: role.name }));
  }

  async create(
    actorUserId: string,
    input: { email: string; password: string; role: string },
  ): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.findUniqueOrThrow({ where: { code: input.role } });
        const user = await tx.user.create({
          data: {
            email,
            passwordHash,
            roleId: role.id,
            status: "active",
          },
        });
        await tx.securityAuditEvent.create({
          data: {
            actorUserId,
            action: "user.create",
            targetType: "user",
            targetId: user.id,
          },
        });
        return toUserRecord({ ...user, role });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ statusCode: 409, message: "Email already exists" });
      }
      throw error;
    }
  }

  async updateEmail(actorUserId: string, id: string, emailInput: string, version: number): Promise<UserRecord> {
    const email = emailInput.trim().toLowerCase();
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, id);
        const existing = await tx.user.findUnique({ where: { id }, include: { role: true } });
        if (!existing) {
          throw new NotFoundException({ statusCode: 404, message: "User not found" });
        }
        if (existing.version !== version) {
          throw new ConflictException({ statusCode: 409, message: "Version conflict" });
        }
        const user = await tx.user.update({
          where: { id },
          data: { email, version: { increment: 1 } },
          include: { role: true },
        });
        await tx.securityAuditEvent.create({
          data: {
            actorUserId,
            action: "user.update",
            targetType: "user",
            targetId: user.id,
          },
        });
        return toUserRecord(user);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ statusCode: 409, message: "Email already exists" });
      }
      throw error;
    }
  }

  async setStatus(
    actorUserId: string,
    id: string,
    version: number,
    status: "active" | "inactive",
  ): Promise<UserRecord> {
    const action = status === "active" ? "user.activate" : "user.deactivate";
    return this.prisma.$transaction(async (tx) => {
      await lockedUser(tx, id, version);
      if (status === "inactive") {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      const user = await tx.user.update({
        where: { id },
        data: { status, version: { increment: 1 } },
        include: { role: true },
      });
      await writeAudit(tx, actorUserId, action, user.id);
      return toUserRecord(user);
    });
  }

  async changeRole(actorUserId: string, id: string, version: number, roleCode: string): Promise<UserRecord> {
    return this.prisma.$transaction(async (tx) => {
      await lockedUser(tx, id, version);
      const role = await tx.role.findUniqueOrThrow({ where: { code: roleCode } });
      const user = await tx.user.update({
        where: { id },
        data: { roleId: role.id, version: { increment: 1 } },
        include: { role: true },
      });
      await writeAudit(tx, actorUserId, "user.role", user.id);
      return toUserRecord(user);
    });
  }
}

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM users WHERE id = CAST(${userId} AS uuid) FOR UPDATE
  `;
}

async function lockedUser(
  tx: Prisma.TransactionClient,
  id: string,
  version: number,
): Promise<{ id: string }> {
  await lockUser(tx, id);
  const existing = await tx.user.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundException({ statusCode: 404, message: "User not found" });
  }
  if (existing.version !== version) {
    throw new ConflictException({ statusCode: 409, message: "Version conflict" });
  }
  return existing;
}

function writeAudit(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  action: string,
  targetId: string,
): Promise<unknown> {
  return tx.securityAuditEvent.create({
    data: {
      actorUserId,
      action,
      targetType: "user",
      targetId,
    },
  });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function toUserRecord(row: {
  id: string;
  email: string;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  role: { code: string };
}): UserRecord {
  return {
    id: row.id,
    email: row.email,
    role: row.role.code,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
