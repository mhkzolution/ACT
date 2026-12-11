import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

const TRACKING_CURRENT_UPDATE = "tracking.current.update";

@Injectable()
export class TrackingCurrentUpdateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const effect: EffectivePermission = request.auth.permissions[TRACKING_CURRENT_UPDATE] ?? "missing";
    if (!permits(request.auth.user.role, effect, "manage")) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}
