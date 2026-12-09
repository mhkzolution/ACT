import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ABUSE_IP_LIMIT,
  ABUSE_WINDOW_MS,
  abuseEmailKey,
  abuseIpKey,
  AbuseRedisStore,
  createAbuseRedisClient,
} from "../src/auth/abuse-redis";
import type { RedisConfig } from "../src/config/env.schema";

const exec = promisify(execFile);
const digestA = "ab".repeat(32);
const digestB = "cd".repeat(32);
const redisConfig = (): RedisConfig => ({
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? "6379"),
  tls: false,
  db: 0,
});

describe("abuse redis store", () => {
  let store: AbuseRedisStore;
  let raw: Redis;

  beforeAll(async () => {
    raw = createAbuseRedisClient(redisConfig());
    await raw.connect();
    store = await AbuseRedisStore.connect(redisConfig(), { recoveryAttempts: 5, recoveryDelayMs: 100 });
    expect(store.state).toBe("READY");
  }, 30_000);

  beforeEach(async () => {
    await deleteAbuseKeys(raw);
  });

  afterAll(async () => {
    await store.close();
    await raw.quit();
  });

  it("admits 30 IP requests, records the 31st, and ceilings Retry-After", async () => {
    const ip = "203.0.113.20";
    const start = 5_000_000;
    for (const [offset, expected] of [
      [200, 1],
      [3_400, 4],
      [15_000, 15],
      [42_600, 43],
    ] as const) {
      await deleteAbuseKeys(raw);
      for (let count = 0; count < ABUSE_IP_LIMIT; count += 1) {
        const admitted = await store.checkAndRecordIpRequest(ip, start);
        expect(admitted).toMatchObject({ status: "admitted", count: count + 1 });
      }
      const rejected = await store.checkAndRecordIpRequest(ip, start + ABUSE_WINDOW_MS - offset);
      expect(rejected).toEqual({
        status: "rejected",
        count: ABUSE_IP_LIMIT + 1,
        retryAfterSeconds: expected,
      });
      expect(await raw.zcard(abuseIpKey(ip))).toBe(ABUSE_IP_LIMIT + 1);
    }
  }, 20_000);

  it("admits a request again after the rolling window expires", async () => {
    const ip = "203.0.113.21";
    const start = 8_000_000;
    for (let count = 0; count < ABUSE_IP_LIMIT; count += 1) {
      await store.checkAndRecordIpRequest(ip, start);
    }
    expect((await store.checkAndRecordIpRequest(ip, start)).status).toBe("rejected");
    const reopened = await store.checkAndRecordIpRequest(ip, start + ABUSE_WINDOW_MS + 1);
    expect(reopened).toEqual({ status: "admitted", count: 1 });
  });

  it("keeps concurrent IP admissions within the shared limit", async () => {
    const ip = "203.0.113.22";
    const results = await Promise.all(
      Array.from({ length: 40 }, () => store.checkAndRecordIpRequest(ip, 9_000_000)),
    );
    const admitted = results.filter((result) => result.status === "admitted");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(admitted).toHaveLength(ABUSE_IP_LIMIT);
    expect(rejected).toHaveLength(10);
    expect(await raw.zcard(abuseIpKey(ip))).toBe(40);
  });

  it("gives concurrent email admissions distinct ordered sequences", async () => {
    const active = { version: 1 as const, digest: digestA };
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        store.getEmailAdmissionSequence({ active, nowMs: 9_000_000 }),
      ),
    );
    const sequences = results.map((result) => {
      expect(result.status).toBe("admitted");
      return result.status === "admitted" ? result.sequence : 0;
    });
    expect(sequences.sort((left, right) => left - right)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
  });

  it("records an email failure and resets both key versions without clearing the IP counter", async () => {
    const ip = "203.0.113.23";
    const active = { version: 2 as const, digest: digestA };
    const previous = { version: 1 as const, digest: digestB };
    await store.checkAndRecordIpRequest(ip, 9_000_000);
    await store.getEmailAdmissionSequence({ active: previous, nowMs: 9_000_000 });
    await store.getEmailAdmissionSequence({ active, previous, nowMs: 9_000_001 });
    await store.recordEmailFailure({ active, previous, nowMs: 9_000_002 });
    const failureMembers = await raw.zrange(abuseEmailKey(2, digestA), 0, -1);
    expect(failureMembers.some((member) => member.startsWith("f:"))).toBe(true);
    expect(await store.resetEmailFailures({ active, previous })).toEqual({ status: "completed" });
    expect(await raw.exists(abuseEmailKey(2, digestA))).toBe(0);
    expect(await raw.exists(abuseEmailKey(1, digestB))).toBe(0);
    expect(await raw.zcard(abuseIpKey(ip))).toBe(1);
  });

  it("sets a TTL from the newest event and keeps IPv4 and IPv6 counters apart", async () => {
    const now = 12_000_000;
    await store.checkAndRecordIpRequest("198.51.100.8", now);
    await store.checkAndRecordIpRequest("2001:db8::8", now);
    expect(await raw.zcard(abuseIpKey("198.51.100.8"))).toBe(1);
    expect(await raw.zcard(abuseIpKey("2001:db8::8"))).toBe(1);
    const ttl = await raw.ttl(abuseIpKey("198.51.100.8"));
    expect(ttl).toBeGreaterThanOrEqual(899);
    expect(ttl).toBeLessThanOrEqual(900);
  });

  it("shares counters across two Redis clients", async () => {
    const other = await AbuseRedisStore.connect(redisConfig());
    const ip = "203.0.113.24";
    await store.checkAndRecordIpRequest(ip, 13_000_000);
    const second = await other.checkAndRecordIpRequest(ip, 13_000_000);
    expect(second).toEqual({ status: "admitted", count: 2 });
    await other.close();
  });

  it("does not flush an existing counter while checking recovery", async () => {
    await raw.set("act:abuse:v1:sentinel", "kept");
    await store.recover();
    expect(store.state).toBe("READY");
    expect(await raw.get("act:abuse:v1:sentinel")).toBe("kept");
    await raw.del("act:abuse:v1:sentinel");
  });
});

describe("redis persistence control", () => {
  afterAll(async () => {
    await removeContainer("act-abuse-redis-restart");
    await removeContainer("act-abuse-redis-noaof");
    await removeContainer("act-abuse-redis-auth");
  }, 30_000);

  it("restores an unexpired event after restart and drops an expired event from the active window", async () => {
    await launchRedis("act-abuse-redis-restart", 6399, [
      "--appendonly",
      "yes",
      "--appendfsync",
      "everysec",
      "--save",
      "3600",
      "1",
      "--save",
      "300",
      "100",
      "--save",
      "60",
      "10000",
    ]);
    const config = { host: "127.0.0.1", port: 6399, tls: false };
    const writer = createAbuseRedisClient(config);
    await writer.connect();
    const key = abuseIpKey("203.0.113.30");
    const now = 20_000_000;
    await writer.zadd(key, now, "fresh-event");
    await writer.zadd(key, now - ABUSE_WINDOW_MS - 1_000, "stale-event");
    await writer.quit();
    await sleep(1_200);
    await exec("docker", ["restart", "act-abuse-redis-restart"]);
    await waitForRedis("act-abuse-redis-restart");
    const reader = createAbuseRedisClient(config);
    await reader.connect();
    expect(await reader.zrange(key, 0, -1)).toEqual(expect.arrayContaining(["fresh-event", "stale-event"]));
    const restored = await AbuseRedisStore.connect(config);
    const admitted = await restored.checkAndRecordIpRequest("203.0.113.30", now);
    expect(admitted).toEqual({ status: "admitted", count: 2 });
    expect(await reader.zrange(key, 0, -1)).not.toContain("stale-event");
    expect(await reader.zrange(key, 0, -1)).toContain("fresh-event");
    await restored.close();
    await reader.quit();
  }, 90_000);

  it("does not become ready when AOF is disabled or authentication fails", async () => {
    await launchRedis("act-abuse-redis-noaof", 6400, ["--appendonly", "no", "--save", "3600", "1"]);
    const disabled = await AbuseRedisStore.connect({ host: "127.0.0.1", port: 6400, tls: false });
    expect(disabled.state).toBe("FAILED");
    expect(disabled.lastFailure).toBe("persistence");
    await disabled.close();

    await launchRedis(
      "act-abuse-redis-auth",
      6401,
      ["--requirepass", "abuse-test-password", "--appendonly", "yes", "--appendfsync", "everysec"],
      "abuse-test-password",
    );
    const rejected = await AbuseRedisStore.connect({
      host: "127.0.0.1",
      port: 6401,
      tls: false,
      password: "wrong-password",
    });
    expect(rejected.state).toBe("FAILED");
    expect(rejected.lastFailure).toBe("auth");
    expect(rejected.state).not.toBe("READY");
    await rejected.close();
  }, 90_000);
});

async function deleteAbuseKeys(client: Redis): Promise<void> {
  let cursor = "0";
  do {
    const [next, keys] = await client.scan(cursor, "MATCH", "act:abuse:v1:*", "COUNT", 200);
    cursor = next;
    if (keys.length > 0) {
      await client.del(...keys);
    }
  } while (cursor !== "0");
}

async function launchRedis(
  name: string,
  port: number,
  serverArgs: string[],
  password?: string,
): Promise<void> {
  await removeContainer(name);
  await exec("docker", [
    "run",
    "-d",
    "--name",
    name,
    "-p",
    `${port}:6379`,
    "redis:7-alpine",
    "redis-server",
    ...serverArgs,
  ]);
  await waitForRedis(name, password);
}

async function waitForRedis(name: string, password?: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  const ping = ["exec", name, "redis-cli"];
  if (password) {
    ping.push("-a", password, "--no-auth-warning");
  }
  ping.push("ping");
  while (Date.now() < deadline) {
    try {
      await exec("docker", ping);
      return;
    } catch {
      await sleep(250);
    }
  }
  throw new Error(`redis ${name} did not become ready`);
}

async function removeContainer(name: string): Promise<void> {
  await exec("docker", ["rm", "-f", name]).catch(() => undefined);
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}
