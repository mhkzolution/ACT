import "reflect-metadata";
import { type ExecutionContext, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { AuthenticatedCaller } from "../auth/auth.service";
import { TrackingEventCreateGuard } from "./tracking-event-create.guard";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const UNAUTHORIZED = { statusCode: 401, message: "Unauthorized" };

describe("TrackingEventCreateGuard", () => {
  const guard = new TrackingEventCreateGuard();

  it("returns 401 when request.auth is missing", () => {
    expect(() => guard.canActivate(context(undefined))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context(undefined))).toThrow(
      expect.objectContaining({ response: UNAUTHORIZED }),
    );
  });

  it("returns 403 when tracking_event.create is missing", () => {
    expect(() => guard.canActivate(context(caller({})))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(caller({})))).toThrow(
      expect.objectContaining({ response: FORBIDDEN }),
    );
  });

  it("returns 403 when tracking_event.create is deny", () => {
    expect(() =>
      guard.canActivate(context(caller({ "tracking_event.create": "deny" }))),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
  });

  it("returns 403 when tracking_event.create is view", () => {
    expect(() =>
      guard.canActivate(context(caller({ "tracking_event.create": "view" }))),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
  });

  it("passes when tracking_event.create is manage", () => {
    expect(
      guard.canActivate(context(caller({ "tracking_event.create": "manage" }))),
    ).toBe(true);
  });

  it("allows SUPER_ADMIN when tracking_event.create is deny or missing", () => {
    const superAdmin = {
      user: { id: "user-1", email: "user@act.local", role: "SUPER_ADMIN", status: "active" as const },
      permissions: { "tracking_event.create": "deny" as const },
    };
    expect(guard.canActivate(context(superAdmin))).toBe(true);
    expect(guard.canActivate(context({ ...superAdmin, permissions: {} }))).toBe(true);
  });

  it("does not accept booking.update in place of tracking_event.create", () => {
    expect(() =>
      guard.canActivate(
        context(
          caller({
            "booking.update": "manage",
            "booking.view": "manage",
          }),
        ),
      ),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
    expect(() =>
      guard.canActivate(
        context(
          caller({
            "booking.update": "manage",
            "tracking_event.create": "view",
          }),
        ),
      ),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
    expect(
      guard.canActivate(
        context(
          caller({
            "booking.update": "deny",
            "tracking_event.create": "manage",
          }),
        ),
      ),
    ).toBe(true);
  });
});

function caller(permissions: AuthenticatedCaller["permissions"]): AuthenticatedCaller {
  return {
    user: { id: "user-1", email: "user@act.local", role: "DOC", status: "active" },
    permissions,
  };
}

function context(auth: AuthenticatedCaller | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        auth,
        header: () => undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}
