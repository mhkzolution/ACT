import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { abuseEmailHmac } from "./abuse-hmac";

const email = "person@act.local";
const hmacSecret = "hmac-secret-that-must-be-used-instead";
const previousSecret = "previous-hmac-secret-kept-for-rotation";
const jwtSecret = "jwt-secret-that-must-not-be-the-hmac-key";

describe("abuseEmailHmac", () => {
  it("returns the same sha256 digest for the same normalized email and key", () => {
    const keys = { active: { version: 1 as const, secret: hmacSecret } };
    const first = abuseEmailHmac(`  ${email.toUpperCase()}  `, keys);
    const second = abuseEmailHmac(email, keys);
    const expected = createHmac("sha256", hmacSecret).update(email).digest("hex");
    expect(first.active).toEqual({ version: 1, digest: expected });
    expect(second.active.digest).toBe(first.active.digest);
    expect(first.active.digest).toHaveLength(64);
  });

  it("gives different emails different digests", () => {
    const keys = { active: { version: 1 as const, secret: hmacSecret } };
    expect(abuseEmailHmac("one@act.local", keys).active.digest).not.toBe(
      abuseEmailHmac("two@act.local", keys).active.digest,
    );
  });

  it("selects the active key version and keeps a configured previous key", () => {
    const result = abuseEmailHmac(email, {
      active: { version: 2, secret: hmacSecret },
      previous: { version: 1, secret: previousSecret },
    });
    expect(result.active).toEqual({
      version: 2,
      digest: createHmac("sha256", hmacSecret).update(email).digest("hex"),
    });
    expect(result.previous).toEqual({
      version: 1,
      digest: createHmac("sha256", previousSecret).update(email).digest("hex"),
    });
  });

  it("omits the previous digest when no previous key is configured", () => {
    const result = abuseEmailHmac(email, {
      active: { version: 1, secret: hmacSecret },
    });
    expect(result.previous).toBeUndefined();
    expect(result).not.toHaveProperty("previous");
  });

  it("keeps the raw email, hmac secret, and jwt secret out of the result", () => {
    const result = abuseEmailHmac(`  ${email.toUpperCase()}  `, {
      active: { version: 1, secret: hmacSecret },
      previous: { version: 2, secret: previousSecret },
    });
    const encoded = JSON.stringify(result);
    const jwtDigest = createHmac("sha256", jwtSecret).update(email).digest("hex");
    expect(encoded).not.toContain(email);
    expect(encoded).not.toContain(email.toUpperCase());
    expect(encoded).not.toContain(hmacSecret);
    expect(encoded).not.toContain(previousSecret);
    expect(encoded).not.toContain(jwtSecret);
    expect(result.active.digest).not.toBe(jwtDigest);
  });
});
