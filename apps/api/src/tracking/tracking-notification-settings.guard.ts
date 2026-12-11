import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

const NOTIFICATION_SETTINGS_MANAGE = "notification_settings.manage";

@Injectable()
export class TrackingNotificationSettingsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const effect: EffectivePermission = request.auth.permissions[NOTIFICATION_SETTINGS_MANAGE] ?? "missing";
    if (!permits(request.auth.user.role, effect, "manage")) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}
