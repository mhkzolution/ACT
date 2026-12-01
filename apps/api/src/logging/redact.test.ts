import { Writable } from "node:stream";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { redactPaths } from "../app.module";

describe("log redaction", () => {
  it("redacts password hashes nested on user objects", async () => {
    let line = "";
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        line += chunk.toString();
        callback();
      },
    });
    const logger = pino({ redact: { paths: redactPaths, censor: "[Redacted]" } }, stream);
    const secret = "$argon2id$v=19$m=19456,t=2,p=1$saltvalue$hashvalue";
    logger.info({
      passwordHash: secret,
      user: { email: "person@act.local", passwordHash: secret },
      req: { body: { passwordHash: secret, user: { passwordHash: secret } } },
    });
    await new Promise((resolve) => stream.end(resolve));
    expect(line).not.toContain(secret);
    expect(line).not.toContain("saltvalue");
    expect(line).toContain("[Redacted]");
    expect(line).toContain("person@act.local");
  });

  it("redacts hmac secrets and redis credentials", async () => {
    let line = "";
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        line += chunk.toString();
        callback();
      },
    });
    const logger = pino({ redact: { paths: redactPaths, censor: "[Redacted]" } }, stream);
    const hmacSecret = "production-abuse-hmac-secret-not-a-placeholder";
    const redisPassword = "production-redis-password-not-a-placeholder";
    const redisUrl = "rediss://act:production-redis-password-not-a-placeholder@redis.internal:6379";
    logger.info({
      ABUSE_HMAC_SECRET_V1: hmacSecret,
      ABUSE_HMAC_SECRET_V2: hmacSecret,
      REDIS_PASSWORD: redisPassword,
      REDIS_URL: redisUrl,
      hmacSecret,
      redisPassword,
      redisUrl,
      nested: { hmacSecret, redisPassword, redisUrl, connection: { hmacSecret, redisPassword } },
      abuseHmac: { active: { secret: hmacSecret }, previous: { secret: hmacSecret } },
      redis: { password: redisPassword },
    });
    await new Promise((resolve) => stream.end(resolve));
    expect(line).not.toContain(hmacSecret);
    expect(line).not.toContain(redisPassword);
    expect(line).not.toContain("rediss://");
    expect(line).toContain("[Redacted]");
  });
});
