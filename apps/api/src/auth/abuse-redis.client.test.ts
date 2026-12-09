import { afterEach, describe, expect, it, vi } from "vitest";

const { constructed } = vi.hoisted(() => ({
  constructed: [] as Array<Record<string, unknown>>,
}));

vi.mock("ioredis", () => ({
  default: class Redis {
    constructor(options: Record<string, unknown>) {
      constructed.push(options);
    }

    on(): this {
      return this;
    }
  },
}));

import { createAbuseRedisClient } from "./abuse-redis";

describe("abuse redis client", () => {
  afterEach(() => {
    constructed.length = 0;
  });

  it("passes the selected database without changing the key prefix or connection policy", () => {
    createAbuseRedisClient({ host: "127.0.0.1", port: 6379, tls: false, db: 1 });

    expect(constructed).toHaveLength(1);
    expect(constructed[0]).toMatchObject({
      host: "127.0.0.1",
      port: 6379,
      db: 1,
      lazyConnect: true,
      connectTimeout: 2_000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    expect(constructed[0]).not.toHaveProperty("keyPrefix");
    expect(constructed[0]).not.toHaveProperty("tls");
  });
});
