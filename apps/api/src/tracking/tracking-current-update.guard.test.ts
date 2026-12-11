import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { ExecutionContext } from "@nestjs/common";
import { TrackingCurrentUpdateGuard } from "./tracking-current-update.guard";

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

describe("TrackingCurrentUpdateGuard", () => {
  const guard = new TrackingCurrentUpdateGuard();

  it("returns 401 when the request is anonymous", () => {
    expect(() => guard.canActivate(context(undefined))).toThrow(UnauthorizedException);
  });

  it("returns 403 for a missing key, a view effect, tracking.view, or booking.update", () => {
    expect(() => guard.canActivate(context(caller("ADMIN", {})))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller("CS", { "tracking.current.update": "view" })))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller("DOC", { "tracking.view": "manage" })))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller("ADMIN", { "booking.update": "manage" })))).toThrow(ForbiddenException);
  });

  it("passes manage for ADMIN, CS, and DOC", () => {
    expect(guard.canActivate(context(caller("ADMIN", { "tracking.current.update": "manage" })))).toBe(true);
    expect(guard.canActivate(context(caller("CS", { "tracking.current.update": "manage" })))).toBe(true);
    expect(guard.canActivate(context(caller("DOC", { "tracking.current.update": "manage" })))).toBe(true);
  });

  it("allows SUPER_ADMIN when the grant is missing or deny", () => {
    expect(guard.canActivate(context(caller("SUPER_ADMIN", {})))).toBe(true);
    expect(guard.canActivate(context(caller("SUPER_ADMIN", { "tracking.current.update": "deny" })))).toBe(true);
  });
});
