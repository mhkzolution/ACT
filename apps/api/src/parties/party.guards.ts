import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { permits, type EffectivePermission } from "../permissions/effective-permission";

type AccessLevel = "view" | "manage";

function requirePermission(request: AuthenticatedRequest, key: string, level: AccessLevel): boolean {
  if (!request.auth) {
    throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
  }
  const effect: EffectivePermission = request.auth.permissions[key] ?? "missing";
  if (!permits(request.auth.user.role, effect, level)) {
    throw new ForbiddenException({ statusCode: 403, message: "Forbidden" });
  }
  return true;
}

function guard(key: string, level: AccessLevel) {
  @Injectable()
  class PermissionKeyGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
      return requirePermission(request, key, level);
    }
  }
  return PermissionKeyGuard;
}

export const CustomerViewGuard = guard("customer.view", "view");
export const CustomerUpdateGuard = guard("customer.create_update", "manage");
export const CustomerCodeGuard = guard("customer.code_update", "manage");
export const CustomerHistoryGuard = guard("customer_history.view", "view");
export const ShipperViewGuard = guard("shipper.view", "view");
export const ShipperUpdateGuard = guard("shipper.create_update", "manage");
export const ShipperCodeGuard = guard("shipper.code_update", "manage");
export const ShipperHistoryGuard = guard("shipper_history.view", "view");
export const ConsigneeViewGuard = guard("consignee.view", "view");
export const ConsigneeUpdateGuard = guard("consignee.create_update", "manage");
export const ConsigneeCodeGuard = guard("consignee.code_update", "manage");
export const ConsigneeHistoryGuard = guard("consignee_history.view", "view");
export const ContactViewGuard = guard("contact.view", "view");
export const ContactUpdateGuard = guard("contact.create_update", "manage");
export const ContactHistoryGuard = guard("contact_history.view", "view");
