import "reflect-metadata";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { REQUIRED_PERMISSION_KEY, RequirePermission } from "./require-permission.decorator";

describe("RequirePermission", () => {
  const reflector = new Reflector();

  it("stores the permission key under act.requiredPermission", () => {
    class Sample {
      @RequirePermission("security.manage")
      handler(): void {}
    }

    expect(Reflect.getMetadata(REQUIRED_PERMISSION_KEY, Sample.prototype.handler)).toBe("security.manage");
    expect(REQUIRED_PERMISSION_KEY).toBe("act.requiredPermission");
  });

  it("stores an empty string instead of treating it as allow", () => {
    class Sample {
      @RequirePermission("")
      handler(): void {}
    }

    expect(Reflect.getMetadata(REQUIRED_PERMISSION_KEY, Sample.prototype.handler)).toBe("");
  });

  it("rejects a second decorator on the same method", () => {
    expect(() => {
      class Sample {
        @RequirePermission("users.manage")
        @RequirePermission("security.manage")
        handler(): void {}
      }
      return Sample;
    }).toThrow(/already declared/);
  });

  it("rejects a second decorator on the same controller", () => {
    expect(() => {
      @RequirePermission("users.manage")
      @RequirePermission("security.manage")
      class Sample {}
      return Sample;
    }).toThrow(/already declared/);
  });

  it("lets method metadata override controller metadata and falls back when the method has none", () => {
    @RequirePermission("security.manage")
    class Sample {
      plain(): void {}

      @RequirePermission("users.manage")
      overridden(): void {}

      @RequirePermission("")
      empty(): void {}
    }

    expect(reflector.getAllAndOverride(REQUIRED_PERMISSION_KEY, [Sample.prototype.plain, Sample])).toBe(
      "security.manage",
    );
    expect(reflector.getAllAndOverride(REQUIRED_PERMISSION_KEY, [Sample.prototype.overridden, Sample])).toBe(
      "users.manage",
    );
    expect(reflector.getAllAndOverride(REQUIRED_PERMISSION_KEY, [Sample.prototype.empty, Sample])).toBe("");
  });
});
