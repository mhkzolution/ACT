import { describe, expect, it } from "vitest";
import { parseEnv, TEST_ABUSE_HMAC_SECRET, TEST_JWT_SECRET } from "./env.schema";

const PRODUCTION_HMAC_SECRET = "production-abuse-hmac-secret-not-a-placeholder";

const base = {
  DATABASE_URL: "postgresql://act:act@localhost:5432/act?schema=public",
  WEB_ORIGIN: "http://localhost:3000",
  JWT_SECRET: TEST_JWT_SECRET,
  ABUSE_HMAC_ACTIVE_KEY_VERSION: "1",
  ABUSE_HMAC_SECRET_V1: TEST_ABUSE_HMAC_SECRET,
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
        ABUSE_HMAC_SECRET_V1: PRODUCTION_HMAC_SECRET,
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
        ABUSE_HMAC_SECRET_V1: PRODUCTION_HMAC_SECRET,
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

  it("rejects a missing hmac secret", () => {
    expect(() => parseEnv(omit(base, "ABUSE_HMAC_SECRET_V1"))).toThrow(/ABUSE_HMAC_SECRET_V1/);
    expect(() => parseEnv(omit(base, "ABUSE_HMAC_ACTIVE_KEY_VERSION"))).toThrow(
      /ABUSE_HMAC_ACTIVE_KEY_VERSION/,
    );
    expect(() =>
      parseEnv({
        ...base,
        ABUSE_HMAC_ACTIVE_KEY_VERSION: "2",
        ABUSE_HMAC_SECRET_V1: "previous-abuse-hmac-secret-value-0001",
      }),
    ).toThrow(/ABUSE_HMAC_SECRET_V2/);
    expect(() =>
      parseEnv({
        ...base,
        ABUSE_HMAC_SECRET_V1: "too-short",
      }),
    ).toThrow(/ABUSE_HMAC_SECRET_V1/);
  });

  it("rejects the test hmac secret and the example placeholder in production", () => {
    const production = {
      ...base,
      NODE_ENV: "production",
      WEB_ORIGIN: "https://app.example",
      JWT_SECRET: "production-secret-that-is-not-a-placeholder",
      ABUSE_HMAC_ACTIVE_KEY_VERSION: "1",
    };
    expect(() =>
      parseEnv({
        ...production,
        ABUSE_HMAC_SECRET_V1: TEST_ABUSE_HMAC_SECRET,
      }),
    ).toThrow(/ABUSE_HMAC_SECRET_V1/);
    expect(() =>
      parseEnv({
        ...production,
        ABUSE_HMAC_SECRET_V1: "replace-with-a-random-abuse-hmac-secret-00",
      }),
    ).toThrow(/ABUSE_HMAC_SECRET_V1/);
  });

  it("returns the active hmac key and keeps a previous key during rotation", () => {
    expect(parseEnv(withHmac(base)).abuseHmac).toEqual({
      active: { version: 1, secret: "development-abuse-hmac-secret-value-01" },
    });
    expect(
      parseEnv({
        ...base,
        ABUSE_HMAC_ACTIVE_KEY_VERSION: "2",
        ABUSE_HMAC_SECRET_V1: "previous-abuse-hmac-secret-value-0001",
        ABUSE_HMAC_SECRET_V2: "active-abuse-hmac-secret-value-000002",
      }).abuseHmac,
    ).toEqual({
      active: { version: 2, secret: "active-abuse-hmac-secret-value-000002" },
      previous: { version: 1, secret: "previous-abuse-hmac-secret-value-0001" },
    });
  });

  it("rejects an hmac secret that repeats the jwt secret", () => {
    const shared = "shared-secret-value-that-is-long-enough-00";
    expect(() =>
      parseEnv({
        ...base,
        JWT_SECRET: shared,
        ABUSE_HMAC_ACTIVE_KEY_VERSION: "1",
        ABUSE_HMAC_SECRET_V1: shared,
      }),
    ).toThrow(/ABUSE_HMAC_SECRET_V1/);
  });

  it("accepts an empty trusted proxy cidr list", () => {
    expect(parseEnv(withHmac(base)).trustedProxyCidrs).toEqual([]);
    expect(parseEnv({ ...withHmac(base), TRUSTED_PROXY_CIDRS: "" }).trustedProxyCidrs).toEqual([]);
    expect(parseEnv({ ...withHmac(base), TRUSTED_PROXY_CIDRS: "   " }).trustedProxyCidrs).toEqual(
      [],
    );
  });

  it("accepts explicit IPv4 and IPv6 trusted proxy cidrs", () => {
    expect(
      parseEnv({
        ...withHmac(base),
        TRUSTED_PROXY_CIDRS: "10.0.0.0/8, 2001:db8::/32",
      }).trustedProxyCidrs,
    ).toEqual(["10.0.0.0/8", "2001:db8::/32"]);
  });

  it("rejects a malformed trusted proxy cidr", () => {
    expect(() => parseEnv({ ...withHmac(base), TRUSTED_PROXY_CIDRS: "10.0.0.0" })).toThrow(
      /TRUSTED_PROXY_CIDRS/,
    );
    expect(() => parseEnv({ ...withHmac(base), TRUSTED_PROXY_CIDRS: "10.0.0.0/33" })).toThrow(
      /TRUSTED_PROXY_CIDRS/,
    );
    expect(() => parseEnv({ ...withHmac(base), TRUSTED_PROXY_CIDRS: "not-a-cidr" })).toThrow(
      /TRUSTED_PROXY_CIDRS/,
    );
  });

  it("leaves redis unconfigured until a host is supplied", () => {
    expect(parseEnv(withHmac(base)).redis).toBeUndefined();
  });

  it("parses a development redis host without tls", () => {
    expect(
      parseEnv({
        ...withHmac(base),
        REDIS_HOST: "127.0.0.1",
        REDIS_PORT: "6379",
      }).redis,
    ).toEqual({
      host: "127.0.0.1",
      port: 6379,
      tls: false,
      db: 0,
    });
  });

  it("defaults a missing redis database to 0 and accepts an explicit database", () => {
    const redis = {
      ...withHmac(base),
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: "6379",
    };
    expect(parseEnv(redis).redis?.db).toBe(0);
    expect(parseEnv({ ...redis, REDIS_DB: "0" }).redis?.db).toBe(0);
    expect(parseEnv({ ...redis, REDIS_DB: "1" }).redis?.db).toBe(1);
    expect(parseEnv({ ...redis, REDIS_DB: "15" }).redis?.db).toBe(15);
  });

  it("rejects a redis database outside the standalone range", () => {
    const redis = {
      ...withHmac(base),
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: "6379",
    };
    for (const database of ["-1", "16", "1.5", "01", "db", ""]) {
      expect(() => parseEnv({ ...redis, REDIS_DB: database })).toThrow(/REDIS_DB/);
    }
  });

  it("rejects a malformed redis port or tls flag", () => {
    expect(() =>
      parseEnv({
        ...withHmac(base),
        REDIS_HOST: "127.0.0.1",
        REDIS_PORT: "0",
      }),
    ).toThrow(/REDIS_PORT/);
    expect(() =>
      parseEnv({
        ...withHmac(base),
        REDIS_HOST: "127.0.0.1",
        REDIS_PORT: "6379",
        REDIS_TLS: "yes",
      }),
    ).toThrow(/REDIS_TLS/);
  });

  it("requires redis tls in production when a host is configured", () => {
    const production = {
      ...withHmac(base),
      NODE_ENV: "production",
      WEB_ORIGIN: "https://app.example",
      JWT_SECRET: "production-secret-that-is-not-a-placeholder",
      ABUSE_HMAC_SECRET_V1: PRODUCTION_HMAC_SECRET,
      REDIS_HOST: "redis.internal",
      REDIS_PORT: "6379",
    };
    expect(() => parseEnv(production)).toThrow(/REDIS_TLS/);
    expect(
      parseEnv({
        ...production,
        REDIS_TLS: "true",
        REDIS_USERNAME: "act",
        REDIS_PASSWORD: "production-redis-password-not-a-placeholder",
      }).redis,
    ).toEqual({
      host: "redis.internal",
      port: 6379,
      tls: true,
      db: 0,
      username: "act",
      password: "production-redis-password-not-a-placeholder",
    });
  });
});

function omit(source: Record<string, string>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(source).filter(([name]) => name !== key));
}

function withHmac(source: Record<string, string | undefined>): Record<string, string | undefined> {
  return {
    ...source,
    ABUSE_HMAC_ACTIVE_KEY_VERSION: "1",
    ABUSE_HMAC_SECRET_V1: "development-abuse-hmac-secret-value-01",
  };
}
