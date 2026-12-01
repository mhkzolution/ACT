import { describe, expect, it } from "vitest";
import { abuseEmailKey, abuseIpKey, AbuseRedisStore, type AbuseRedisClient } from "./abuse-redis";

const readyInfo = `
# Persistence
loading:0
aof_enabled:1
aof_last_write_status:ok
rdb_last_bgsave_status:ok
`;

describe("abuse redis keys", () => {
  it("builds IPv4 and IPv6 keys and rejects a plaintext email digest", () => {
    expect(abuseIpKey("203.0.113.10")).toBe("act:abuse:v1:ip:203.0.113.10");
    expect(abuseIpKey("2001:db8::10")).toBe("act:abuse:v1:ip:2001:db8::10");
    expect(() => abuseIpKey("not-an-ip")).toThrow(/invalid client ip/);
    const digest = "ab".repeat(32);
    expect(abuseEmailKey(1, digest)).toBe(`act:abuse:v1:email:1:${digest}`);
    expect(() => abuseEmailKey(1, "person@act.local")).toThrow(/invalid hmac digest/);
  });
});

describe("AbuseRedisStore recovery", () => {
  it("does not admit an IP request before recovery is ready", async () => {
    const client = fakeClient();
    const store = new AbuseRedisStore(client);
    expect(store.state).toBe("STARTING");
    await expect(store.checkAndRecordIpRequest("203.0.113.10", 0)).resolves.toEqual({
      status: "unavailable",
    });
    expect(client.evals).toBe(0);
  });

  it("becomes ready only when ping and persistence both succeed", async () => {
    const client = fakeClient();
    const store = new AbuseRedisStore(client, { recoveryAttempts: 1, recoveryDelayMs: 0 });
    await store.recover();
    expect(store.state).toBe("READY");
    expect(client.commands).toEqual(["ping", "info"]);
  });

  it("does not become ready for auth, timeout, oom, or script failures", async () => {
    await expectFailure("WRONGPASS invalid username-password pair", "auth");
    await expectFailure("Connection timeout", "timeout");
    await expectFailure("OOM command not allowed when used memory > 'maxmemory'", "oom");
    const client = fakeClient();
    const store = new AbuseRedisStore(client, { recoveryAttempts: 1, recoveryDelayMs: 0 });
    await store.recover();
    client.evalError = "ERR Error running script";
    await expect(store.checkAndRecordIpRequest("203.0.113.10", 0)).resolves.toEqual({
      status: "unavailable",
    });
    expect(store.state).toBe("FAILED");
    expect(store.lastFailure).toBe("script");
  });

  it("does not become ready when AOF or RDB persistence is unhealthy", async () => {
    await expectInfo(readyInfo.replace("aof_enabled:1", "aof_enabled:0"), "persistence");
    await expectInfo(
      readyInfo.replace("aof_last_write_status:ok", "aof_last_write_status:err"),
      "persistence",
    );
    await expectInfo(
      readyInfo.replace("rdb_last_bgsave_status:ok", "rdb_last_bgsave_status:err"),
      "persistence",
    );
  });

  it("does not become ready while Redis is still loading", async () => {
    const client = fakeClient(readyInfo.replace("loading:0", "loading:1"));
    const store = new AbuseRedisStore(client, { recoveryAttempts: 2, recoveryDelayMs: 0 });
    await store.recover();
    expect(store.state).toBe("FAILED");
    expect(store.lastFailure).toBe("loading");
    expect(store.state).not.toBe("READY");
  });

  it("stays failed when Redis is not configured", async () => {
    const store = AbuseRedisStore.unconfigured();
    expect(store.state).toBe("FAILED");
    await expect(store.getEmailAdmissionSequence({
      active: { version: 1, digest: "ab".repeat(32) },
      nowMs: 0,
    })).resolves.toEqual({ status: "unavailable" });
    await store.close();
  });
});

async function expectFailure(message: string, failure: string): Promise<void> {
  const client = fakeClient();
  client.pingError = message;
  const store = new AbuseRedisStore(client, { recoveryAttempts: 1, recoveryDelayMs: 0 });
  await store.recover();
  expect(store.state).toBe("FAILED");
  expect(store.lastFailure).toBe(failure);
}

async function expectInfo(info: string, failure: string): Promise<void> {
  const client = fakeClient(info);
  const store = new AbuseRedisStore(client, { recoveryAttempts: 1, recoveryDelayMs: 0 });
  await store.recover();
  expect(store.state).toBe("FAILED");
  expect(store.lastFailure).toBe(failure);
}

function fakeClient(info = readyInfo): AbuseRedisClient & {
  commands: string[];
  evals: number;
  pingError?: string;
  evalError?: string;
} {
  const client = {
    commands: [] as string[],
    evals: 0,
    pingError: undefined as string | undefined,
    evalError: undefined as string | undefined,
    ping() {
      client.commands.push("ping");
      if (client.pingError) {
        return Promise.reject(new Error(client.pingError));
      }
      return Promise.resolve("PONG");
    },
    info() {
      client.commands.push("info");
      return Promise.resolve(info);
    },
    eval() {
      client.evals += 1;
      client.commands.push("eval");
      if (client.evalError) {
        return Promise.reject(new Error(client.evalError));
      }
      return Promise.resolve([1, 1, 0]);
    },
    quit() {
      return Promise.resolve("OK");
    },
  };
  return client;
}
