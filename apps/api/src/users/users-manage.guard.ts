import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { permits } from "../permissions/effective-permission";
import type { AuthenticatedRequest } from "../auth/access-token.guard";

@Injectable()
export class UsersManageGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const effect = request.auth.permissions["users.manage"] ?? "missing";
    if (!permits(request.auth.user.role, effect, "manage")) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}
