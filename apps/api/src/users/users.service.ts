import { Injectable } from "@nestjs/common";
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
