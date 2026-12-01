import { Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { type AbuseHmacConfig, parseEnv } from "../config/env.schema";
import { Prisma } from "../generated/prisma/client";
import {
  effectivePermission,
  type PermissionEffect,
  type RolePermissionRow,
} from "../permissions/effective-permission";
import { PrismaService } from "../prisma/prisma.service";
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken, verifyAccessToken } from "./access-token";
import { abuseEmailHmac, type AbuseHmacMaterial } from "./abuse-hmac";
import { AbuseRedisService } from "./abuse-redis.service";
import { progressiveDelayMs } from "./abuse-delay";
import { hashPassword, verifyPassword } from "./password-hasher";
import { LOGIN_SLEEPER, type LoginSleeper } from "./login-sleeper";
import { hashRefreshToken, newRefreshToken, REFRESH_TOKEN_TTL_MS } from "./refresh-token";

export const AUTH_FAILURE_MESSAGE = "Invalid email or password";

export function serviceUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    statusCode: 503,
    message: "Service unavailable",
  });
}

export type PublicUser = {
  id: string;
  email: string;
  role: string;
  status: "active" | "inactive";
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: PublicUser;
};

export type AuthenticatedCaller = {
  user: PublicUser;
  permissions: Record<string, PermissionEffect>;
};

type UserWithRole = {
  id: string;
  email: string;
  passwordHash: string;
  status: "active" | "inactive";
  role: { code: string };
};

@Injectable()
export class AuthService {
  private readonly secret: string;
  private readonly hmac: AbuseHmacConfig;
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly abuseRedis: AbuseRedisService,
    @Inject(LOGIN_SLEEPER) private readonly sleep: LoginSleeper,
  ) {
    const env = parseEnv(process.env);
    this.secret = env.JWT_SECRET;
    this.hmac = env.abuseHmac;
  }

  async login(email: string, password: string): Promise<AuthSession> {
    const normalized = email.trim().toLowerCase();
    const material = abuseEmailHmac(normalized, this.hmac);
    const admission = await this.abuseRedis.getEmailAdmissionSequence({
      ...emailCounter(material),
      nowMs: Date.now(),
    });
    if (admission.status !== "admitted") {
      throw serviceUnavailable();
    }
    const delayMs = progressiveDelayMs(admission.sequence);
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      include: { role: true },
    });
    const passwordOk = user
      ? await verifyPassword(user.passwordHash, password)
      : await this.rejectUnknownPassword(password);
    if (!user || !passwordOk || user.status !== "active") {
      const recorded = await this.abuseRedis.recordEmailFailure({
        ...emailCounter(material),
        nowMs: Date.now(),
      });
      if (recorded.status !== "completed") {
        throw serviceUnavailable();
      }
      await this.sleep(delayMs);
      throw new UnauthorizedException({
        statusCode: 401,
        message: AUTH_FAILURE_MESSAGE,
      });
    }
    const reset = await this.abuseRedis.resetEmailFailures(emailCounter(material));
    if (reset.status !== "completed") {
      throw serviceUnavailable();
    }
    return this.issueSession(user.id, new Date(Date.now() + REFRESH_TOKEN_TTL_MS));
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const now = new Date();
    const presentedHash = hashRefreshToken(refreshToken);
    const session = await this.prisma.$transaction(async (tx) => {
      const located = await tx.refreshToken.findUnique({
        where: { tokenHash: presentedHash },
      });
      if (!located) {
        return null;
      }
      await lockUser(tx, located.userId);
      const claimed = await tx.refreshToken.updateMany({
        where: {
          tokenHash: presentedHash,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });
      const presented = await tx.refreshToken.findUnique({
        where: { tokenHash: presentedHash },
      });
      if (!presented || claimed.count === 0) {
        if (presented?.revokedAt) {
          await tx.refreshToken.updateMany({
            where: { userId: presented.userId, revokedAt: null },
            data: { revokedAt: now },
          });
        }
        return null;
      }
      const user = await tx.user.findUnique({
        where: { id: presented.userId },
        include: { role: true },
      });
      if (!user || user.status !== "active") {
        await tx.refreshToken.updateMany({
          where: { userId: presented.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }
      const rawNext = newRefreshToken();
      const created = await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashRefreshToken(rawNext),
          expiresAt: presented.expiresAt,
        },
      });
      await tx.refreshToken.update({
        where: { id: presented.id },
        data: { replacedById: created.id },
      });
      return {
        rawNext,
        user,
      };
    });
    if (!session) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: AUTH_FAILURE_MESSAGE,
      });
    }
    return {
      accessToken: await signAccessToken(session.user.id, this.secret),
      refreshToken: session.rawNext,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: publicUser(session.user),
    };
  }

  async logout(refreshToken: string): Promise<void> {
    const now = new Date();
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(refreshToken), revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async deactivateUser(userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      await tx.user.update({
        where: { id: userId },
        data: { status: "inactive" },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  async authenticateAccessToken(token: string): Promise<AuthenticatedCaller> {
    let userId: string;
    try {
      userId = await verifyAccessToken(token, this.secret);
    } catch {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || user.status !== "active") {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    return {
      user: publicUser(user),
      permissions: await this.currentPermissions(user.role.code),
    };
  }

  private async issueSession(userId: string, expiresAt: Date): Promise<AuthSession> {
    const refreshToken = newRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const issued = await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { role: true },
      });
      if (!user || user.status !== "active") {
        return null;
      }
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
      return user;
    });
    if (!issued) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: AUTH_FAILURE_MESSAGE,
      });
    }
    return {
      accessToken: await signAccessToken(issued.id, this.secret),
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: publicUser(issued),
    };
  }

  private async currentPermissions(roleCode: string): Promise<Record<string, PermissionEffect>> {
    const rows = await this.prisma.rolePermission.findMany({
      include: { role: true, permission: true },
    });
    const mapped: RolePermissionRow[] = rows.map((row) => ({
      roleCode: row.role.code,
      permissionKey: row.permission.key,
      effect: row.effect,
    }));
    const permissions: Record<string, PermissionEffect> = {};
    for (const key of new Set(mapped.map((row) => row.permissionKey))) {
      const effect = effectivePermission(mapped, roleCode, key);
      if (effect !== "missing") {
        permissions[key] = effect;
      }
    }
    return permissions;
  }

  private async rejectUnknownPassword(password: string): Promise<false> {
    this.dummyHash ??= hashPassword(randomDummySecret());
    await verifyPassword(await this.dummyHash, password);
    return false;
  }
}

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM users WHERE id = CAST(${userId} AS uuid) FOR UPDATE
  `;
}

function publicUser(user: UserWithRole): PublicUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role.code,
    status: user.status,
  };
}

function randomDummySecret(): string {
  return hashRefreshToken(`${Date.now()}-${Math.random()}`);
}

function emailCounter(material: AbuseHmacMaterial): {
  active: AbuseHmacMaterial["active"];
  previous?: AbuseHmacMaterial["previous"];
} {
  return {
    active: material.active,
    ...(material.previous ? { previous: material.previous } : {}),
  };
}
