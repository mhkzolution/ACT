import { CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits } from "./effective-permission";
import { REQUIRED_PERMISSION_KEY } from "./require-permission.decorator";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    const permissionKey = this.reflector.getAllAndOverride<string | undefined>(REQUIRED_PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (permissionKey === undefined || permissionKey === "") {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    const effect = request.auth.permissions[permissionKey] ?? "missing";
    if (!permits(request.auth.user.role, effect, "manage")) {
      throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
    }
    return true;
  }
}
