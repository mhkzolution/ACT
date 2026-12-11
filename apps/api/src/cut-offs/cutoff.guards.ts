import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, ROLE_CODES, type EffectivePermission } from "../permissions/effective-permission";

const READ_ROLES = new Set<string>(ROLE_CODES);

function writeGuard(key: string) {
  @Injectable()
  class CutoffWriteGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
      if (!request.auth) {
        throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
      }
      const effect: EffectivePermission = request.auth.permissions[key] ?? "missing";
      if (!permits(request.auth.user.role, effect, "manage")) {
        throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
      }
      return true;
    }
  }
  return CutoffWriteGuard;
}

@Injectable()
export class CutoffReadGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    if (!READ_ROLES.has(request.auth.user.role)) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}

export const CutoffCreateGuard = writeGuard("cutoff.create");
export const CutoffUpdateGuard = writeGuard("cutoff.update");
export const CutoffDeleteGuard = writeGuard("cutoff.delete");
