import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

function guard(key: string, level: "view" | "manage") {
  @Injectable()
  class FreightPermissionGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
      if (!request.auth) {
        throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
      }
      const effect: EffectivePermission = request.auth.permissions[key] ?? "missing";
      if (!permits(request.auth.user.role, effect, level)) {
        throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
      }
      return true;
    }
  }
  return FreightPermissionGuard;
}

export const FreightBookingViewGuard = guard("booking.view", "view");
export const FreightBookingUpdateGuard = guard("booking.update", "manage");
export const DocTaskManageGuard = guard("doc_task.manage", "manage");
