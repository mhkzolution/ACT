import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { ExecutionContext } from "@nestjs/common";
import { TrackingViewGuard } from "./tracking-view.guard";

function context(auth: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ auth }),
    }),
  } as ExecutionContext;
}

function caller(role: string, permissions: Record<string, "manage" | "view" | "deny">) {
  return {
    user: { id: "10000000-0000-4000-8000-000000000010", role, status: "active" as const },
    permissions,
  };
}

describe("TrackingViewGuard", () => {
  const guard = new TrackingViewGuard();

  it("returns 401 when the request is anonymous", () => {
    expect(() => guard.canActivate(context(undefined))).toThrow(UnauthorizedException);
  });

  it("returns 403 when tracking.view is missing, deny, or when only booking.update is manage", () => {
    expect(() => guard.canActivate(context(caller("ADMIN", {})))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller("CS", { "tracking.view": "deny" })))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller("DOC", { "booking.update": "manage" })))).toThrow(ForbiddenException);
  });

  it("passes view and manage effects for ordinary roles", () => {
    expect(guard.canActivate(context(caller("ADMIN", { "tracking.view": "view" })))).toBe(true);
    expect(guard.canActivate(context(caller("CS", { "tracking.view": "view" })))).toBe(true);
    expect(guard.canActivate(context(caller("DOC", { "tracking.view": "manage" })))).toBe(true);
  });

  it("allows SUPER_ADMIN when tracking.view is missing or deny", () => {
    expect(guard.canActivate(context(caller("SUPER_ADMIN", {})))).toBe(true);
    expect(guard.canActivate(context(caller("SUPER_ADMIN", { "tracking.view": "deny" })))).toBe(true);
  });
});
