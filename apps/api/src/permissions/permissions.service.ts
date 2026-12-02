import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { effectivePermission, type PermissionEffect, type RolePermissionRow } from "./effective-permission";

export type PermissionEffectRecord = {
  role: string;
  effect: PermissionEffect;
};

export type PermissionEntry = {
  key: string;
  resource: string;
  action: string;
  effects: PermissionEffectRecord[];
};

@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<{ permissions: PermissionEntry[] }> {
    const [permissions, roles, grants] = await Promise.all([
      this.prisma.permission.findMany(),
      this.prisma.role.findMany(),
      this.prisma.rolePermission.findMany({ include: { role: true, permission: true } }),
    ]);
    const rows: RolePermissionRow[] = grants.map((grant) => ({
      roleCode: grant.role.code,
      permissionKey: grant.permission.key,
      effect: grant.effect,
    }));
    const sortedRoles = [...roles].sort((left, right) => compareCodePoint(left.code, right.code));
    return {
      permissions: [...permissions]
        .sort((left, right) => compareCodePoint(left.key, right.key))
        .map((permission) => ({
          key: permission.key,
          resource: permission.resource,
          action: permission.action,
          effects: sortedRoles.flatMap((role) => {
            const effect = effectivePermission(rows, role.code, permission.key);
            return effect === "missing" ? [] : [{ role: role.code, effect }];
          }),
        })),
    };
  }
}

function compareCodePoint(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftPoints[index]?.codePointAt(0) ?? 0) - (rightPoints[index]?.codePointAt(0) ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return leftPoints.length - rightPoints.length;
}
