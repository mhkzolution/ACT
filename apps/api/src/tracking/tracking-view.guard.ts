import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

const TRACKING_VIEW = "tracking.view";

@Injectable()
export class TrackingViewGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const effect: EffectivePermission = request.auth.permissions[TRACKING_VIEW] ?? "missing";
    if (!permits(request.auth.user.role, effect, "view")) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}
