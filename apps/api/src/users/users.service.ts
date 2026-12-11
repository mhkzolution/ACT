import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { hashPassword } from "../auth/password-hasher";
import { PrismaService } from "../prisma/prisma.service";

export type UserRecord = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  role: string;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

type ProfileInput = {
  firstName?: string;
  lastName?: string;
  nickname?: string;
};

export type UserListQuery = {
  page: number;
  limit: number;
  order: "asc" | "desc";
  email?: string;
  role?: "SUPER_ADMIN" | "ADMIN" | "CS" | "DOC";
  status?: "active" | "inactive";
};

export function userListOrder(order: "asc" | "desc"): [{ email: "asc" | "desc" }, { id: "asc" }] {
  return [{ email: order }, { id: "asc" }];
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: UserListQuery): Promise<{ items: UserRecord[]; page: number; limit: number; total: number }> {
    const email = query.email?.toLowerCase() ?? "";
    const emailIds = email ? await literalEmailIds(this.prisma, email) : undefined;
    if (emailIds && emailIds.length === 0) {
      return { items: [], page: query.page, limit: query.limit, total: 0 };
    }
    const where = userListWhere(query, emailIds);
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: { role: true },
        orderBy: userListOrder(query.order),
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
    input: { email: string; password: string; role: string } & Required<ProfileInput>,
  ): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    const profile = storedProfile(input);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.findUniqueOrThrow({ where: { code: input.role } });
        const user = await tx.user.create({
          data: {
            email,
            firstName: profile.firstName,
            lastName: profile.lastName,
            nickname: profile.nickname,
            passwordHash,
            roleId: role.id,
            status: "active",
          },
        });
        await writeAudit(tx, actorUserId, "user.create", user.id);
        return toUserRecord({ ...user, role });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ statusCode: 409, message: "Email already exists" });
      }
      throw error;
    }
  }

  async updateEmail(
    actorUserId: string,
    id: string,
    input: { email: string; version: number } & ProfileInput,
  ): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const version = input.version;
    const profile = storedProfile(input);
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
        rejectOtherSuperAdmin(actorUserId, existing);
        const user = await tx.user.update({
          where: { id },
          data: { email, ...profile, version: { increment: 1 } },
          include: { role: true },
        });
        await writeAudit(tx, actorUserId, "user.update", user.id);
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
      const existing = await lockedUser(tx, id, version);
      rejectOtherSuperAdmin(actorUserId, existing);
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
      const existing = await lockedUser(tx, id, version);
      rejectOtherSuperAdmin(actorUserId, existing);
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
): Promise<{ id: string; role: { code: string } }> {
  await lockUser(tx, id);
  const existing = await tx.user.findUnique({ where: { id }, include: { role: true } });
  if (!existing) {
    throw new NotFoundException({ statusCode: 404, message: "User not found" });
  }
  if (existing.version !== version) {
    throw new ConflictException({ statusCode: 409, message: "Version conflict" });
  }
  return existing;
}

function rejectOtherSuperAdmin(actorUserId: string, user: { id: string; role: { code: string } }): void {
  if (user.role.code === "SUPER_ADMIN" && user.id !== actorUserId) {
    throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
  }
}

function userListWhere(query: UserListQuery, emailIds?: string[]): Prisma.UserWhereInput {
  return {
    ...(emailIds ? { id: { in: emailIds } } : {}),
    ...(query.role ? { role: { code: query.role } } : {}),
    ...(query.status ? { status: query.status } : {}),
  };
}

function literalEmailIds(prisma: PrismaService, email: string): Promise<string[]> {
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE strpos(email, ${email}) > 0
  `.then((rows) => rows.map((row) => row.id));
}

function writeAudit(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  action: string,
  targetId: string,
): Promise<unknown> {
  return tx.$executeRaw`
    INSERT INTO security_audit_events (id, actor_user_id, action, target_type, target_id, created_at)
    VALUES (gen_random_uuid(), ${actorUserId}::uuid, ${action}, 'user', ${targetId}::uuid, CURRENT_TIMESTAMP)
  `;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function storedProfile(input: ProfileInput): {
  firstName?: string;
  lastName?: string;
  nickname?: string;
} {
  return {
    ...(input.firstName !== undefined ? { firstName: input.firstName.trim() } : {}),
    ...(input.lastName !== undefined ? { lastName: input.lastName.trim() } : {}),
    ...(input.nickname !== undefined ? { nickname: input.nickname.trim() } : {}),
  };
}

function toUserRecord(row: {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  role: { code: string };
}): UserRecord {
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    nickname: row.nickname,
    role: row.role.code,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
