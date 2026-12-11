import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

function requirePermission(request: AuthenticatedRequest, key: string, level: "view" | "manage"): boolean {
  if (!request.auth) {
    throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
  }
  const effect: EffectivePermission = request.auth.permissions[key] ?? "missing";
  if (!permits(request.auth.user.role, effect, level)) {
    throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
  }
  return true;
}

@Injectable()
export class MonthlyPoolViewGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "spare_space.view", "view");
  }
}

@Injectable()
export class MonthlyPoolUpdateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "spare_space.update", "manage");
  }
}

export class BookingUpdateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "booking.update", "manage");
  }
}
