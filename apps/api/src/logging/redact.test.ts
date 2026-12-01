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
});
