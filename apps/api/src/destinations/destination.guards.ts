import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

type AccessLevel = "view" | "manage";

function requirePermission(
  request: AuthenticatedRequest,
  key: string,
  level: AccessLevel,
): boolean {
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
export class DestinationViewGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "destination.view", "view");
  }
}

@Injectable()
export class DestinationUpdateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "destination.create_update", "manage");
  }
}

@Injectable()
export class DestinationCodeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "destination.code_update", "manage");
  }
}

@Injectable()
export class DestinationHistoryGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return requirePermission(request, "destination_history.view", "view");
  }
}
