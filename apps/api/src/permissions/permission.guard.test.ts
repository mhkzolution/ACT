import "reflect-metadata";
import { type ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import type { AuthenticatedCaller } from "../auth/auth.service";
import { PermissionGuard } from "./permission.guard";
import { RequirePermission } from "./require-permission.decorator";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const UNAUTHORIZED = { statusCode: 401, message: "Unauthorized" };

describe("PermissionGuard", () => {
  const guard = new PermissionGuard(new Reflector());

  it("fails closed with 403 when metadata is missing", () => {
    class Host {
      handler(): void {}
    }

    expect(() => guard.canActivate(context(Host.prototype.handler, Host, caller({ "security.manage": "manage" })))).toThrow(
      expect.objectContaining({ response: FORBIDDEN }),
    );
  });

  it("fails closed with 403 when metadata is an empty string", () => {
    class Host {
      @RequirePermission("")
      handler(): void {}
    }

    expect(() => guard.canActivate(context(Host.prototype.handler, Host, caller({ "security.manage": "manage" })))).toThrow(
      expect.objectContaining({ response: FORBIDDEN }),
    );
  });

  it("returns 401 when request.auth is missing", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }

    expect(() => guard.canActivate(context(Host.prototype.handler, Host, undefined))).toThrow(
      expect.objectContaining({ response: UNAUTHORIZED }),
    );
  });

  it("returns 403 when the permission key is absent, missing, deny, or only view", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }
    const handler = Host.prototype.handler;

    expect(() => guard.canActivate(context(handler, Host, caller({})))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(handler, Host, caller({ "security.manage": "deny" })))).toThrow(
      expect.objectContaining({ response: FORBIDDEN }),
    );
    expect(() => guard.canActivate(context(handler, Host, caller({ "security.manage": "view" })))).toThrow(
      expect.objectContaining({ response: FORBIDDEN }),
    );
  });

  it("allows manage for the required permission", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }

    expect(guard.canActivate(context(Host.prototype.handler, Host, caller({ "security.manage": "manage" })))).toBe(
      true,
    );
  });

  it("reads method metadata before controller metadata", () => {
    @RequirePermission("users.manage")
    class Host {
      @RequirePermission("security.manage")
      overridden(): void {}

      plain(): void {}
    }

    expect(
      guard.canActivate(
        context(Host.prototype.overridden, Host, caller({ "security.manage": "manage" })),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(context(Host.prototype.plain, Host, caller({ "security.manage": "manage" }))),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
  });

  it("does not query the database", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }

    expect(Object.keys(guard)).toEqual(["reflector"]);
    const result = guard.canActivate(
      context(Host.prototype.handler, Host, caller({ "security.manage": "manage" })),
    );
    expect(result).toBe(true);
  });

  it("allows SUPER_ADMIN when the stored effect is deny or missing", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }
    const superAdmin = {
      user: { id: "user-1", email: "user@act.local", role: "SUPER_ADMIN", status: "active" as const },
      permissions: { "security.manage": "deny" as const },
    };
    expect(guard.canActivate(context(Host.prototype.handler, Host, superAdmin))).toBe(true);
    expect(guard.canActivate(context(Host.prototype.handler, Host, { ...superAdmin, permissions: {} }))).toBe(true);
  });

  it("still rejects ADMIN when the stored effect is deny", () => {
    @RequirePermission("security.manage")
    class Host {
      handler(): void {}
    }
    expect(() =>
      guard.canActivate(context(Host.prototype.handler, Host, caller({ "security.manage": "deny" }))),
    ).toThrow(expect.objectContaining({ response: FORBIDDEN }));
  });
});

function caller(permissions: AuthenticatedCaller["permissions"]): AuthenticatedCaller {
  return {
    user: { id: "user-1", email: "user@act.local", role: "ADMIN", status: "active" },
    permissions,
  };
}

function context(
  handler: (...args: never[]) => void,
  classRef: new (...args: never[]) => unknown,
  auth: AuthenticatedCaller | undefined,
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => classRef,
    switchToHttp: () => ({
      getRequest: () => ({
        auth,
        header: () => undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}
