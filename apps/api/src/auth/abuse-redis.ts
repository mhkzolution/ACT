import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import Redis from "ioredis";
import type { HmacVersion, RedisConfig } from "../config/env.schema";
import { assessRedisRecovery, type AbuseRedisState } from "./abuse-recovery";
import {
  EMAIL_ADMISSION_SCRIPT,
  EMAIL_FAILURE_SCRIPT,
  EMAIL_RESET_SCRIPT,
  IP_ADMISSION_SCRIPT,
} from "./abuse-redis.scripts";

export const ABUSE_WINDOW_MS = 15 * 60 * 1000;
export const ABUSE_IP_LIMIT = 30;

// appendfsync everysec can lose about the last second of writes during a crash.
export type AbuseRedisFailure =
  | "auth"
  | "timeout"
  | "oom"
  | "script"
  | "connection"
  | "persistence"
  | "loading";

export type IpAdmission =
  | { status: "admitted"; count: number }
  | { status: "rejected"; count: number; retryAfterSeconds: number }
  | { status: "unavailable" };

export type EmailAdmission = { status: "admitted"; sequence: number } | { status: "unavailable" };

export type EmailWrite = { status: "completed" } | { status: "unavailable" };

export type AbuseEmailKey = {
  version: HmacVersion;
  digest: string;
};

export type AbuseRedisClient = {
  ping(): Promise<string>;
  info(section?: string): Promise<string>;
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
  quit(): Promise<unknown>;
};

export type AbuseRedisOptions = {
  recoveryAttempts?: number;
  recoveryDelayMs?: number;
};

type Evaluation = { status: "unavailable" } | { status: "ok"; value: unknown };

export function abuseIpKey(clientIp: string): string {
  if (isIP(clientIp) === 0) {
    throw new Error("invalid client ip");
  }
  return `act:abuse:v1:ip:${clientIp}`;
}

export function abuseEmailKey(version: HmacVersion, digest: string): string {
  if (!/^[0-9a-f]{64}$/i.test(digest)) {
    throw new Error("invalid hmac digest");
  }
  return `act:abuse:v1:email:${version}:${digest.toLowerCase()}`;
}

export function classifyRedisFailure(error: unknown): AbuseRedisFailure {
  const message = error instanceof Error ? error.message : "";
  if (/WRONGPASS|NOAUTH|ERR AUTH|invalid password/i.test(message)) {
    return "auth";
  }
  if (/timeout|ETIMEDOUT|timed out/i.test(message)) {
    return "timeout";
  }
  if (/\bOOM\b/.test(message)) {
    return "oom";
  }
  if (/Error running script|NOSCRIPT|user_script/i.test(message)) {
    return "script";
  }
  return "connection";
}

export function createAbuseRedisClient(config: RedisConfig): Redis {
  const client = new Redis({
    host: config.host,
    port: config.port,
    db: config.db,
    username: config.username,
    password: config.password,
    ...(config.tls ? { tls: {} } : {}),
    lazyConnect: true,
    connectTimeout: 2_000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  client.on("error", () => {
    // Ignore the client error. Logging it can include the Redis address or password.
  });
  return client;
}

export class AbuseRedisStore {
  state: AbuseRedisState = "STARTING";
  lastFailure?: AbuseRedisFailure;

  constructor(
    private readonly client: AbuseRedisClient,
    private readonly options: AbuseRedisOptions = {},
  ) {}

  static async connect(config: RedisConfig, options?: AbuseRedisOptions): Promise<AbuseRedisStore> {
    const client = createAbuseRedisClient(config);
    const store = new AbuseRedisStore(adaptClient(client), options);
    const errors: string[] = [];
    client.on("error", (error: Error) => {
      errors.push(error.message);
    });
    try {
      await client.connect();
    } catch (error) {
      const message = [error instanceof Error ? error.message : "", ...errors].join(" ");
      store.fail(classifyRedisFailure(new Error(message)));
      return store;
    }
    await store.recover();
    return store;
  }

  static unconfigured(): AbuseRedisStore {
    const store = new AbuseRedisStore({
      ping: () => Promise.reject(new Error("redis is not configured")),
      info: () => Promise.reject(new Error("redis is not configured")),
      eval: () => Promise.reject(new Error("redis is not configured")),
      quit: () => Promise.resolve("OK"),
    });
    store.fail("connection");
    return store;
  }

  async recover(): Promise<void> {
    this.state = "RECOVERING";
    const attempts = this.options.recoveryAttempts ?? 10;
    const delayMs = this.options.recoveryDelayMs ?? 200;
    try {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        const ping = await this.client.ping();
        if (ping !== "PONG") {
          this.fail("connection");
          return;
        }
        const info = await this.client.info("persistence");
        const assessment = assessRedisRecovery(info, true);
        if (assessment === "READY") {
          this.state = "READY";
          this.lastFailure = undefined;
          return;
        }
        if (assessment === "FAILED") {
          this.fail("persistence");
          return;
        }
        if (attempt < attempts - 1 && delayMs > 0) {
          await sleep(delayMs);
        }
      }
      this.fail("loading");
    } catch (error) {
      this.fail(classifyRedisFailure(error));
    }
  }

  async close(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }

  async checkAndRecordIpRequest(clientIp: string, nowMs: number): Promise<IpAdmission> {
    const key = abuseIpKey(clientIp);
    const reply = await this.evaluate(IP_ADMISSION_SCRIPT, [key], [
      nowMs,
      ABUSE_WINDOW_MS,
      ABUSE_IP_LIMIT,
      eventId(),
    ]);
    if (reply.status === "unavailable") {
      return { status: "unavailable" };
    }
    try {
      const values = numericReply(reply.value, 3);
      const allowed = requiredNumber(values, 0);
      const count = requiredNumber(values, 1);
      const retryAfterSeconds = requiredNumber(values, 2);
      if (allowed === 1) {
        return { status: "admitted", count };
      }
      return { status: "rejected", count, retryAfterSeconds };
    } catch (error) {
      this.fail(classifyRedisFailure(error));
      return { status: "unavailable" };
    }
  }

  async getEmailAdmissionSequence(input: {
    active: AbuseEmailKey;
    previous?: AbuseEmailKey;
    nowMs: number;
  }): Promise<EmailAdmission> {
    const keys = emailKeys(input.active, input.previous);
    const reply = await this.evaluate(EMAIL_ADMISSION_SCRIPT, keys, [input.nowMs, ABUSE_WINDOW_MS, eventId()]);
    if (reply.status === "unavailable") {
      return { status: "unavailable" };
    }
    try {
      const sequence = requiredNumber(numericReply(reply.value, 1), 0);
      return { status: "admitted", sequence };
    } catch (error) {
      this.fail(classifyRedisFailure(error));
      return { status: "unavailable" };
    }
  }

  async recordEmailFailure(input: {
    active: AbuseEmailKey;
    previous?: AbuseEmailKey;
    nowMs: number;
  }): Promise<EmailWrite> {
    const keys = emailKeys(input.active, input.previous);
    const reply = await this.evaluate(EMAIL_FAILURE_SCRIPT, keys, [input.nowMs, ABUSE_WINDOW_MS, eventId()]);
    return reply.status === "unavailable" ? { status: "unavailable" } : { status: "completed" };
  }

  async resetEmailFailures(input: {
    active: AbuseEmailKey;
    previous?: AbuseEmailKey;
  }): Promise<EmailWrite> {
    const keys = emailKeys(input.active, input.previous);
    const reply = await this.evaluate(EMAIL_RESET_SCRIPT, keys, []);
    return reply.status === "unavailable" ? { status: "unavailable" } : { status: "completed" };
  }

  private async evaluate(script: string, keys: string[], args: Array<string | number>): Promise<Evaluation> {
    if (this.state !== "READY") {
      return { status: "unavailable" };
    }
    try {
      const value = await this.client.eval(script, keys.length, ...keys, ...args);
      return { status: "ok", value };
    } catch (error) {
      this.fail(classifyRedisFailure(error));
      return { status: "unavailable" };
    }
  }

  private fail(failure: AbuseRedisFailure): void {
    this.state = "FAILED";
    this.lastFailure = failure;
  }
}

function adaptClient(client: Redis): AbuseRedisClient {
  return {
    ping: () => client.ping(),
    info: (section?: string) => (section === undefined ? client.info() : client.info(section)),
    eval: (script, numkeys, ...args) => client.eval(script, numkeys, ...args),
    quit: () => client.quit(),
  };
}

function emailKeys(active: AbuseEmailKey, previous?: AbuseEmailKey): string[] {
  const keys = [abuseEmailKey(active.version, active.digest)];
  if (previous) {
    keys.push(abuseEmailKey(previous.version, previous.digest));
  }
  return keys;
}

function eventId(): string {
  return randomBytes(16).toString("hex");
}

function requiredNumber(values: number[], index: number): number {
  const value = values[index];
  if (value === undefined) {
    throw new Error("Error running script");
  }
  return value;
}

function numericReply(value: unknown, width: number): number[] {
  const items = Array.isArray(value) ? value : [value];
  if (items.length < width) {
    throw new Error("Error running script");
  }
  return items.slice(0, width).map((item) => {
    const parsed = Number(item);
    if (!Number.isFinite(parsed)) {
      throw new Error("Error running script");
    }
    return parsed;
  });
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}
