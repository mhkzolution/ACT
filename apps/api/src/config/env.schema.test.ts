import { describe, expect, it } from "vitest";
import { parseEnv, TEST_JWT_SECRET } from "./env.schema";

const base = {
  DATABASE_URL: "postgresql://act:act@localhost:5432/act?schema=public",
  WEB_ORIGIN: "http://localhost:3000",
  JWT_SECRET: TEST_JWT_SECRET,
};

describe("parseEnv", () => {
  it("applies the default API port", () => {
    expect(parseEnv(base).API_PORT).toBe(3001);
  });

  it("rejects a missing database url", () => {
    expect(() =>
      parseEnv({
        WEB_ORIGIN: "http://localhost:3000",
        JWT_SECRET: TEST_JWT_SECRET,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("rejects a missing jwt secret", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: base.DATABASE_URL,
        WEB_ORIGIN: base.WEB_ORIGIN,
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it("requires https and a real jwt secret in production", () => {
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: "production",
      }),
    ).toThrow(/WEB_ORIGIN|JWT_SECRET/);
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: "production",
        WEB_ORIGIN: "https://app.example",
      }),
    ).toThrow(/JWT_SECRET/);
    expect(
      parseEnv({
        ...base,
        NODE_ENV: "production",
        WEB_ORIGIN: "https://app.example",
        JWT_SECRET: "production-secret-that-is-not-a-placeholder",
      }).WEB_ORIGIN,
    ).toBe("https://app.example");
  });

  it("keeps local http when the runtime is unset", () => {
    expect(parseEnv(base).runtime).toBe("development");
    expect(parseEnv({ ...base, NEXT_PUBLIC_API_URL: "http://localhost:3001" }).runtime).toBe(
      "development",
    );
  });

  it("rejects a misspelled runtime instead of skipping production checks", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "prod" })).toThrow(/NODE_ENV/);
    expect(() => parseEnv({ ...base, NODE_ENV: "Production" })).toThrow(/NODE_ENV/);
  });

  it("rejects https configuration unless the runtime is explicitly production", () => {
    expect(() => parseEnv({ ...base, WEB_ORIGIN: "https://app.example" })).toThrow(/NODE_ENV/);
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: "development",
        NEXT_PUBLIC_API_URL: "https://api.example",
      }),
    ).toThrow(/NODE_ENV/);
  });

  it("validates the public API URL and requires https in production", () => {
    expect(() => parseEnv({ ...base, NEXT_PUBLIC_API_URL: "not a url" })).toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: "production",
        WEB_ORIGIN: "https://app.example",
        JWT_SECRET: "production-secret-that-is-not-a-placeholder",
        NEXT_PUBLIC_API_URL: "http://api.example",
      }),
    ).toThrow(/NEXT_PUBLIC_API_URL/);
    expect(
      parseEnv({
        ...base,
        NODE_ENV: "production",
        WEB_ORIGIN: "https://app.example",
        JWT_SECRET: "production-secret-that-is-not-a-placeholder",
        NEXT_PUBLIC_API_URL: "https://api.example",
      }).publicApiUrl,
    ).toBe("https://api.example");
  });

  it("trusts a proxy hop count only when it is an explicit positive integer", () => {
    expect(parseEnv(base).trustedProxyHops).toBeUndefined();
    expect(parseEnv({ ...base, TRUSTED_PROXY_HOPS: "1" }).trustedProxyHops).toBe(1);
    expect(() => parseEnv({ ...base, TRUSTED_PROXY_HOPS: "true" })).toThrow(/TRUSTED_PROXY_HOPS/);
    expect(() => parseEnv({ ...base, TRUSTED_PROXY_HOPS: "*" })).toThrow(/TRUSTED_PROXY_HOPS/);
    expect(() => parseEnv({ ...base, TRUSTED_PROXY_HOPS: "0" })).toThrow(/TRUSTED_PROXY_HOPS/);
  });
});
